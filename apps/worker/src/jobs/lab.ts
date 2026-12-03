/**
 * Lab controller (privileged, predefined actions only).
 *
 * start:  preparing → bounded traffic + healthy-baseline check → healthy
 *         → injecting (scenario action) → observing
 * reset:  stop traffic, restore payment latency and baseline config, deploy head → idle
 * expiry: the reconciler resets any active run past its TTL.
 *
 * scenario_a commits a config change to the workload repo with a neutral message and
 * deploys it; scenario_b raises payment latency and leaves checkout untouched.
 * Scenario identity never leaves this module: commit messages, release IDs and
 * deployment rows are neutral, so the investigator sees only what a deploy would show.
 */
import pino from "pino";
import { randomUUID } from "crypto";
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
const BASELINE_SECONDS = 20;
const MAX_RPS = 20;
const PRODUCTS = [
  { id: "prod-001", price: 1499 },
  { id: "prod-002", price: 12999 },
  { id: "prod-003", price: 2499 },
];

export interface LabJobData {
  runId: string;
  scenario?: string;
  trafficRps?: number;
  ttlSeconds?: number;
  action?: "start" | "reset";
}

// ─── Bounded traffic (one generator per run, in this process) ───────────────

interface Traffic {
  timer: NodeJS.Timeout;
  flush: NodeJS.Timeout;
  sent: number;
  ok: number;
  failed: number;
}
const traffic = new Map<string, Traffic>();

function startTraffic(runId: string, rps: number, pool: Pool, config: WorkerConfig): Traffic {
  stopTraffic(runId);
  const t: Traffic = { sent: 0, ok: 0, failed: 0 } as Traffic;
  const target = new URL("/checkout", config.CHECKOUT_SERVICE_URL);
  t.timer = setInterval(() => {
    const p = PRODUCTS[Math.floor(Math.random() * PRODUCTS.length)]!;
    t.sent++;
    fetch(target, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ order_id: randomUUID(), product_id: p.id, amount: p.price, currency: "USD" }),
      signal: AbortSignal.timeout(10_000),
    })
      .then((r) => (r.ok ? t.ok++ : t.failed++))
      .catch(() => t.failed++);
  }, 1000 / Math.min(Math.max(rps, 1), MAX_RPS));
  t.flush = setInterval(() => {
    pool
      .query("UPDATE lab_runs SET traffic_sent = $2, traffic_ok = $3, traffic_failed = $4 WHERE id = $1", [
        runId, t.sent, t.ok, t.failed,
      ])
      .catch(() => {});
  }, 3000);
  traffic.set(runId, t);
  return t;
}

function stopTraffic(runId: string): void {
  const t = traffic.get(runId);
  if (!t) return;
  clearInterval(t.timer);
  clearInterval(t.flush);
  traffic.delete(runId);
}

export function isTrafficRunning(runId: string): boolean {
  return traffic.has(runId);
}

// ─── Jobs ────────────────────────────────────────────────────────────────────

export async function runLabJob(data: LabJobData, pool: Pool, config: WorkerConfig): Promise<void> {
  const { runId, action = "start" } = data;
  logger.info({ runId, action }, "Lab job starting");
  try {
    if (action === "reset") await resetRun(runId, pool, config);
    else await startRun(runId, data, pool, config);
  } catch (err) {
    stopTraffic(runId);
    logger.error({ err, runId }, `Lab ${action} failed`);
    await pool.query(
      "UPDATE lab_runs SET status = 'failed', failure_reason = $2, updated_at = now() WHERE id = $1",
      [runId, (err instanceof Error ? err.message : String(err)).slice(0, 500)]
    );
  }
}

async function startRun(runId: string, data: LabJobData, pool: Pool, config: WorkerConfig) {
  const run = await pool.query<{ status: string }>("SELECT status FROM lab_runs WHERE id = $1", [runId]);
  if (run.rows[0]?.status !== "preparing") {
    logger.warn({ runId, status: run.rows[0]?.status }, "Run is not preparing — skipping start");
    return;
  }

  // Baseline: start from known-good settings and verify healthy traffic
  await setPaymentLatency(config, BASELINE_PAYMENT_LATENCY_MS);
  await deployHead(pool, config);
  const t = startTraffic(runId, data.trafficRps ?? 5, pool, config);
  await sleep(BASELINE_SECONDS * 1000);
  const errorRatio = t.sent === 0 ? 1 : t.failed / Math.max(t.ok + t.failed, 1);
  if (t.ok === 0 || errorRatio > 0.05) {
    throw new Error(`Baseline unhealthy: ${t.ok} ok, ${t.failed} failed in ${BASELINE_SECONDS}s`);
  }
  // Only advance if nobody reset the run during the baseline (guarded transition)
  const advanced = await pool.query(
    "UPDATE lab_runs SET status = 'healthy', baseline_checked_at = now(), updated_at = now() WHERE id = $1 AND status = 'preparing'",
    [runId]
  );
  if (advanced.rowCount === 0) {
    stopTraffic(runId);
    return;
  }

  await setRunStatus(pool, runId, "injecting");
  if (data.scenario === "scenario_a") {
    const sha = await commitTimeout(config, FAULT_TIMEOUT_MS, "chore: tune checkout client settings");
    await deployHead(pool, config, sha);
  } else if (data.scenario === "scenario_b") {
    await setPaymentLatency(config, FAULT_PAYMENT_LATENCY_MS);
  } else {
    throw new Error("Unknown scenario selector");
  }
  await setRunStatus(pool, runId, "observing");
  logger.info({ runId }, "Fault injected; observing");
}

