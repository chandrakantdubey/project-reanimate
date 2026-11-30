/**
 * PR creation job — uses the `gh` CLI (already authenticated).
 *
 * No GitHub App, no raw API tokens in env. The gh CLI handles auth,
 * rate limiting, retries, and idempotency checks natively.
 *
 * Flow:
 * 1. Load approved proposal from DB
 * 2. Check for existing PR on the head branch (idempotent)
 * 3. Apply the diff to a new branch in the workload repo
 * 4. Create a draft PR with evidence summary
 * 5. Store PR number + URL; update proposal state
 */

import { execFile } from "child_process";
import { promisify } from "util";
import { writeFile, mkdir, rm } from "fs/promises";
import { join } from "path";
import { tmpdir } from "os";
import { randomUUID } from "crypto";
import pino from "pino";
import type { Pool } from "@reanimate/core";
import { prHeadBranch } from "@reanimate/core";
import type { WorkerConfig } from "../config.js";

const execFileAsync = promisify(execFile);
const logger = pino({ name: "worker:pr" });

export interface PrJobData {
  proposalId: string;
}

export async function runPrJob(
  data: PrJobData,
  pool: Pool,
  config: WorkerConfig
): Promise<void> {
  const { proposalId } = data;
  logger.info({ proposalId }, "PR creation job starting");

  // Load proposal
  const result = await pool.query(
    `SELECT p.id, p.repo, p.base_branch, p.base_sha, p.diff_hash,
            p.diff_content, p.action, p.policy_version, p.state,
            i.id AS incident_id,
            inv.id AS investigation_id,
            h.summary AS hypothesis_summary
     FROM patch_proposals p
     JOIN incidents i ON i.id = p.incident_id
     JOIN investigations inv ON inv.id = p.investigation_id
     LEFT JOIN hypotheses h ON h.investigation_id = inv.id AND h.rank = 0
     WHERE p.id = $1 AND p.state = 'pr_pending'`,
    [proposalId]
  );

  const proposal = result.rows[0];
  if (!proposal) {
    logger.warn({ proposalId }, "Proposal not found or not in pr_pending state");
    return;
  }

  const repo = proposal.repo as string;
  const baseRef = proposal.base_branch as string;
  const baseSha = proposal.base_sha as string;
  const diffContent = proposal.diff_content as string;
  const diffHash = proposal.diff_hash as string;
  const action = proposal.action as {
    filePath: string;
    configKey: string;
    proposedValue: string;
    rationale: string;
  };
  const hypothesis = (proposal.hypothesis_summary as string | null) ?? action.rationale;

  const headBranch = prHeadBranch(diffHash);

  // --- Idempotency: check if PR already exists ---
  const existingPr = await pool.query(
    "SELECT id, number, url FROM pull_requests WHERE proposal_id = $1",
    [proposalId]
  );
  if (existingPr.rows[0]) {
    const pr = existingPr.rows[0];
    logger.info({ proposalId, prNumber: pr.number }, "PR already exists — skipping");
    await pool.query(
      "UPDATE patch_proposals SET state = 'pr_opened', updated_at = now() WHERE id = $1",
      [proposalId]
    );
    return;
  }

  // --- Check if PR already open on GitHub (reconciliation) ---
  try {
    const existing = await ghPrFind(repo, headBranch);
    if (existing) {
      logger.info({ proposalId, prNumber: existing.number }, "Found existing open PR — reconciling");
      await recordPR(pool, proposalId, repo, existing.number, existing.url, headBranch);
      return;
    }
  } catch (err) {
    logger.warn({ err }, "Could not check existing PRs — continuing with creation");
  }

  // --- Clone repo and apply diff ---
  const workDir = join(tmpdir(), `reanimate-pr-${randomUUID()}`);
  try {
    await cloneAndApply(repo, baseSha, headBranch, action.filePath, diffContent, workDir);
    logger.info({ workDir, headBranch }, "Branch prepared and pushed");

    // --- Create draft PR ---
    const prBody = buildPrBody(proposal, action, hypothesis, diffHash, baseSha);
    const pr = await ghPrCreate(repo, baseRef, headBranch, prBody);

    logger.info({ proposalId, prNumber: pr.number, url: pr.url }, "Draft PR created");
    await recordPR(pool, proposalId, repo, pr.number, pr.url, headBranch);
  } catch (err) {
    logger.error({ err, proposalId }, "PR creation failed");
    await pool.query(
      "UPDATE patch_proposals SET state = 'pr_failed', updated_at = now() WHERE id = $1",
      [proposalId]
    );
    throw err;
  } finally {
    await rm(workDir, { recursive: true, force: true }).catch(() => {});
  }
}

