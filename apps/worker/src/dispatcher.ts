import pino from "pino";
import type { Queue } from "bullmq";
import { getPool, claimPendingOutbox, markOutboxPublished, recordOutboxFailure } from "@reanimate/core";
import type { WorkerConfig } from "./config.js";

const logger = pino({ name: "worker:dispatcher" });

/** Poll the outbox and dispatch pending jobs to BullMQ */
export async function dispatchPendingOutbox(
  queue: Queue,
  config: WorkerConfig
): Promise<number> {
  const pool = getPool();
  const rows = await claimPendingOutbox(pool, 10);
  let dispatched = 0;

  for (const row of rows) {
    try {
      await queue.add(
        row.event_type,
        row.payload,
        {
          jobId: row.job_key,
          removeOnComplete: { count: 100 },
          removeOnFail: { count: 50 },
          attempts: 3,
          backoff: { type: "exponential", delay: 2000 },
        }
      );

      await markOutboxPublished(pool, row.id);
      dispatched++;
      logger.debug({ jobKey: row.job_key, eventType: row.event_type }, "Job dispatched");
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
