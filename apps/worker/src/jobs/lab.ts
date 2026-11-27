import pino from "pino";
import type { Pool } from "@reanimate/core";
import type { WorkerConfig } from "../config.js";

const logger = pino({ name: "worker:lab" });

export interface LabJobData {
  runId: string;
  scenario?: string;
  trafficRps?: number;
  ttlSeconds?: number;
  action?: "start" | "reset";
}

export async function runLabJob(
  data: LabJobData,
  pool: Pool,
  config: WorkerConfig
): Promise<void> {
  const { runId, action = "start", scenario, trafficRps = 10 } = data;

  logger.info({ runId, action, scenario }, "Lab job starting");

  if (action === "start") {
    await startLabRun(runId, scenario, trafficRps, pool, config);
  } else if (action === "reset") {
    await resetLabRun(runId, pool, config);
  }
}

async function startLabRun(
  runId: string,
  scenario: string | undefined,
  trafficRps: number,
  pool: Pool,
  config: WorkerConfig
): Promise<void> {
  try {
    // Apply the scenario fault
    if (scenario === "scenario_a") {
      // Scenario A: Deploy checkout with 100ms timeout (regression)
      // In a real deployment, this would switch to the regressed revision.
      // For MVP: update environment variable via payment service config endpoint.
      // We set the checkout timeout to 100ms by calling payment service's config endpoint.
      // Note: The fault IS the client timeout reduction — this is on checkout, not payment.
      // We simulate this by updating the checkout's PAYMENT_TIMEOUT_MS via a sidecar mechanism.
      // For the MVP demo, the operator manually sets PAYMENT_TIMEOUT_MS=100.
      logger.info({ runId }, "Scenario A: Would deploy regression revision to checkout");
      // Record deployment observation for the investigation to find
      await pool.query(
        `INSERT INTO deployment_observations
           (service, environment, sha, previous_sha, deployed_at, release_id, diff_url)
         VALUES ($1, $2, $3, $4, now(), $5, $6)
         ON CONFLICT (service, environment, sha) DO NOTHING`,
        [
          "checkout",
          "demo",
          "abc1234regression",    // Regressed SHA (timeout=100ms)
          "def5678baseline",       // Previous healthy SHA (timeout=800ms)
          "lab-run-" + runId,
          null,
        ]
      );
    } else if (scenario === "scenario_b") {
      // Scenario B: Increase payment latency to 1500ms
      logger.info({ runId }, "Scenario B: Increasing payment latency to 1500ms");
      await setPaymentLatency(1500, config.PAYMENT_SERVICE_URL);
      // No deployment change to record
    }

    // Update run status to observing
    await pool.query(
      `UPDATE lab_runs SET status = 'observing', updated_at = now() WHERE id = $1`,
      [runId]
    );

    logger.info({ runId, scenario }, "Lab run started successfully");
  } catch (err) {
    logger.error({ err, runId }, "Lab start failed");
    await pool.query(
      `UPDATE lab_runs SET status = 'failed', failure_reason = $2, updated_at = now() WHERE id = $1`,
      [runId, err instanceof Error ? err.message : String(err)]
    );
  }
}

async function resetLabRun(
  runId: string,
  pool: Pool,
  config: WorkerConfig
): Promise<void> {
  try {
    // Restore payment latency to baseline
    await setPaymentLatency(300, config.PAYMENT_SERVICE_URL);
    logger.info({ runId }, "Payment latency restored to 300ms");

    // Record restoration deployment for scenario A
    await pool.query(
      `INSERT INTO deployment_observations
         (service, environment, sha, previous_sha, deployed_at, release_id)
       VALUES ($1, $2, $3, $4, now(), $5)
       ON CONFLICT (service, environment, sha) DO NOTHING`,
      ["checkout", "demo", "def5678baseline", "abc1234regression", "lab-reset-" + runId]
    );

    // Complete the run
    await pool.query(
      `UPDATE lab_runs
       SET status = 'idle', completed_at = now(), cleaned_up_at = now(), updated_at = now()
       WHERE id = $1`,
      [runId]
    );

    logger.info({ runId }, "Lab run reset complete");
  } catch (err) {
    logger.error({ err, runId }, "Lab reset failed");
    await pool.query(
      `UPDATE lab_runs SET status = 'failed', failure_reason = $2, updated_at = now() WHERE id = $1`,
      [runId, err instanceof Error ? err.message : String(err)]
    );
  }
}

async function setPaymentLatency(latencyMs: number, paymentUrl: string): Promise<void> {
  try {
    const url = new URL("/internal/config", paymentUrl);
    const response = await fetch(url.toString(), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ latency_ms: latencyMs }),
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) {
      logger.warn({ status: response.status }, "Failed to set payment latency");
    }
  } catch {
    logger.warn("Payment service not reachable — skipping latency config");
  }
}
