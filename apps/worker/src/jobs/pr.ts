/**
 * Draft PR creation through the authenticated `gh` CLI.
 *
 * Gates rechecked here, independently of the API:
 *  - proposal is pr_pending with an approval matching diff hash + base SHA + policy version
 *  - a passing verification run exists for the same diff hash
 *  - the base branch still points at the approved base SHA (freshness)
 *  - the diff recomputed from the real file equals the approved diff hash
 * Any failure marks the proposal stale or pr_failed. Nothing is ever merged.
 *
 * Idempotent: deterministic head branch, PR lookup by head before create,
 * tracking issue lookup by a body marker before create.
 */
import pino from "pino";
import type { Pool } from "@reanimate/core";
import { prHeadBranch } from "@reanimate/core";
import type { WorkerConfig } from "../config.js";
import {
  getBranchHead,
  getFileAtRef,
  createBranch,
  putFile,
  findOpenPrByHead,
  createDraftPr,
  findOrCreateIssue,
  ensureLabel,
} from "../github/gh.js";
import { setConfigValue, unifiedDiff, diffHash, readConfigValue } from "../remediation/config-edit.js";
import type { PatchAction } from "../verification/sandbox.js";
import { appendIncidentEvent } from "./remediation.js";

const logger = pino({ name: "worker:pr" });
const LABEL = "reanimate";

export interface PrJobData {
  proposalId: string;
}

export async function runPrJob(data: PrJobData, pool: Pool, _config: WorkerConfig): Promise<void> {
  const { proposalId } = data;

  const result = await pool.query(
    `SELECT p.id, p.repo, p.base_branch, p.base_sha, p.diff_hash, p.policy_version,
            p.action, p.state, p.incident_id,
            i.alertname, i.service, i.environment, i.starts_at,
            h.summary AS hypothesis
     FROM patch_proposals p
     JOIN incidents i ON i.id = p.incident_id
     LEFT JOIN hypotheses h ON h.investigation_id = p.investigation_id AND h.rank = 0
     WHERE p.id = $1`,
    [proposalId]
  );
  const p = result.rows[0];
  if (!p) return;

  // Already done? (retry after success)
  const recorded = await pool.query("SELECT number, url FROM pull_requests WHERE proposal_id = $1", [proposalId]);
  if (recorded.rows[0]) {
    await setState(pool, proposalId, "pr_opened");
    return;
  }
  if (p.state !== "pr_pending") {
    logger.warn({ proposalId, state: p.state }, "Proposal not pr_pending — skipping");
    return;
  }

  // ── Gate: approval + verification bound to the same identity ──
  const approval = await pool.query(
    `SELECT 1 FROM approvals
     WHERE proposal_id = $1 AND decision = 'approved'
       AND diff_hash = $2 AND base_sha = $3 AND policy_version = $4`,
    [proposalId, p.diff_hash, p.base_sha, p.policy_version]
  );
  const verified = await pool.query(
    "SELECT 1 FROM verification_runs WHERE proposal_id = $1 AND status = 'passed' AND diff_hash = $2",
    [proposalId, p.diff_hash]
  );
  if (!approval.rows[0] || !verified.rows[0]) {
    return markFailed(pool, p, "Missing matching approval or passing verification");
  }

  const repo: string = p.repo;
  const baseBranch: string = p.base_branch;
  const baseSha: string = p.base_sha;
  const action = p.action as PatchAction;
  const headBranch = prHeadBranch(repo, baseBranch, baseSha, p.diff_hash);

  try {
    // ── Gate: freshness ──
    const currentHead = await getBranchHead(repo, baseBranch);
    if (currentHead !== baseSha) {
      return markStale(pool, p, `${baseBranch} moved from ${baseSha.slice(0, 8)} to ${currentHead.slice(0, 8)} since approval`);
    }

    // ── Gate: recompute the exact diff from the real file ──
    const file = await getFileAtRef(repo, action.filePath, baseSha);
    const before = file.content;
    const after = setConfigValue(
      before, action.configKey,
      Number(action.expectedCurrentValue), Number(action.proposedValue)
    );
    const recomputed = diffHash(unifiedDiff(action.filePath, before, after));
    if (recomputed !== p.diff_hash) {
      return markStale(pool, p, "Diff recomputed from the base revision does not match the approved diff hash");
    }

    // ── A head ref belongs to exactly one proposal ──
    const owner = await pool.query<{ proposal_id: string }>(
      "SELECT proposal_id FROM pull_requests WHERE repo = $1 AND head_ref = $2",
      [repo, headBranch]
    );
    if (owner.rows[0] && owner.rows[0].proposal_id !== proposalId) {
      return markFailed(pool, p, `Head branch ${headBranch} already belongs to proposal ${owner.rows[0].proposal_id}`);
    }

    // ── Push branch (idempotent) ──
    await ensureLabel(repo, LABEL, "805ad5", "Created by Reanimate verified remediation");
    const created = await createBranch(repo, headBranch, baseSha);
    const branchFile = await getFileAtRef(repo, action.filePath, headBranch);
    if (readConfigValue(branchFile.content, action.configKey) !== Number(action.proposedValue)) {
      await putFile(
        repo, headBranch, action.filePath, after, branchFile.blobSha,
        `fix: restore ${action.configKey} to ${action.proposedValue}\n\nProposed by Reanimate (proposal ${proposalId}), verified and human-approved.`
      );
    }
    logger.info({ proposalId, headBranch, branchCreated: created }, "Head branch ready");

    // ── Tracking issue (idempotent via marker) ──
    const issue = await findOrCreateIssue(
      repo,
      `<!-- reanimate-incident:${p.incident_id} -->`,
      `Incident: ${p.alertname} on ${p.service} (${p.environment})`,
      [
        `Reanimate detected **${p.alertname}** on \`${p.service}\` (${p.environment}) starting ${new Date(p.starts_at).toISOString()}.`,
        "",
        `**Top hypothesis:** ${p.hypothesis ?? "n/a"}`,
        "",
        "A verified remediation is proposed in a linked draft PR. Merging it closes this issue;",
        "service recovery must still be confirmed after deployment.",
      ].join("\n"),
      LABEL
    );

    // ── Draft PR (idempotent via head lookup) ──
    const pr =
      (await findOpenPrByHead(repo, headBranch)) ??
      (await createDraftPr(
        repo, baseBranch, headBranch,
        `fix: restore ${action.configKey} (${action.expectedCurrentValue} → ${action.proposedValue} ms)`,
        buildPrBody(p, action, issue.number),
        LABEL
      ));

    await recordPr(pool, proposalId, repo, pr.number, pr.url, headBranch, issue.number);
    await appendIncidentEvent(pool, p.incident_id, "pr_created", `Draft PR #${pr.number} opened (closes #${issue.number})`, {
      proposalId, prUrl: pr.url, issue: issue.number,
    });
    logger.info({ proposalId, pr: pr.url, issue: issue.number }, "Draft PR ready");
  } catch (err) {
    logger.error({ err, proposalId }, "PR creation failed");
    // pr_failed is retryable from the API (pr_failed → pr_pending); every step above is idempotent
    await markFailed(pool, p, err instanceof Error ? err.message : String(err));
  }
}