async function resetRun(runId: string, pool: Pool, config: WorkerConfig) {
  stopTraffic(runId);
  await setPaymentLatency(config, BASELINE_PAYMENT_LATENCY_MS);
  const sha = await commitTimeout(config, BASELINE_TIMEOUT_MS, "chore: update checkout client settings");
  await deployHead(pool, config, sha);
  await pool.query(
    `UPDATE lab_runs SET status = 'idle', completed_at = now(), cleaned_up_at = now(), updated_at = now()
     WHERE id = $1`,
    [runId]
  );
  logger.info({ runId }, "Lab run reset to baseline");
}

/**
 * Periodic reconciliation (called from the worker loop):
 * - reset runs past their TTL
 * - resume traffic for observing runs after a worker restart
 * - link the first incident detected during a run (lab-side metadata only)
 */
export async function reconcileLabRuns(pool: Pool, config: WorkerConfig): Promise<void> {
  const expired = await pool.query<{ id: string }>(
    `UPDATE lab_runs SET status = 'resetting', failure_reason = COALESCE(failure_reason, 'expired'), updated_at = now()
     WHERE expires_at < now() AND status IN ('preparing','healthy','injecting','observing')
     RETURNING id`
  );
  for (const r of expired.rows) {
    stopTraffic(r.id);
    await pool.query(
      `INSERT INTO outbox (event_type, entity_id, payload, job_key)
       VALUES ('lab.reset', $1, $2, $3) ON CONFLICT (job_key) DO NOTHING`,
      [r.id, JSON.stringify({ runId: r.id }), `lab:reset:${r.id}`]
    );
    logger.info({ runId: r.id }, "Lab run expired; reset queued");
  }

  const observing = await pool.query<{ id: string; settings: { trafficRps?: number } }>(
    "SELECT id, settings FROM lab_runs WHERE status = 'observing'"
  );
  for (const r of observing.rows) {
    if (!isTrafficRunning(r.id)) startTraffic(r.id, r.settings.trafficRps ?? 5, pool, config);
  }

  await pool.query(
    `UPDATE lab_runs r SET linked_incident_id = (
       SELECT i.id FROM incidents i
       WHERE i.environment = r.environment AND i.created_at >= r.started_at
       ORDER BY i.created_at ASC LIMIT 1)
     WHERE r.linked_incident_id IS NULL AND r.status IN ('observing','resetting','idle','completed')
       AND r.started_at IS NOT NULL`
  );
}

// ─── Workload actions ────────────────────────────────────────────────────────

/** Ensure the base branch has KEY = value, committing only if it differs. */
/** Commit the timeout value if it differs; returns the commit that carries it (new or current head) */
async function commitTimeout(config: WorkerConfig, value: number, message: string): Promise<string> {
  const repo = config.GITHUB_REPO;
  const head = await getBranchHead(repo, config.GITHUB_BASE_BRANCH);
  const file = await getFileAtRef(repo, config.WORKLOAD_CONFIG_PATH, head);
  const current = readConfigValue(file.content, KEY);
  if (current === value) return head;
  return putFile(
    repo, config.GITHUB_BASE_BRANCH, config.WORKLOAD_CONFIG_PATH,
    setConfigValue(file.content, KEY, current, value), file.blobSha, message
  );
}

/**
 * "Deploy" a revision (default: the head of the base branch) to checkout and record a deployment
 * observation whenever the deployed revision changes (lab commit, reset or a merged PR).
 */
async function deployHead(pool: Pool, config: WorkerConfig, sha?: string): Promise<void> {
  const repo = config.GITHUB_REPO;
  // Right after our own commit, GitHub can still report the previous branch head for a moment;
  // deploy the exact commit we just created instead of re-reading the branch.
  const head = sha ?? (await getBranchHead(repo, config.GITHUB_BASE_BRANCH));
  const file = await getFileAtRef(repo, config.WORKLOAD_CONFIG_PATH, head);
  const value = readConfigValue(file.content, KEY);
  await setCheckoutTimeout(config, value);

  const last = await pool.query<{ sha: string }>(
    `SELECT sha FROM deployment_observations
     WHERE service = 'checkout' AND environment = 'demo'
     ORDER BY deployed_at DESC LIMIT 1`
  );
  const previous = last.rows[0]?.sha;
  if (previous === head) return;

  await pool.query(
    `INSERT INTO deployment_observations
       (service, environment, sha, previous_sha, deployed_at, release_id, diff_url)
     VALUES ('checkout', 'demo', $1, $2, now(), $3, $4)
     ON CONFLICT (service, environment, sha) DO UPDATE SET deployed_at = now(), previous_sha = EXCLUDED.previous_sha`,
    [
      head,
      previous ?? null,
      `rel-${head.slice(0, 7)}`,
      previous ? `https://github.com/${repo}/compare/${previous}...${head}` : null,
    ]
  );
  logger.info({ deployedSha: head.slice(0, 8), previous: previous?.slice(0, 8) }, "Checkout revision deployed");
}

async function setCheckoutTimeout(config: WorkerConfig, timeoutMs: number) {
  await postInternalConfig(new URL("/internal/config", config.CHECKOUT_SERVICE_URL), { payment_timeout_ms: timeoutMs });
}

async function setPaymentLatency(config: WorkerConfig, latencyMs: number) {
  await postInternalConfig(new URL("/internal/config", config.PAYMENT_SERVICE_URL), { latency_ms: latencyMs });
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

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}
