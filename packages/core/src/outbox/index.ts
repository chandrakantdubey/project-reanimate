import type { Pool } from "../db/index.js";

export interface OutboxRow {
  id: string;
  event_type: string;
  entity_id: string;
  payload: unknown;
  job_key: string;
  attempt: number;
}

/**
 * Claim pending outbox rows for dispatching.
 * Uses SELECT FOR UPDATE SKIP LOCKED to safely handle concurrent dispatchers.
 */
export async function claimPendingOutbox(
  pool: Pool,
  batchSize = 10
): Promise<OutboxRow[]> {
  const result = await pool.query<OutboxRow>(
    `SELECT id, event_type, entity_id, payload, job_key, attempt
     FROM outbox
     WHERE published_at IS NULL
     ORDER BY created_at ASC
     LIMIT $1
     FOR UPDATE SKIP LOCKED`,
    [batchSize]
  );
  return result.rows;
}

/**
 * Mark an outbox row as published (after the BullMQ job is enqueued).
 * Only call this after confirmed enqueue.
 */
export async function markOutboxPublished(
  pool: Pool,
  outboxId: string
): Promise<void> {
  await pool.query(
    "UPDATE outbox SET published_at = now() WHERE id = $1",
    [outboxId]
  );
}

/**
 * Record a dispatch failure and increment attempt count.
 */
export async function recordOutboxFailure(
  pool: Pool,
  outboxId: string,
  error: string
): Promise<void> {
  await pool.query(
    `UPDATE outbox
     SET attempt = attempt + 1, last_error = $2
     WHERE id = $1`,
    [outboxId, error]
  );
}
