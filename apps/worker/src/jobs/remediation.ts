import { randomUUID } from "crypto";
import pino from "pino";
import type { Pool } from "@reanimate/core";
import type { WorkerConfig } from "../config.js";
import { getFileAtRef, assertSha } from "../github/gh.js";
import {
  readConfigValue,
  setConfigValue,
  unifiedDiff,
  diffHash,
} from "../remediation/config-edit.js";
import {
  runPolicyChecks,
  runVerification,
  CURRENT_POLICY_VERSION,
  ALLOWLISTED_KEYS,
  type PatchAction,
} from "../verification/sandbox.js";

const logger = pino({ name: "worker:remediation" });

export interface ProposeJobData {
  investigationId: string;
}

export interface RemediationJobData {
  proposalId: string;
}

const CONFIG_KEY = ALLOWLISTED_KEYS[0];

/**
 * Build a remediation proposal from evidence, or record why none is warranted.
 *
 * Eligible only when ALL hold:
 *  1. the investigation is hypothesis_ready
 *  2. its top-ranked hypothesis cites a deployment evidence item as supporting
 *  3. that deployment changed the allowlisted key to a LOWER value
 * The proposed value is the value at the previous deployed revision (evidence),
 * never a constant in this code.
 */
export async function runProposeJob(
  data: ProposeJobData,
  pool: Pool,
  config: WorkerConfig
): Promise<void> {
  const { investigationId } = data;

  const inv = await pool.query<{ id: string; incident_id: string; state: string }>(
    "SELECT id, incident_id, state FROM investigations WHERE id = $1",
    [investigationId]
  );
  const investigation = inv.rows[0];
  if (!investigation) return;
  const incidentId = investigation.incident_id;

  const withhold = async (reason: string) => {
    logger.info({ investigationId, reason }, "Remediation withheld");
    await appendIncidentEvent(pool, incidentId, "remediation_withheld", reason, { investigationId });
  };

  if (investigation.state !== "hypothesis_ready") {
    return withhold(`Investigation is ${investigation.state}; remediation needs hypothesis_ready`);
  }

  // Idempotency: one live proposal per investigation
  const existing = await pool.query(
    `SELECT id FROM patch_proposals
     WHERE investigation_id = $1 AND state NOT IN ('rejected','stale','validation_failed')
     LIMIT 1`,
    [investigationId]
  );
  if (existing.rows[0]) {
    logger.info({ investigationId, proposalId: existing.rows[0].id }, "Proposal already exists");
    return;
  }

  const top = await pool.query<{ summary: string; supporting_evidence_ids: string[] }>(
    `SELECT summary, supporting_evidence_ids FROM hypotheses
     WHERE investigation_id = $1 ORDER BY rank ASC LIMIT 1`,
    [investigationId]
  );
  const hypothesis = top.rows[0];
  if (!hypothesis) return withhold("No hypothesis recorded");

  const deployments = await pool.query<{ id: string; content: { sha?: string; previousSha?: string; service?: string } }>(
    `SELECT id, content FROM evidence
     WHERE investigation_id = $1 AND kind = 'deployment'
     ORDER BY occurred_at DESC`,
    [investigationId]
  );
  // Most recent deployment the hypothesis cites (rows are newest first)
  const cited = deployments.rows.find((d) => hypothesis.supporting_evidence_ids.includes(d.id));
  if (!cited) {
    return withhold("Top hypothesis does not cite a deployment as supporting evidence");
  }

  const deployedSha = cited.content.sha;
  const previousSha = cited.content.previousSha;
  if (!deployedSha || !previousSha) {
    return withhold("Cited deployment has no previous revision to compare against");
  }
  assertSha(deployedSha);
  assertSha(previousSha);

  // Read the allowlisted config at both deployed revisions
  const path = config.WORKLOAD_CONFIG_PATH;
  let deployedFile, previousFile;
  try {
    [deployedFile, previousFile] = await Promise.all([
      getFileAtRef(config.GITHUB_REPO, path, deployedSha),
      getFileAtRef(config.GITHUB_REPO, path, previousSha),
    ]);
  } catch (err) {
    return withhold(`Could not read ${path} at deployed revisions: ${err instanceof Error ? err.message : String(err)}`);
  }

  let deployedValue: number, previousValue: number;
  try {
    deployedValue = readConfigValue(deployedFile.content, CONFIG_KEY);
    previousValue = readConfigValue(previousFile.content, CONFIG_KEY);
  } catch (err) {
    return withhold(`Config not in expected form: ${err instanceof Error ? err.message : String(err)}`);
  }

  if (deployedValue >= previousValue) {
    return withhold(
      `Deployment did not lower ${CONFIG_KEY} (${previousValue} → ${deployedValue}); no configuration regression to restore`
    );
  }

  const action: PatchAction = {
    type: "update_config",
    filePath: path,
    configKey: CONFIG_KEY,
    expectedCurrentValue: String(deployedValue),
    proposedValue: String(previousValue),
    baselineValue: String(previousValue),
    evidenceIds: hypothesis.supporting_evidence_ids,
    rationale: hypothesis.summary,
  };

  const after = setConfigValue(deployedFile.content, CONFIG_KEY, deployedValue, previousValue);
  const diff = unifiedDiff(path, deployedFile.content, after);
  const hash = diffHash(diff);

  const policy = runPolicyChecks(action, diff);
  if (!policy.every((c) => c.passed)) {
    return withhold(`Policy rejected: ${policy.filter((c) => !c.passed).map((c) => c.rule).join(", ")}`);
  }

  const proposalId = randomUUID();
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query(
      `INSERT INTO patch_proposals
         (id, incident_id, investigation_id, repo, base_branch, base_sha,
          action, diff_content, diff_hash, policy_version, state)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'verifying')`,
      [
        proposalId, incidentId, investigationId, config.GITHUB_REPO,
        config.GITHUB_BASE_BRANCH, deployedSha, JSON.stringify(action),
        diff, hash, CURRENT_POLICY_VERSION,
      ]
    );
    await client.query(
      `INSERT INTO outbox (event_type, entity_id, payload, job_key)
       VALUES ('remediation.verify', $1, $2, $3)
       ON CONFLICT (job_key) DO NOTHING`,
      [proposalId, JSON.stringify({ proposalId }), `verify:${proposalId}`]
    );
    await client.query(
      `INSERT INTO audit_events (actor, action, entity_type, entity_id, metadata)
       VALUES ('reanimate-worker', 'proposal_created', 'patch_proposal', $1, $2)`,
      [proposalId, JSON.stringify({ diffHash: hash, baseSha: deployedSha })]
    );
    await client.query("COMMIT");
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }

  await appendIncidentEvent(
    pool, incidentId, "patch_proposed",
    `Proposed ${CONFIG_KEY} ${deployedValue} → ${previousValue} (from previous deployed revision ${previousSha.slice(0, 8)})`,
    { proposalId }
  );
  logger.info({ proposalId, investigationId, diffHash: hash }, "Remediation proposal created");
}

