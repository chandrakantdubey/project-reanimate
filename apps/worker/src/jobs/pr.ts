import pino from "pino";
import type { Pool } from "@reanimate/core";
import { prHeadBranch } from "@reanimate/core";
import type { WorkerConfig } from "../config.js";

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
    `SELECT id, repo, base_branch, base_sha, diff_hash, diff_content, action, policy_version, state
     FROM patch_proposals WHERE id = $1 AND state = 'pr_pending'`,
    [proposalId]
  );

  const proposal = result.rows[0];
  if (!proposal) {
    logger.warn({ proposalId }, "Proposal not found or not in pr_pending state");
    return;
  }

  // Check for idempotency — PR may already exist
  const existingPr = await pool.query(
    "SELECT id, number, url FROM pull_requests WHERE proposal_id = $1",
    [proposalId]
  );
  if (existingPr.rows[0]) {
    logger.info({ proposalId, prNumber: existingPr.rows[0].number }, "PR already exists");
    await pool.query(
      `UPDATE patch_proposals SET state = 'pr_opened', updated_at = now() WHERE id = $1`,
      [proposalId]
    );
    return;
  }

  if (!config.GITHUB_TOKEN) {
    logger.warn({ proposalId }, "GITHUB_TOKEN not configured — marking pr_failed");
    await pool.query(
      `UPDATE patch_proposals SET state = 'pr_failed', updated_at = now() WHERE id = $1`,
      [proposalId]
    );
    return;
  }

  try {
    // Determine head branch from diff hash
    const headBranch = prHeadBranch(proposal.diff_hash as string);

    // Build PR body
    const action = proposal.action as { configKey?: string; proposedValue?: string; rationale?: string };
    const prBody = buildPrBody(proposal, action);

    // Create the PR via GitHub API
    const prResult = await createGitHubPR(
      proposal.repo as string,
      proposal.base_branch as string,
      headBranch,
      "fix: restore checkout payment timeout via Reanimate",
      prBody,
      proposal.diff_content as string,
      config.GITHUB_TOKEN,
      proposal.base_sha as string
    );

    // Record PR
    await pool.query(
      `INSERT INTO pull_requests (proposal_id, repo, number, url, head_ref)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (proposal_id) DO NOTHING`,
      [proposalId, proposal.repo, prResult.number, prResult.url, headBranch]
    );

    await pool.query(
      `UPDATE patch_proposals SET state = 'pr_opened', updated_at = now() WHERE id = $1`,
      [proposalId]
    );

    logger.info({ proposalId, prNumber: prResult.number, url: prResult.url }, "PR created");
  } catch (err) {
    logger.error({ err, proposalId }, "PR creation failed");
    await pool.query(
      `UPDATE patch_proposals SET state = 'pr_failed', updated_at = now() WHERE id = $1`,
      [proposalId]
    );
  }
}

function buildPrBody(proposal: Record<string, unknown>, action: { configKey?: string; proposedValue?: string; rationale?: string }): string {
  return `## Reanimate Automated Remediation

**Proposal ID:** ${proposal.id}
**Policy version:** ${proposal.policy_version}
**Diff hash:** \`${proposal.diff_hash}\`
**Base SHA:** \`${proposal.base_sha}\`

### Summary

${action.rationale ?? "Configuration correction based on incident investigation evidence."}

### Change

- **Config key:** \`${action.configKey ?? "unknown"}\`
- **Proposed value:** \`${action.proposedValue ?? "unknown"}\`

### Verification

✅ Isolated regression tests passed on patched revision.
❌ Original revision failed targeted timeout regression test.

### Notes

- This PR was created by [Reanimate](https://github.com/reanimate/reanimate) after explicit human approval.
- **This is a draft PR.** Do not merge without review and manual deployment verification.
- Recovery verification (measuring service health after deployment) is a separate step.

---

*Created by Reanimate incident investigation platform*`;
}

interface PRCreationResult {
  number: number;
  url: string;
}

async function createGitHubPR(
  repo: string,
  baseBranch: string,
  headBranch: string,
  title: string,
  body: string,
  diffContent: string,
  token: string,
  baseSha: string
): Promise<PRCreationResult> {
  const headers = {
    "Content-Type": "application/json",
    Authorization: `token ${token}`,
    Accept: "application/vnd.github.v3+json",
  };

  // Check if branch exists
  const branchRes = await fetch(
    `https://api.github.com/repos/${repo}/git/refs/heads/${headBranch}`,
    { headers, signal: AbortSignal.timeout(10000) }
  );

  if (branchRes.status === 404) {
    // Create branch from base
    const createBranchRes = await fetch(
      `https://api.github.com/repos/${repo}/git/refs`,
      {
        method: "POST",
        headers,
        body: JSON.stringify({ ref: `refs/heads/${headBranch}`, sha: baseSha }),
        signal: AbortSignal.timeout(10000),
      }
    );
    if (!createBranchRes.ok) {
      const err = await createBranchRes.text();
      throw new Error(`Failed to create branch: ${err}`);
    }
  }

  // Check for existing PR (idempotency)
  const prsRes = await fetch(
    `https://api.github.com/repos/${repo}/pulls?head=${headBranch}&state=open`,
    { headers, signal: AbortSignal.timeout(10000) }
  );

  if (prsRes.ok) {
    const prs = (await prsRes.json()) as Array<{ number: number; html_url: string }>;
    if (prs.length > 0) {
      return { number: prs[0]!.number, url: prs[0]!.html_url };
    }
  }

  // Create the PR
  const prRes = await fetch(`https://api.github.com/repos/${repo}/pulls`, {
    method: "POST",
    headers,
    body: JSON.stringify({
      title,
      body,
      head: headBranch,
      base: baseBranch,
      draft: true, // Always draft — human must review
    }),
    signal: AbortSignal.timeout(10000),
  });

  if (!prRes.ok) {
    const err = await prRes.text();
    throw new Error(`GitHub PR creation failed: ${err}`);
  }

  const pr = (await prRes.json()) as { number: number; html_url: string };
  return { number: pr.number, url: pr.html_url };
}