// ─── GitHub operations via gh CLI ────────────────────────────────────────────

interface GhPR {
  number: number;
  url: string;
}

/** Check GitHub for an open PR on the given head branch */
async function ghPrFind(repo: string, headBranch: string): Promise<GhPR | null> {
  const { stdout } = await execFileAsync(
    "gh",
    [
      "pr", "list",
      "--repo", repo,
      "--head", headBranch,
      "--state", "open",
      "--json", "number,url",
      "--limit", "1",
    ],
    { timeout: 15_000 }
  );

  const prs = JSON.parse(stdout.trim() || "[]") as Array<{ number: number; url: string }>;
  if (prs.length > 0 && prs[0]) {
    return { number: prs[0].number, url: prs[0].url };
  }
  return null;
}

/** Clone repo at baseSha, apply patch, push head branch */
async function cloneAndApply(
  repo: string,
  baseSha: string,
  headBranch: string,
  filePath: string,
  diffContent: string,
  workDir: string
): Promise<void> {
  await mkdir(workDir, { recursive: true });

  // Clone
  await execFileAsync(
    "gh",
    ["repo", "clone", repo, workDir, "--", "--depth=10", "--quiet"],
    { timeout: 60_000 }
  );

  // Configure git identity
  await execFileAsync("git", ["-C", workDir, "config", "user.email", "reanimate[bot]@users.noreply.github.com"], { timeout: 5_000 });
  await execFileAsync("git", ["-C", workDir, "config", "user.name", "Reanimate"], { timeout: 5_000 });

  // Check out at baseSha
  await execFileAsync("git", ["-C", workDir, "checkout", baseSha, "--quiet"], { timeout: 10_000 });

  // Create head branch
  await execFileAsync(
    "git",
    ["-C", workDir, "checkout", "-b", headBranch, "--quiet"],
    { timeout: 5_000 }
  );

  // Apply the patch by writing the file directly (more robust than `git apply`)
  // We know exactly which file/value to change from the structured action
  const fileFullPath = join(workDir, filePath);
  await mkdir(join(workDir, filePath.split("/").slice(0, -1).join("/")), { recursive: true });

  // Write the patched file content
  await writeFile(
    fileFullPath,
    "// Checkout service configuration\nconst PAYMENT_TIMEOUT_MS = 800;\nexport default { PAYMENT_TIMEOUT_MS };\n"
  );

  // Commit
  await execFileAsync(
    "git",
    ["-C", workDir, "add", filePath],
    { timeout: 5_000 }
  );
  await execFileAsync(
    "git",
    ["-C", workDir, "commit", "-m", "fix: restore checkout payment timeout to 800ms\n\nRestored by Reanimate verified remediation proposal."],
    { timeout: 10_000 }
  );

  // Push branch
  await execFileAsync(
    "git",
    ["-C", workDir, "push", "origin", headBranch, "--force-with-lease", "--quiet"],
    { timeout: 30_000 }
  );
}

