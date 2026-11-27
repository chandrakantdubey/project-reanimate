import { createHash } from "crypto";

import type { Pool } from "@reanimate/core";

/** Score a commit/diff for likelihood of causing the incident */
export function scoreDeploymentCandidate(
  deployedAt: string,
  alertStartsAt: string,
  touchedFiles: string[],
  affectedService: string,
  diffContent: string
): number {
  const deployTime = new Date(deployedAt).getTime();
  const alertTime = new Date(alertStartsAt).getTime();
  const diffMins = (alertTime - deployTime) / (1000 * 60);

  // 0.40 × temporal_proximity: deployed within 30 minutes before alert
  let temporal = 0;
  if (diffMins >= 0 && diffMins <= 30) {
    temporal = Math.max(0, 1 - diffMins / 30);
  } else if (diffMins < 0) {
    temporal = 0; // Deployed after alert — not causal
  }

  // 0.30 × touched_service_path
  const serviceKeywords = [affectedService, "config", "timeout", "payment"];
  const touchedService = touchedFiles.some((f) =>
    serviceKeywords.some((kw) => f.toLowerCase().includes(kw))
  );
  const touchedServiceScore = touchedService ? 1.0 : 0.0;

  // 0.20 × semantic_change_match
  const semanticKeywords = ["timeout", "deadline", "latency", "retry", "config"];
  const semanticMatches = semanticKeywords.filter((kw) =>
    diffContent.toLowerCase().includes(kw)
  ).length;
  const semanticScore = Math.min(semanticMatches / 3, 1.0);

  // 0.10 × recent_deploy_health_shift (placeholder — always 0.5 for MVP)
  const healthShift = 0.5;

  return (
    0.4 * temporal +
    0.3 * touchedServiceScore +
    0.2 * semanticScore +
    0.1 * healthShift
  );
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

/** Fetch deployment observations from the database and optionally GitHub */
export async function collectGitHubEvidence(
  pool: Pool,
  service: string,
  environment: string,
  alertStartsAt: string,
  windowMinutes = 30,
  githubToken?: string
): Promise<GitHubEvidenceResult> {
  const alertTime = new Date(alertStartsAt);
  const windowStart = new Date(alertTime.getTime() - windowMinutes * 60 * 1000);
  const gaps: Array<{ source: string; reason: string }> = [];

  // Look up deployment observations recorded in the DB
  const result = await pool.query<{
    id: string;
    service: string;
    environment: string;
    sha: string;
    previous_sha: string | null;
    deployed_at: Date;
    release_id: string | null;
    diff_url: string | null;
  }>(
    `SELECT id, service, environment, sha, previous_sha, deployed_at, release_id, diff_url
     FROM deployment_observations
     WHERE service = $1 AND environment = $2
       AND deployed_at BETWEEN $3 AND $4
     ORDER BY deployed_at DESC
     LIMIT 10`,
    [service, environment, windowStart.toISOString(), alertTime.toISOString()]
  );

  const observations: DeploymentObservation[] = [];

  for (const row of result.rows) {
    let changedFiles: string[] = [];
    let diffExcerpt = "";

    // Try to fetch diff from GitHub if token available
    if (githubToken && row.previous_sha && row.diff_url) {
      try {
        const githubResult = await fetchGitHubDiff(
          row.diff_url,
          githubToken
        );
        changedFiles = githubResult.changedFiles;
        diffExcerpt = githubResult.diffExcerpt;
      } catch {
        gaps.push({
          source: "github",
          reason: "Failed to fetch diff from GitHub",
        });
      }
    }

    const score = scoreDeploymentCandidate(
      row.deployed_at.toISOString(),
      alertStartsAt,
      changedFiles,
      service,
      diffExcerpt
    );

    observations.push({
      service: row.service,
      environment: row.environment,
      sha: row.sha,
      previousSha: row.previous_sha ?? undefined,
      deployedAt: row.deployed_at.toISOString(),
      releaseId: row.release_id ?? undefined,
      diffUrl: row.diff_url ?? undefined,
      changedFiles,
      diffExcerpt: diffExcerpt.slice(0, 5000),
      proximityScore: score,
    });
  }

  if (result.rows.length === 0) {
    gaps.push({
      source: "deployment_record",
      reason: `No deployment recorded for ${service}/${environment} within ${windowMinutes} minutes before alert`,
    });
  }

  return { observations, gaps };
}

async function fetchGitHubDiff(
  compareUrl: string,
  token: string
): Promise<{ changedFiles: string[]; diffExcerpt: string }> {
  const response = await fetch(compareUrl, {
    headers: {
      Authorization: `token ${token}`,
      Accept: "application/vnd.github.v3+json",
    },
    signal: AbortSignal.timeout(7000),
  });

  if (!response.ok) {
    throw new Error(`GitHub API ${response.status}`);
  }

  const data = (await response.json()) as {
    files?: Array<{ filename: string; patch?: string }>;
  };

  const changedFiles = (data.files ?? []).map((f) => f.filename);
  const diffExcerpt = (data.files ?? [])
    .map((f) => `--- ${f.filename}\n${f.patch ?? ""}`)
    .join("\n")
    .slice(0, 10000);

  return { changedFiles, diffExcerpt };
}
