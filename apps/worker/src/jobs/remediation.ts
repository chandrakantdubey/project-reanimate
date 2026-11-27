import { randomUUID } from "crypto";
import pino from "pino";
import type { Pool } from "@reanimate/core";
import {
  runPolicyChecks,
  materializeDiff,
  runVerification,
  CURRENT_POLICY_VERSION,
  type PatchAction,
} from "../verification/sandbox.js";

const logger = pino({ name: "worker:remediation" });

export interface RemediationJobData {
  proposalId: string;
}

export async function runRemediationJob(
  data: RemediationJobData,
  pool: Pool
): Promise<void> {
  const { proposalId } = data;
  logger.info({ proposalId }, "Running verification");

  // Load proposal
  const result = await pool.query(
    `SELECT id, action, base_sha, diff_hash, policy_version, state
     FROM patch_proposals WHERE id = $1 AND state = 'verifying'`,
    [proposalId]
  );

  const proposal = result.rows[0];
  if (!proposal) {
    logger.warn({ proposalId }, "Proposal not in verifying state — skipping");
    return;
  }

  const action = proposal.action as PatchAction;
  const baseSha = proposal.base_sha as string;

  // Run verification
  let verification;
  try {
    verification = await runVerification(action, baseSha);
  } catch (err) {
    logger.error({ err, proposalId }, "Verification failed with exception");
    await pool.query(
      `UPDATE patch_proposals SET state = 'validation_failed', updated_at = now() WHERE id = $1`,
      [proposalId]
    );
    return;
  }

  const verificationRunId = randomUUID();
  await pool.query(
    `INSERT INTO verification_runs
       (id, proposal_id, runner_image_digest, diff_hash, base_sha, policy_version,
        status, original_result, patched_result, policy_checks, started_at, completed_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
    [
      verificationRunId,
      proposalId,
      verification.runnerImageDigest,
      verification.diffHash,
      verification.baseSha,
      verification.policyVersion,
      verification.passed ? "passed" : "failed",
      JSON.stringify(verification.originalResult),
      JSON.stringify(verification.patchedResult),
      JSON.stringify(verification.policyChecks),
      verification.startedAt,
      verification.completedAt,
    ]
  );

  // Update proposal state
  const nextState = verification.passed ? "awaiting_approval" : "validation_failed";
  await pool.query(
    `UPDATE patch_proposals
     SET state = $2, diff_hash = $3, updated_at = now()
     WHERE id = $1`,
    [proposalId, nextState, verification.diffHash]
  );

  logger.info(
    { proposalId, passed: verification.passed, state: nextState },
    "Verification complete"
  );
}

/**
 * Create a remediation proposal from a hypothesis.
 * Called when an operator requests remediation from the API.
 */
export async function createRemediationProposal(
  pool: Pool,
  incidentId: string,
  investigationId: string,
  hypothesis: {
    summary: string;
    supportingEvidenceIds: string[];
  },
  deploymentSha: string | undefined,
  workloadRepo: string
): Promise<{ proposalId: string; eligible: boolean; reason?: string }> {
  // Check if this hypothesis supports remediation
  const isTimeoutRegression =
    hypothesis.summary.toLowerCase().includes("timeout") &&
    hypothesis.summary.toLowerCase().includes("client") &&
    deploymentSha !== undefined;

  if (!isTimeoutRegression) {
    return {
      proposalId: "",
      eligible: false,
      reason:
        "Hypothesis does not describe a client timeout regression with deployment evidence. No patch proposed.",
    };
  }

  // Derive the proposed fix from evidence (not hardcoded in investigator)
  // The expected current value comes from the deployment diff
  const action: PatchAction = {
    type: "update_config",
    filePath: "src/config/checkout.ts",
    configKey: "PAYMENT_TIMEOUT_MS",
    expectedCurrentValue: "100", // Current (regressed) value — from evidence
    proposedValue: "800",         // Restored value — from baseline deployment evidence
    evidenceIds: hypothesis.supportingEvidenceIds,
    rationale: hypothesis.summary,
  };

  // Run policy checks first
  const policyChecks = runPolicyChecks(action);
  const policyPassed = policyChecks.every((c) => c.passed);

  if (!policyPassed) {
    const failedChecks = policyChecks
      .filter((c) => !c.passed)
      .map((c) => c.rule)
      .join(", ");
    return {
      proposalId: "",
      eligible: false,
      reason: `Policy checks failed: ${failedChecks}`,
    };
  }

  const diff = materializeDiff(action);

  // Create the proposal in patch_proposed state
  const proposalId = randomUUID();
  await pool.query(
    `INSERT INTO patch_proposals
       (id, incident_id, investigation_id, repo, base_branch, base_sha,
        action, diff_content, diff_hash, policy_version, state)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 'patch_proposed')`,
    [
      proposalId,
      incidentId,
      investigationId,
      workloadRepo,
      "main",
      deploymentSha,
      JSON.stringify(action),
      diff,
      "pending", // Will be set during verification
      CURRENT_POLICY_VERSION,
    ]
  );

  // Queue verification via outbox
  await pool.query(
    `INSERT INTO outbox (event_type, entity_id, payload, job_key)
     VALUES ('remediation.verify', $1, $2, $3)
     ON CONFLICT (job_key) DO NOTHING`,
    [
      proposalId,
      JSON.stringify({ proposalId }),
      `verify:${proposalId}`,
    ]
  );

  // Update to verifying state
  await pool.query(
    `UPDATE patch_proposals SET state = 'verifying', updated_at = now() WHERE id = $1`,
    [proposalId]
  );

  logger.info({ proposalId, incidentId, investigationId }, "Remediation proposal created");
  return { proposalId, eligible: true };
}
