import type { FastifyInstance } from "fastify";
import type { Pool } from "@reanimate/core";
import { checkConnection } from "@reanimate/core";

export async function registerHealthRoutes(
  app: FastifyInstance,
  pool: Pool
): Promise<void> {
  // Liveness — always OK if process is running
  app.get("/healthz", async (_request, reply) => {
    return reply.status(200).send({ status: "ok" });
  });

  // Readiness — requires DB connectivity
  app.get("/readyz", async (request, reply) => {
    const dbOk = await checkConnection(pool);
    if (!dbOk) {
      return reply.status(503).send({
        status: "unavailable",
        checks: { database: false },
      });
    }
    return reply.status(200).send({
      status: "ok",
      checks: { database: true },
    });
  });
}