/** Run policy + regression oracle on the exact stored diff. */
export async function runRemediationJob(data: RemediationJobData, pool: Pool): Promise<void> {
  const { proposalId } = data;

  const result = await pool.query(
    `SELECT id, incident_id, action, base_sha, diff_content, diff_hash
     FROM patch_proposals WHERE id = $1 AND state = 'verifying'`,
    [proposalId]
  );
  const proposal = result.rows[0];
  if (!proposal) {
    logger.warn({ proposalId }, "Proposal not in verifying state — skipping");
    return;
  }

  const action = proposal.action as PatchAction;
  const verification = await runVerification(action, proposal.base_sha, proposal.diff_content);

  // The verified bytes must be the proposed bytes
  const hashMatches = verification.diffHash === proposal.diff_hash;
  const passed = verification.passed && hashMatches;
  if (!hashMatches) {
    verification.policyChecks.push({
      rule: "diff-hash-matches-proposal",
      passed: false,
      detail: "verified diff differs from the stored proposal",
    });
  }

  await pool.query(
    `INSERT INTO verification_runs
       (id, proposal_id, runner_image_digest, diff_hash, base_sha, policy_version,
        status, original_result, patched_result, policy_checks, started_at, completed_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
    [
      randomUUID(), proposalId, verification.runnerImageDigest, verification.diffHash,
      verification.baseSha, verification.policyVersion, passed ? "passed" : "failed",
      JSON.stringify(verification.originalResult), JSON.stringify(verification.patchedResult),
      JSON.stringify(verification.policyChecks), verification.startedAt, verification.completedAt,
    ]
  );

  const nextState = passed ? "awaiting_approval" : "validation_failed";
  await pool.query(
    "UPDATE patch_proposals SET state = $2, updated_at = now() WHERE id = $1",
    [proposalId, nextState]
  );
  await appendIncidentEvent(
    pool, proposal.incident_id, "verification_complete",
    passed ? "Verification passed: original failed the oracle, patched passed" : "Verification failed",
    { proposalId }
  );
  logger.info({ proposalId, passed, state: nextState }, "Verification complete");
}

export async function appendIncidentEvent(
  pool: Pool,
  incidentId: string,
  kind: string,
  summary: string,
  metadata: Record<string, unknown>
): Promise<void> {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      await pool.query(
        `INSERT INTO incident_events (incident_id, event_sequence, kind, occurred_at, summary, metadata)
         SELECT $1, COALESCE(MAX(event_sequence), -1) + 1, $2, now(), $3, $4
         FROM incident_events WHERE incident_id = $1`,
        [incidentId, kind, summary, JSON.stringify(metadata)]
      );
      return;
    } catch (err) {
      if (attempt === 2) logger.warn({ err, incidentId }, "Failed to append incident event");
    }
  }
}
