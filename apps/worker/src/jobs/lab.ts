/**
 * Lab controller jobs (privileged, predefined actions only).
 *
 * scenario_a: commits a config change to the workload repo with a neutral message,
 *             records a real deployment observation (real SHAs) and deploys the
 *             committed value to the checkout service.
 * scenario_b: raises payment latency; checkout revision is untouched.
 * reset:      restores payment latency and the baseline checkout config, and
 *             deploys whatever revision is then at the head of the base branch.
 *
 * Scenario identity stays here: commit messages, release IDs and deployment rows
 * are neutral, so the investigator only ever sees what a real deploy would show.
 */
import pino from "pino";
import type { Pool } from "@reanimate/core";
import type { WorkerConfig } from "../config.js";
import { getBranchHead, getFileAtRef, putFile } from "../github/gh.js";
import { readConfigValue, setConfigValue } from "../remediation/config-edit.js";
import { ALLOWLISTED_KEYS } from "../verification/sandbox.js";

const logger = pino({ name: "worker:lab" });

/** Lab-private constants (never visible to the investigator) */
const BASELINE_TIMEOUT_MS = 800;
const FAULT_TIMEOUT_MS = 100;
const BASELINE_PAYMENT_LATENCY_MS = 300;
const FAULT_PAYMENT_LATENCY_MS = 1500;
const KEY = ALLOWLISTED_KEYS[0];

export interface LabJobData {
  runId: string;
  scenario?: string;
  trafficRps?: number;
  ttlSeconds?: number;
  action?: "start" | "reset";
}

export async function runLabJob(data: LabJobData, pool: Pool, config: WorkerConfig): Promise<void> {
  const { runId, action = "start" } = data;
  logger.info({ runId, action }, "Lab job starting");
  try {
    if (action === "reset") {
      await resetRun(runId, pool, config);
    } else {
      await startRun(runId, data.scenario, pool, config);
    }
  } catch (err) {
    logger.error({ err, runId }, `Lab ${action} failed`);
    await pool.query(
      "UPDATE lab_runs SET status = 'failed', failure_reason = $2, updated_at = now() WHERE id = $1",
      [runId, (err instanceof Error ? err.message : String(err)).slice(0, 500)]
    );
  }
}

async function startRun(runId: string, scenario: string | undefined, pool: Pool, config: WorkerConfig) {
  await setRunStatus(pool, runId, "injecting");

  if (scenario === "scenario_a") {
    await commitAndDeployTimeout(pool, config, FAULT_TIMEOUT_MS, "chore: tune checkout client settings");
  } else if (scenario === "scenario_b") {
    await setPaymentLatency(config, FAULT_PAYMENT_LATENCY_MS);
  } else {
    throw new Error(`Unknown scenario selector`);
  }

  await setRunStatus(pool, runId, "observing");
  logger.info({ runId }, "Fault injected; observing");
}

async function resetRun(runId: string, pool: Pool, config: WorkerConfig) {
  await setPaymentLatency(config, BASELINE_PAYMENT_LATENCY_MS);
  await commitAndDeployTimeout(pool, config, BASELINE_TIMEOUT_MS, "chore: update checkout client settings");
  await pool.query(
    `UPDATE lab_runs SET status = 'idle', completed_at = now(), cleaned_up_at = now(), updated_at = now()
     WHERE id = $1`,
    [runId]
  );
  logger.info({ runId }, "Lab run reset to baseline");
}

/**
 * Ensure the workload repo's base branch has KEY = value (committing only if needed),
 * then deploy the head revision: record the deployment and push the value to checkout.
 */
async function commitAndDeployTimeout(pool: Pool, config: WorkerConfig, value: number, message: string) {
  const repo = config.GITHUB_REPO;
  const branch = config.GITHUB_BASE_BRANCH;
  const path = config.WORKLOAD_CONFIG_PATH;

  const previousSha = await getBranchHead(repo, branch);
  const file = await getFileAtRef(repo, path, previousSha);
  const current = readConfigValue(file.content, KEY);

  let deployedSha = previousSha;
  if (current !== value) {
    const updated = setConfigValue(file.content, KEY, current, value);
    deployedSha = await putFile(repo, branch, path, updated, file.blobSha, message);
  }

  // "Deploy": the running checkout takes the value from the committed revision
  const deployedFile = await getFileAtRef(repo, path, deployedSha);
  const deployedValue = readConfigValue(deployedFile.content, KEY);
  await setCheckoutTimeout(config, deployedValue);

  if (deployedSha !== previousSha) {
    await pool.query(
      `INSERT INTO deployment_observations
         (service, environment, sha, previous_sha, deployed_at, release_id, diff_url)
       VALUES ('checkout', 'demo', $1, $2, now(), $3, $4)
       ON CONFLICT (service, environment, sha) DO NOTHING`,
      [
        deployedSha,
        previousSha,
        `rel-${deployedSha.slice(0, 7)}`,
        `https://github.com/${repo}/compare/${previousSha}...${deployedSha}`,
      ]
    );
  }
  logger.info({ deployedSha: deployedSha.slice(0, 8), deployedValue }, "Checkout revision deployed");
}

async function setCheckoutTimeout(config: WorkerConfig, timeoutMs: number) {
  await postInternalConfig(new URL("/internal/config", config.CHECKOUT_SERVICE_URL), {
    payment_timeout_ms: timeoutMs,
  });
}

async function setPaymentLatency(config: WorkerConfig, latencyMs: number) {
  await postInternalConfig(new URL("/internal/config", config.PAYMENT_SERVICE_URL), {
    latency_ms: latencyMs,
  });
}

async function postInternalConfig(url: URL, body: Record<string, number>) {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(5000),
  });
  if (!res.ok) throw new Error(`${url.host} rejected config change: HTTP ${res.status}`);
}

async function setRunStatus(pool: Pool, runId: string, status: string) {
  await pool.query("UPDATE lab_runs SET status = $2, updated_at = now() WHERE id = $1", [runId, status]);
}
