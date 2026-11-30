import { createHash } from "crypto";

/**
 * Canonical incident episode key — deduplication identity for alert episodes.
 * sha256(canonicalEncode([projectId, environment, fingerprint, startsAtUTC]))
 */
export function incidentEpisodeKey(
  projectId: string,
  environment: string,
  fingerprint: string,
  startsAtUtc: string
): string {
  const parts = [projectId.trim(), environment.trim(), fingerprint.trim(), startsAtUtc];
  const canonical = JSON.stringify(parts);
  return createHash("sha256").update(canonical).digest("hex");
}

/**
 * Alert delivery event key — idempotency for repeated webhook deliveries.
 * sha256(episodeKey + ':' + status + ':' + endsAtOrNull)
 */
export function alertDeliveryKey(
  episodeKey: string,
  status: "firing" | "resolved",
  endsAt: string | null
): string {
  const input = `${episodeKey}:${status}:${endsAt ?? "null"}`;
  return createHash("sha256").update(input).digest("hex");
}

/** Deterministic BullMQ job ID for investigation scheduling */
export function investigationJobKey(incidentId: string, attempt: number): string {
  return `investigate:${incidentId}:${attempt}`;
}

/** Deterministic PR idempotency key: sha256(repo + base_ref + base_sha + diff_hash) */
export function prIdempotencyKey(
  repo: string,
  baseRef: string,
  baseSha: string,
  diffHash: string
): string {
  const canonical = JSON.stringify([repo, baseRef, baseSha, diffHash]);
  return createHash("sha256").update(canonical).digest("hex");
}

/**
 * Deterministic head branch for a Reanimate PR, derived from the full PR identity
 * (repo + base ref + base SHA + diff hash). The same diff on a new base commit gets a
 * new branch; a retry of the same proposal reuses its branch.
 */
export function prHeadBranch(repo: string, baseRef: string, baseSha: string, diffHash: string): string {
  return `reanimate/patch-${prIdempotencyKey(repo, baseRef, baseSha, diffHash).slice(0, 12)}`;
}
