import pino from "pino";
import type { Queue } from "bullmq";
import {
  getPool,
  claimPendingOutbox,
  markOutboxPublished,
  recordOutboxFailure,
} from "@reanimate/core";
import type { WorkerConfig } from "./config.js";

const logger = pino({ name: "worker:dispatcher" });

/** Map outbox event_type to the correct BullMQ queue */
function queueForEventType(
  eventType: string,
  queues: Record<string, Queue>
): Queue | null {
  if (eventType.startsWith("investigation.")) return queues["investigation"] ?? null;
  if (eventType.startsWith("lab.")) return queues["lab"] ?? null;
  if (eventType.startsWith("pr.")) return queues["pullRequests"] ?? null;
  if (eventType.startsWith("remediation.")) return queues["remediation"] ?? null;
  return null;
}

/** Poll the outbox and dispatch pending jobs to BullMQ */
export async function dispatchPendingOutbox(
  queues: Record<string, Queue>,
  _config: WorkerConfig
): Promise<number> {
  const pool = getPool();
  const rows = await claimPendingOutbox(pool, 10);
  let dispatched = 0;

  for (const row of rows) {
    const queue = queueForEventType(row.event_type, queues);
    if (!queue) {
      logger.warn({ eventType: row.event_type }, "No queue for event type — skipping");
      await markOutboxPublished(pool, row.id);
      continue;
    }

    try {
      await queue.add(row.event_type, row.payload, {
        jobId: row.job_key,
        removeOnComplete: { count: 100 },
        removeOnFail: { count: 50 },
        attempts: 3,
        backoff: { type: "exponential", delay: 2000 },
      });

      await markOutboxPublished(pool, row.id);
      dispatched++;
      logger.debug(
        { jobKey: row.job_key, eventType: row.event_type },
        "Job dispatched"
      );
    } catch (err) {
      logger.error({ err, jobKey: row.job_key }, "Failed to dispatch job");
      await recordOutboxFailure(
        pool,
        row.id,
        err instanceof Error ? err.message : String(err)
      );
    }
  }

  return dispatched;
}
