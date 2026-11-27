import { createHash } from "crypto";
import type { Pool } from "@reanimate/core";

/**
 * Investigation pipeline — orchestrates the full flow:
 *
 * 1. Resolve incident context
 * 2. Gather evidence (deterministic, bounded, from real telemetry sources)
 * 3. Build redacted prompt bundle
 * 4. Call LLM provider with structured output
 * 5. Validate evidence references
 * 6. Persist investigation + hypotheses
 * 7. Optionally materialize remediation proposal (if policy permits)
 */

export interface IncidentContext {
  incidentId: string;
  service: string;
  environment: string;
  startsAt: string;
  severity: string;
  alertname: string;
}

export async function loadIncidentContext(
  pool: Pool,
  incidentId: string
): Promise<IncidentContext | null> {
  const result = await pool.query(
    `SELECT id, service, environment, starts_at, severity, alertname
     FROM incidents WHERE id = $1`,
    [incidentId]
  );
  if (!result.rows[0]) return null;
  const r = result.rows[0];
  return {
    incidentId: r.id,
    service: r.service,
    environment: r.environment,
    startsAt: (r.starts_at as Date).toISOString(),
    severity: r.severity,
    alertname: r.alertname,
  };
}

export function sha256(content: string): string {
  return createHash("sha256").update(content).digest("hex");
}