function buildPrBody(p: Record<string, unknown>, action: PatchAction, issueNumber: number): string {
  return `Closes #${issueNumber}

## Reanimate verified remediation

Created after automated investigation, isolated verification and **explicit human approval** of this exact diff.

**Hypothesis (AI interpretation — review the evidence):** ${String(p["hypothesis"] ?? action.rationale)}

| | |
|---|---|
| File | \`${action.filePath}\` |
| Change | \`${action.configKey}\`: ${action.expectedCurrentValue} → ${action.proposedValue} |
| Source of new value | value at the previous deployed revision |
| Base SHA | \`${String(p["base_sha"])}\` |
| Diff hash | \`${String(p["diff_hash"])}\` |
| Policy version | \`${String(p["policy_version"])}\` |
| Proposal | \`${String(p["id"])}\` |

### Verification
- Original value: independent regression oracle **failed** (expected)
- Patched value: oracle **passed**
- Ran in a credential-free child process (see Reanimate docs for current isolation limits)

### Not done by Reanimate
This PR is a draft. Reanimate does not merge, deploy or roll back. Recovery must be confirmed after a human deploys the change.
`;
}

async function setState(pool: Pool, proposalId: string, state: string, reason?: string): Promise<void> {
  await pool.query(
    "UPDATE patch_proposals SET state = $2, stale_reason = COALESCE($3, stale_reason), updated_at = now() WHERE id = $1",
    [proposalId, state, reason ?? null]
  );
}

async function markStale(pool: Pool, p: Record<string, unknown>, reason: string): Promise<void> {
  logger.warn({ proposalId: p["id"], reason }, "Proposal is stale");
  await setState(pool, String(p["id"]), "stale", reason);
  await appendIncidentEvent(pool, String(p["incident_id"]), "pr_failed", `Proposal stale: ${reason}`, { proposalId: p["id"] });
}

async function markFailed(pool: Pool, p: Record<string, unknown>, reason: string): Promise<void> {
  await setState(pool, String(p["id"]), "pr_failed", reason.slice(0, 500));
  await appendIncidentEvent(pool, String(p["incident_id"]), "pr_failed", `PR creation failed: ${reason.slice(0, 200)}`, {
    proposalId: p["id"],
  });
}

async function recordPr(
  pool: Pool,
  proposalId: string,
  repo: string,
  number: number,
  url: string,
  headRef: string,
  issue: number
): Promise<void> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query(
      `INSERT INTO pull_requests (proposal_id, repo, number, url, head_ref)
       VALUES ($1,$2,$3,$4,$5) ON CONFLICT (proposal_id) DO NOTHING`,
      [proposalId, repo, number, url, headRef]
    );
    await client.query(
      "UPDATE patch_proposals SET state = 'pr_opened', updated_at = now() WHERE id = $1",
      [proposalId]
    );
    await client.query(
      `INSERT INTO audit_events (actor, action, entity_type, entity_id, metadata)
       VALUES ('reanimate-worker', 'pr_created', 'patch_proposal', $1, $2)`,
      [proposalId, JSON.stringify({ number, url, headRef, closesIssue: issue })]
    );
    await client.query("COMMIT");
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
}
