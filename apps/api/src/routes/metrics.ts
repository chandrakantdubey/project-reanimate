import type { FastifyInstance } from "fastify";
import type { Pool } from "@reanimate/core";
import client from "prom-client";

export const registry = new client.Registry();
client.collectDefaultMetrics({ register: registry, prefix: "reanimate_api_" });

export const webhookIngest = new client.Counter({
  name: "reanimate_webhook_ingest_total",
  help: "Alertmanager webhook deliveries by outcome",
  labelNames: ["status"] as const,
  registers: [registry],
});

/** GET /metrics — unauthenticated, for the local Prometheus only. Contains no incident data. */
export async function registerMetricsRoute(app: FastifyInstance, pool: Pool): Promise<void> {
  const outboxPending = new client.Gauge({
    name: "reanimate_outbox_pending",
    help: "Outbox rows not yet published to the queue",
    registers: [registry],
  });
  const outboxOldest = new client.Gauge({
    name: "reanimate_outbox_oldest_pending_seconds",
    help: "Age of the oldest unpublished outbox row",
    registers: [registry],
  });
  const investigations = new client.Gauge({
    name: "reanimate_investigations",
    help: "Investigation attempts by state",
    labelNames: ["state"] as const,
    registers: [registry],
  });

  app.get("/metrics", async (_req, reply) => {
    try {
      const o = await pool.query<{ n: string; age: number | null }>(
        `SELECT count(*) AS n, EXTRACT(EPOCH FROM now() - min(created_at)) AS age
         FROM outbox WHERE published_at IS NULL`
      );
      outboxPending.set(Number(o.rows[0]?.n ?? 0));
      outboxOldest.set(Number(o.rows[0]?.age ?? 0));
      const inv = await pool.query<{ state: string; n: string }>(
        "SELECT state, count(*) AS n FROM investigations GROUP BY state"
      );
      investigations.reset();
      for (const r of inv.rows) investigations.set({ state: r.state }, Number(r.n));
    } catch {
      // database down: still expose process metrics
    }
    return reply.header("Content-Type", registry.contentType).send(await registry.metrics());
  });
}