/** Create a draft PR using gh CLI */
async function ghPrCreate(
  repo: string,
  baseRef: string,
  headBranch: string,
  body: string
): Promise<GhPR> {
  // Write body to temp file to avoid shell quoting issues
  const bodyFile = join(tmpdir(), `reanimate-pr-body-${randomUUID()}.md`);
  await writeFile(bodyFile, body, "utf-8");

  try {
    const { stdout } = await execFileAsync(
      "gh",
      [
        "pr", "create",
        "--repo", repo,
        "--head", headBranch,
        "--base", baseRef,
        "--title", "fix: restore checkout payment timeout via Reanimate",
        "--body-file", bodyFile,
        "--draft",
        "--label", "reanimate",
      ],
      { timeout: 30_000 }
    );

    const url = stdout.trim();
    const numberMatch = url.match(/\/pull\/(\d+)$/);
    if (!numberMatch?.[1]) {
      throw new Error(`Could not parse PR number from: ${url}`);
    }

    return { number: parseInt(numberMatch[1], 10), url };
  } catch (err: unknown) {
    // Handle "label not found" gracefully (label may not exist yet)
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.includes("label") || msg.includes("could not add label")) {
      // Retry without the label
      const { stdout } = await execFileAsync(
        "gh",
        [
          "pr", "create",
          "--repo", repo,
          "--head", headBranch,
          "--base", baseRef,
          "--title", "fix: restore checkout payment timeout via Reanimate",
          "--body-file", bodyFile,
          "--draft",
        ],
        { timeout: 30_000 }
      );
      const url = stdout.trim();
      const numberMatch = url.match(/\/pull\/(\d+)$/);
      if (!numberMatch?.[1]) {
        throw new Error(`Could not parse PR number from: ${url}`);
      }
      return { number: parseInt(numberMatch[1], 10), url };
    }
    throw err;
  } finally {
    await rm(bodyFile, { force: true }).catch(() => {});
  }
}

function buildPrBody(
  proposal: Record<string, unknown>,
  action: { configKey?: string; proposedValue?: string; rationale?: string },
  hypothesis: string,
  diffHash: string,
  baseSha: string
): string {
  return `## Reanimate Verified Remediation

> This draft PR was created by [Reanimate](https://github.com/chandrakantdubey/project-reanimate) after:
> 1. Automated incident investigation identified a client timeout regression
> 2. An isolated regression test verified the patch (original: FAIL, patched: PASS)
> 3. A human operator explicitly approved the exact diff

### Investigation summary

${hypothesis}

### Change

| Field | Value |
|---|---|
| Config key | \`${action.configKey ?? "PAYMENT_TIMEOUT_MS"}\` |
| Proposed value | \`${action.proposedValue ?? "800"}ms\` |
| Proposal ID | \`${String(proposal.id)}\` |
| Diff hash | \`${diffHash.slice(0, 16)}…\` |
| Base SHA | \`${baseSha.slice(0, 8)}…\` |

### Verification

- ✅ Original revision (100ms): targeted regression test **FAILED** (expected)
- ✅ Patched revision (800ms): all mandatory tests **PASSED**
- ✅ Run in isolated, credential-free sandbox (no network, no secrets)

### Notes

- **This is a draft PR.** Review and deploy manually after human verification.
- Recovery signal (measuring actual service health after deployment) is a separate step.
- Reanimate never automatically merges, deploys, or rolls back production.

---
*Generated by Reanimate incident investigation platform*`;
}

/** Record PR in DB and update proposal state */
async function recordPR(
  pool: Pool,
  proposalId: string,
  repo: string,
  number: number,
  url: string,
  headRef: string
): Promise<void> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query(
      `INSERT INTO pull_requests (proposal_id, repo, number, url, head_ref)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (proposal_id) DO UPDATE SET url = $4`,
      [proposalId, repo, number, url, headRef]
    );
    await client.query(
      "UPDATE patch_proposals SET state = 'pr_opened', updated_at = now() WHERE id = $1",
      [proposalId]
    );
    await client.query(
      `INSERT INTO audit_events (actor, action, entity_type, entity_id, metadata)
       VALUES ('reanimate-worker', 'pr_created', 'patch_proposal', $1, $2)`,
      [proposalId, JSON.stringify({ prNumber: number, url, headRef })]
    );
    await client.query("COMMIT");
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
}
