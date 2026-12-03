/**
 * Hosted-demo hygiene: close Reanimate draft PRs that nobody merged.
 *
 * Judges can open real draft PRs on the shared workload repo. Leaving them open
 * would pile up branches, so after PR_AUTO_CLOSE_HOURS an unmerged PR is closed
 * (never merged), its branch deleted, and the proposal marked `stale`.
 * Merged or already-closed PRs are left alone.
 */
import pino from "pino";
import type { Pool } from "@reanimate/core";
import type { WorkerConfig } from "../config.js";
import { closePr, getPrState } from "../github/gh.js";

const logger = pino({ name: "worker:pr-sweep" });

export async function sweepStalePullRequests(pool: Pool, config: WorkerConfig): Promise<number> {
  const due = await pool.query<{ proposal_id: string; repo: string; number: number }>(
    `SELECT pr.proposal_id, pr.repo, pr.number
     FROM pull_requests pr
     JOIN patch_proposals p ON p.id = pr.proposal_id
     WHERE p.state = 'pr_opened'
       AND pr.created_at < now() - make_interval(hours => $1::int)
     ORDER BY pr.created_at
     LIMIT 20`,
    [Math.floor(config.PR_AUTO_CLOSE_HOURS)]
  );
  let closed = 0;
  for (const row of due.rows) {
    try {
      const pr = await getPrState(row.repo, row.number);
      if (pr.mergedAt || pr.state !== "OPEN") {
        // A human merged or closed it; nothing to tidy. Mark stale only if closed unmerged.
        if (!pr.mergedAt) await markStale(pool, row.proposal_id, row.number, "closed outside Reanimate");
        continue;
      }
      await closePr(
        row.repo,
        row.number,
        `Closed automatically by the Reanimate hosted demo: not merged within ${config.PR_AUTO_CLOSE_HOURS} hours. Nothing was merged or deployed.`
      );
      await markStale(pool, row.proposal_id, row.number, `auto-closed after ${config.PR_AUTO_CLOSE_HOURS}h`);
      closed++;
    } catch (err) {
      logger.warn({ err, proposalId: row.proposal_id, pr: row.number }, "Could not sweep PR");
    }
  }
  if (closed > 0) logger.info({ closed }, "Closed stale demo PRs");
  return closed;
}

async function markStale(pool: Pool, proposalId: string, number: number, why: string) {
  const updated = await pool.query(
    "UPDATE patch_proposals SET state = 'stale', updated_at = now() WHERE id = $1 AND state = 'pr_opened'",
    [proposalId]
  );
  if (updated.rowCount === 0) return;
  await pool.query(
    `INSERT INTO audit_events (actor, action, entity_type, entity_id, metadata)
     VALUES ('system', 'pr_auto_closed', 'patch_proposal', $1, $2)`,
    [proposalId, JSON.stringify({ number, why })]
  );
}
