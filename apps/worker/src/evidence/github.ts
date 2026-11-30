import type { Pool } from "@reanimate/core";
import { compareCommits } from "../github/gh.js";

/** Deterministic ranking score for a deployment candidate (a lead, not a probability). */
export function scoreDeploymentCandidate(
  deployedAt: string,
  alertStartsAt: string,
  touchedFiles: string[],
  affectedService: string,
  diffContent: string
): number {
  const diffMins =
    (new Date(alertStartsAt).getTime() - new Date(deployedAt).getTime()) / 60_000;

  // 0.40 × temporal proximity: deployed within 30 min before the alert
  const temporal = diffMins >= 0 && diffMins <= 30 ? 1 - diffMins / 30 : 0;

  // 0.30 × touched a path belonging to the affected service
  const touchedService = touchedFiles.some((f) =>
    [affectedService, "config"].some((kw) => f.toLowerCase().includes(kw))
  )
    ? 1
    : 0;

  // 0.20 × semantic match between the diff and the failure mode
  const semantic = Math.min(
    ["timeout", "deadline", "latency", "retry"].filter((kw) =>
      diffContent.toLowerCase().includes(kw)
    ).length / 2,
    1
  );

  // 0.10 × recent deploy health shift — not measured yet, neutral
  const healthShift = 0.5;

  return 0.4 * temporal + 0.3 * touchedService + 0.2 * semantic + 0.1 * healthShift;
}

export interface DeploymentObservation {
  service: string;
  environment: string;
  sha: string;
  previousSha: string | undefined;
  deployedAt: string;
  releaseId: string | undefined;
  diffUrl: string | undefined;
  changedFiles: string[];
  diffExcerpt: string;
  proximityScore: number;
}

export interface GitHubEvidenceResult {
  observations: DeploymentObservation[];
  gaps: Array<{ source: string; reason: string }>;
}

const MAX_DIFF_CHARS = 4000;

/**
 * Deployment observations for the service in the window before the alert,
 * each enriched with the real compare diff (previous deployed SHA → deployed SHA)
 * from the workload repository via `gh`.
 */
export async function collectGitHubEvidence(
  pool: Pool,
  repo: string,
  service: string,
  environment: string,
  alertStartsAt: string,
  windowMinutes = 30
): Promise<GitHubEvidenceResult> {
  const alertTime = new Date(alertStartsAt);
  const windowStart = new Date(alertTime.getTime() - windowMinutes * 60_000);
  const gaps: Array<{ source: string; reason: string }> = [];

  const result = await pool.query<{
    sha: string;
    previous_sha: string | null;
    deployed_at: Date;
    release_id: string | null;
  }>(
    `SELECT sha, previous_sha, deployed_at, release_id
     FROM deployment_observations
     WHERE service = $1 AND environment = $2
       AND deployed_at BETWEEN $3 AND $4
     ORDER BY deployed_at DESC
     LIMIT 10`,
    [service, environment, windowStart.toISOString(), alertTime.toISOString()]
  );

  if (result.rows.length === 0) {
    gaps.push({
      source: "deployment_record",
      reason: `No deployment of ${service}/${environment} recorded in the ${windowMinutes} minutes before the alert (deployed revision unchanged in window)`,
    });
    return { observations: [], gaps };
  }

  const observations: DeploymentObservation[] = [];
  for (const row of result.rows) {
    let changedFiles: string[] = [];
    let diffExcerpt = "";
    let diffUrl: string | undefined;

    if (row.previous_sha) {
      try {
        const cmp = await compareCommits(repo, row.previous_sha, row.sha);
        changedFiles = cmp.files.map((f) => f.filename).slice(0, 50);
        diffExcerpt = cmp.files
          .map((f) => `--- ${f.filename} (${f.status})\n${f.patch ?? "(binary or no patch)"}`)
          .join("\n")
          .slice(0, MAX_DIFF_CHARS);
        diffUrl = cmp.htmlUrl;
      } catch (err) {
        gaps.push({
          source: "github",
          reason: `Could not fetch diff ${row.previous_sha.slice(0, 8)}...${row.sha.slice(0, 8)}: ${err instanceof Error ? err.message.slice(0, 200) : String(err)}`,
        });
      }
    }

    observations.push({
      service,
      environment,
      sha: row.sha,
      previousSha: row.previous_sha ?? undefined,
      deployedAt: row.deployed_at.toISOString(),
      releaseId: row.release_id ?? undefined,
      diffUrl,
      changedFiles,
      diffExcerpt,
      proximityScore: scoreDeploymentCandidate(
        row.deployed_at.toISOString(),
        alertStartsAt,
        changedFiles,
        service,
        diffExcerpt
      ),
    });
  }

  return { observations, gaps };
}
