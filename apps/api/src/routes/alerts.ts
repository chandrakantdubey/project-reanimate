import type { FastifyInstance } from "fastify";
import type { Pool } from "@reanimate/core";
import { ingestAlert } from "@reanimate/core";
import { AlertmanagerPayload } from "@reanimate/contracts";
import type { Config } from "../config.js";
import { webhookIngest } from "./metrics.js";

const MAX_BODY_SIZE = 128 * 1024; // 128 KB

export async function registerAlertRoutes(
  app: FastifyInstance,
  pool: Pool,
  config: Config
): Promise<void> {
  app.post(
    "/internal/alerts",
    {
      config: { rawBody: true },
      bodyLimit: MAX_BODY_SIZE,
    },
    async (request, reply) => {
      // Parse and validate the Alertmanager payload
      const result = AlertmanagerPayload.safeParse(request.body);
      if (!result.success) {
        webhookIngest.inc({ status: "invalid" });
        return reply.status(422).send({
          type: "https://reanimate.dev/errors/validation",
          title: "Invalid Alertmanager payload",
          status: 422,
          detail: result.error.issues
            .map((i) => `${i.path.join(".")}: ${i.message}`)
            .join("; "),
          traceId: request.id,
        });
      }

      const payload = result.data;
      const projectId = config.DEFAULT_PROJECT_ID;

      const results: Array<{
        fingerprint: string;
        incidentId: string;
        newJob: boolean;
      }> = [];

      for (const alert of payload.alerts) {
        try {
          const { incidentId, newOutboxJob } = await ingestAlert(
            pool,
            projectId,
            alert
          );
          results.push({
            fingerprint: alert.fingerprint,
            incidentId,
            newJob: newOutboxJob,
          });
          request.log.info(
            {
              fingerprint: alert.fingerprint,
              incidentId,
              status: alert.status,
              newOutboxJob,
            },
            "Alert ingested"
          );
        } catch (err) {
          request.log.error(
            { err, fingerprint: alert.fingerprint },
            "Failed to ingest alert"
          );
          webhookIngest.inc({ status: "unavailable" });
          // Return 503 so Alertmanager retries
          return reply.status(503).send({
            type: "https://reanimate.dev/errors/service-unavailable",
            title: "Service Unavailable",
            status: 503,
            detail: "Failed to persist alert. Alertmanager should retry.",
            traceId: request.id,
          });
        }
      }

      webhookIngest.inc({ status: "accepted" });
      return reply.status(202).send({ accepted: results.length, results });
    }
  );
}
