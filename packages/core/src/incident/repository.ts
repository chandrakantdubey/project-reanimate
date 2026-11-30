import type { Pool } from "../db/index.js";
import type { AlertItem } from "@reanimate/contracts";
import {
  incidentEpisodeKey,
  alertDeliveryKey,
  investigationJobKey,
} from "./keys.js";
import { isValidTransition } from "./transitions.js";

/** Ingest a single alert item into the database.
 *
 * Performs a fully atomic transaction:
 *   1. Upsert incident (INSERT ON CONFLICT)
 *   2. Insert alert_event (INSERT ON CONFLICT DO NOTHING)
 *   3. Insert outbox row for investigation scheduling
 *
 * Returns the incident ID and whether a new outbox job was enqueued.
 */
export async function ingestAlert(
  pool: Pool,
  projectId: string,
  alert: AlertItem
): Promise<{ incidentId: string; newOutboxJob: boolean }> {
  const environment = alert.labels["environment"] ?? "default";
  const service = alert.labels["service"] ?? "unknown";
  const severity = normalizeSeverity(alert.labels["severity"]);
  const alertname = alert.labels["alertname"] ?? "UnknownAlert";

  const episodeKey = incidentEpisodeKey(
    projectId,
    environment,
    alert.fingerprint,
    alert.startsAt
  );
  const deliveryKey = alertDeliveryKey(
    episodeKey,
    alert.status,
    alert.endsAt ?? null
  );

  const client = await pool.connect();
  try {
    await client.query("BEGIN");

    // Upsert incident — unique on (project_id, environment, fingerprint, starts_at)
    const incidentResult = await client.query<{ id: string; status: string; version: number }>(
      `INSERT INTO incidents
         (project_id, fingerprint, alertname, service, environment, severity, status, summary, starts_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       ON CONFLICT (project_id, environment, fingerprint, starts_at)
       DO UPDATE SET updated_at = now()
       RETURNING id, status, version`,
      [
        projectId,
        alert.fingerprint,
        alertname,
        service,
        environment,
        severity,
        "firing",
        alert.annotations?.["summary"] ?? null,
        alert.startsAt,
      ]
    );

    const incident = incidentResult.rows[0];
    if (!incident) throw new Error("Failed to upsert incident");

    const incidentId = incident.id;

    // Handle resolved → update status if valid transition
    if (
      alert.status === "resolved" &&
      isValidTransition(incident.status as "firing" | "acknowledged" | "resolved", "resolved")
    ) {
      await client.query(
        `UPDATE incidents
         SET status = 'resolved', resolved_at = $2, updated_at = now(), version = version + 1
         WHERE id = $1 AND status != 'resolved'`,
        [incidentId, alert.endsAt ?? new Date().toISOString()]
      );
    }

    // Insert alert event — idempotent
    const eventResult = await client.query(
      `INSERT INTO alert_events (incident_id, event_key, status, payload)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (event_key) DO NOTHING`,
      [incidentId, deliveryKey, alert.status, JSON.stringify(alert)]
    );

    // Timeline: one event per distinct delivery (the incident row lock serializes this)
    if ((eventResult.rowCount ?? 0) > 0) {
      const firing = alert.status === "firing";
      await client.query(
        `INSERT INTO incident_events (incident_id, event_sequence, kind, occurred_at, summary, metadata)
         SELECT $1, COALESCE(MAX(event_sequence), -1) + 1, $2, $3, $4, $5
         FROM incident_events WHERE incident_id = $1`,
        [
          incidentId,
          firing ? "alert_firing" : "alert_resolved",
          firing ? alert.startsAt : (alert.endsAt ?? new Date().toISOString()),
          firing
            ? `${alertname} firing: ${alert.annotations?.["summary"] ?? ""}`.trim()
            : `${alertname} resolved`,
          JSON.stringify({ fingerprint: alert.fingerprint }),
        ]
      );
    }

    // Alert-driven investigation: exactly once per incident (fixed job key).
    // Alertmanager repeats a firing alert every repeat_interval; repeats must not
    // start new investigations. Re-runs are an explicit API action.
    let newOutboxJob = false;
    if (alert.status === "firing") {
      const outboxResult = await client.query(
        `INSERT INTO outbox (event_type, entity_id, payload, job_key)
         VALUES ('investigation.enqueue', $1, $2, $3)
         ON CONFLICT (job_key) DO NOTHING`,
        [incidentId, JSON.stringify({ incidentId, attempt: 0 }), investigationJobKey(incidentId, 0)]
      );
      newOutboxJob = (outboxResult.rowCount ?? 0) > 0;
    }

    await client.query("COMMIT");
    return { incidentId, newOutboxJob };
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
}

function normalizeSeverity(raw: string | undefined): "critical" | "warning" | "info" {
  if (raw === "critical") return "critical";
  if (raw === "warning") return "warning";
  return "info";
}
