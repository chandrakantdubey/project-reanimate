import type { FastifyInstance } from "fastify";
import type { Config } from "../config.js";

/**
 * Bearer token authentication for private routes.
 * Public routes (/healthz, /readyz, /replay/*) are excluded.
 */
export async function registerAuthPlugin(
  app: FastifyInstance,
  config: Config
): Promise<void> {
  app.addHook("onRequest", async (request, reply) => {
    const { url } = request;

    // Public paths — no auth required
    if (
      url === "/healthz" ||
      url === "/readyz" ||
      url === "/metrics" ||
      url.startsWith("/v1/replay/") ||
      url.startsWith("/replay/")
    ) {
      return;
    }

    // Alertmanager internal webhook — uses its own secret
    if (url.startsWith("/internal/alerts")) {
      const authHeader = request.headers["authorization"];
      const expected = `Bearer ${config.ALERTMANAGER_WEBHOOK_SECRET}`;
      if (!authHeader || authHeader !== expected) {
        return reply.status(401).send({
          type: "https://reanimate.dev/errors/unauthorized",
          title: "Unauthorized",
          status: 401,
          detail: "Invalid or missing webhook secret",
          traceId: request.id,
        });
      }
      return;
    }

    // All /v1/* routes require the API secret
    if (url.startsWith("/v1/")) {
      const authHeader = request.headers["authorization"];
      const expected = `Bearer ${config.REANIMATE_API_SECRET}`;
      if (!authHeader || authHeader !== expected) {
        return reply.status(401).send({
          type: "https://reanimate.dev/errors/unauthorized",
          title: "Unauthorized",
          status: 401,
          detail: "Missing or invalid Authorization header",
          traceId: request.id,
        });
      }
    }
  });
}
