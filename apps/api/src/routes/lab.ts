import type { FastifyInstance } from "fastify";
import type { Pool } from "@reanimate/core";
import { StartLabRunRequest } from "@reanimate/contracts";
import type { Config } from "../config.js";

export async function registerLabRoutes(
  app: FastifyInstance,
  pool: Pool,
  config: Config
): Promise<void> {
  // GET /v1/lab/status — environment readiness, active run, last finished run
  app.get("/v1/lab/status", async (_request, reply) => {
    const probe = async (name: string, url: string) => {
      const started = Date.now();
      try {
        const res = await fetch(url, { signal: AbortSignal.timeout(2000) });
        return { name, passed: res.ok, message: res.ok ? `${Date.now() - started} ms` : `HTTP ${res.status}` };
      } catch (err) {
        return { name, passed: false, message: err instanceof Error ? err.message : "unreachable" };
      }
    };
    const dbCheck = await pool
      .query("SELECT 1")
      .then(() => ({ name: "database", passed: true, message: "connected" }))
      .catch(() => ({ name: "database", passed: false, message: "unreachable" }));
    const checks = [
      dbCheck,
      ...(await Promise.all([
        probe("checkout service", `${config.CHECKOUT_SERVICE_URL}/healthz`),
        probe("payment service", `${config.PAYMENT_SERVICE_URL}/healthz`),
        probe("prometheus", `${config.PROMETHEUS_URL}/-/ready`),
        probe("alertmanager", `${config.ALERTMANAGER_URL}/-/ready`),
      ])),
    ];

    const cols = `id, environment, status, settings, started_at, expires_at, completed_at,
      cleaned_up_at, linked_incident_id, failure_reason, created_at, updated_at,
      traffic_sent, traffic_ok, traffic_failed, baseline_checked_at`;
    const active = await pool.query(
      `SELECT ${cols} FROM lab_runs
       WHERE environment = 'demo' AND status IN ('preparing','healthy','injecting','observing','resetting')
       LIMIT 1`
    );
    const last = await pool.query(
      `SELECT ${cols} FROM lab_runs
       WHERE environment = 'demo' AND status NOT IN ('preparing','healthy','injecting','observing','resetting')
       ORDER BY updated_at DESC LIMIT 1`
    );

    return reply.status(200).send({
      readiness: {
        environment: "demo",
        ready: checks.every((c) => c.passed) && active.rows.length === 0,
        checks,
        activeRunId: active.rows[0]?.id ?? undefined,
        checkedAt: new Date().toISOString(),
      },
      activeRun: active.rows[0] ? rowToLabRun(active.rows[0]) : undefined,
      lastRun: last.rows[0] ? rowToLabRun(last.rows[0]) : undefined,
    });
  });

  // POST /v1/lab/runs
  app.post("/v1/lab/runs", async (request, reply) => {
    const body = StartLabRunRequest.safeParse(request.body);
    if (!body.success) {
      return reply.status(422).send({
        type: "https://reanimate.dev/errors/validation",
        title: "Invalid request",
        status: 422,
        detail: body.error.issues.map((i) => i.message).join("; "),
        traceId: request.id,
      });
    }

    const { scenario, settings, idempotencyKey } = body.data;
    const trafficRps = settings?.trafficRps ?? 5;
    const ttlSeconds = settings?.ttlSeconds ?? 300;
    const expiresAt = new Date(Date.now() + ttlSeconds * 1000).toISOString();

    const client = await pool.connect();
    try {
      await client.query("BEGIN");

      // Check for conflicting active run
      const existing = await client.query(
        `SELECT id FROM lab_runs
         WHERE environment = 'demo'
           AND status IN ('preparing','healthy','injecting','observing','resetting')
         LIMIT 1`
      );
      if (existing.rows.length > 0) {
        await client.query("ROLLBACK");
        return reply.status(409).send({
          type: "https://reanimate.dev/errors/conflict",
          title: "Conflict",
          status: 409,
          detail: "A lab run is already active in this environment. Reset it before starting a new one.",
          traceId: request.id,
        });
      }

      // Hosted-demo abuse limit: signed-in users share a rolling 24h run budget.
      // The service bearer (operator scripts) is exempt but its runs still count.
      const cap = config.LAB_MAX_RUNS_PER_DAY;
      if (cap > 0 && request.caller.kind === "user") {
        const recent = await client.query<{ n: string }>(
          `SELECT count(*)::text AS n FROM lab_runs
           WHERE environment = 'demo' AND created_at > now() - interval '24 hours'`
        );
        if (Number(recent.rows[0]?.n ?? 0) >= cap) {
          await client.query("ROLLBACK");
          return reply.status(429).send({
            type: "https://reanimate.dev/errors/rate-limited",
            title: "Too Many Requests",
            status: 429,
            detail: `The demo lab allows ${cap} runs per 24 hours and that budget is used up. Public replays remain available.`,
            traceId: request.id,
          });
        }
      }
      // Create the lab run
      const runResult = await client.query(
        `INSERT INTO lab_runs
           (environment, status, settings, started_at, expires_at)
         VALUES ($1, 'preparing', $2, now(), $3)
         RETURNING id`,
        ["demo", JSON.stringify({ trafficRps, ttlSeconds }), expiresAt]
      );
      const runId = runResult.rows[0].id as string;

      // Store ground truth (private — never exposed through investigator endpoints)
      await client.query(
        `INSERT INTO lab_run_ground_truth
           (run_id, scenario, expected_diagnosis, expected_action)
         VALUES ($1, $2, $3, $4)`,
        [
          runId,
          scenario,
          scenario === "scenario_a"
            ? "client_timeout_regression"
            : "downstream_dependency_degradation",
          scenario === "scenario_a" ? "restore_timeout_to_800ms" : "none",
        ]
      );

      // Queue lab start action
      await client.query(
        `INSERT INTO outbox (event_type, entity_id, payload, job_key)
         VALUES ('lab.start', $1, $2, $3)
         ON CONFLICT (job_key) DO NOTHING`,
        [
          runId,
          JSON.stringify({ runId, scenario, trafficRps, ttlSeconds }),
          `lab:start:${idempotencyKey}`,
        ]
      );

      await client.query("COMMIT");

      request.log.info({ runId, scenario }, "Lab run started");
      return reply.status(202).send({ runId, status: "preparing" });
    } catch (err: unknown) {
      await client.query("ROLLBACK");
      // Unique constraint violation means concurrent start
      if (typeof err === "object" && err !== null && "code" in err && (err as { code: string }).code === "23505") {
        return reply.status(409).send({
          type: "https://reanimate.dev/errors/conflict",
          title: "Conflict",
          status: 409,
          detail: "Concurrent lab run start detected",
          traceId: request.id,
        });
      }
      throw err;
    } finally {
      client.release();
    }
  });

  // POST /v1/lab/runs/:id/reset
  app.post("/v1/lab/runs/:id/reset", async (request, reply) => {
    const { id } = request.params as { id: string };

    // Transition to resetting
    const result = await pool.query(
      `UPDATE lab_runs
       SET status = 'resetting', updated_at = now()
       WHERE id = $1 AND environment = 'demo'
         AND status IN ('preparing','healthy','injecting','observing','failed')
       RETURNING id`,
      [id]
    );

    if (!result.rows[0]) {
      return reply.status(404).send({
        type: "https://reanimate.dev/errors/not-found",
        title: "Not Found",
        status: 404,
        detail: `Lab run ${id} not found or cannot be reset in its current state`,
        traceId: request.id,
      });
    }

    // Queue reset action via outbox
    await pool.query(
      `INSERT INTO outbox (event_type, entity_id, payload, job_key)
       VALUES ('lab.reset', $1, $2, $3)
       ON CONFLICT (job_key) DO NOTHING`,
      [id, JSON.stringify({ runId: id }), `lab:reset:${id}:${Date.now()}`]
    );

    return reply.status(200).send({ status: "resetting" });
  });
}

function rowToLabRun(r: Record<string, unknown>) {
  return {
    id: r.id,
    environment: r.environment,
    status: r.status,
    settings: r.settings,
    startedAt: r.started_at ? (r.started_at as Date).toISOString() : new Date().toISOString(),
    expiresAt: (r.expires_at as Date).toISOString(),
    completedAt: r.completed_at ? (r.completed_at as Date).toISOString() : undefined,
    cleanedUpAt: r.cleaned_up_at ? (r.cleaned_up_at as Date).toISOString() : undefined,
    linkedIncidentId: r.linked_incident_id ?? undefined,
    traffic: {
      sent: Number(r.traffic_sent ?? 0),
      ok: Number(r.traffic_ok ?? 0),
      failed: Number(r.traffic_failed ?? 0),
    },
    baselineCheckedAt: r.baseline_checked_at ? (r.baseline_checked_at as Date).toISOString() : undefined,
    failureReason: r.failure_reason ?? undefined,
    createdAt: (r.created_at as Date).toISOString(),
    updatedAt: (r.updated_at as Date).toISOString(),
  };
}
