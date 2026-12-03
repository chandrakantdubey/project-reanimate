import type { FastifyInstance } from "fastify";
import type { Pool } from "@reanimate/core";
import { z } from "zod";

const ListQuerySchema = z.object({
  cursor: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(25),
  status: z.enum(["firing", "acknowledged", "resolved"]).optional(),
  service: z.string().optional(),
  environment: z.string().optional(),
  severity: z.enum(["critical", "warning", "info"]).optional(),
});

export async function registerIncidentRoutes(
  app: FastifyInstance,
  pool: Pool
): Promise<void> {
  // GET /v1/incidents
  app.get("/v1/incidents", async (request, reply) => {
    const query = ListQuerySchema.safeParse(request.query);
    if (!query.success) {
      return reply.status(422).send({
        type: "https://reanimate.dev/errors/validation",
        title: "Invalid query parameters",
        status: 422,
        detail: query.error.issues.map((i) => i.message).join("; "),
        traceId: request.id,
      });
    }

    const { cursor, limit, status, service, environment, severity } = query.data;

    const conditions: string[] = ["project_id = $1"];
    const params: unknown[] = ["00000000-0000-0000-0000-000000000001"];
    let idx = 2;

    if (status) {
      conditions.push(`status = $${idx++}`);
      params.push(status);
    }
    if (service) {
      conditions.push(`service = $${idx++}`);
      params.push(service);
    }
    if (environment) {
      conditions.push(`environment = $${idx++}`);
      params.push(environment);
    }
    if (severity) {
      conditions.push(`severity = $${idx++}`);
      params.push(severity);
    }
    if (cursor) {
      conditions.push(`(starts_at, id) < (SELECT starts_at, id FROM incidents WHERE id = $${idx++})`);
      params.push(cursor);
    }

    const whereClause = conditions.join(" AND ");
    const rows = await pool.query(
      `SELECT id, fingerprint, alertname, service, environment, severity, status,
              summary, starts_at, resolved_at, created_at, version
       FROM incidents
       WHERE ${whereClause}
       ORDER BY starts_at DESC, id DESC
       LIMIT $${idx}`,
      [...params, limit + 1]
    );

    const items = rows.rows.slice(0, limit).map(rowToIncidentSummary);
    const nextCursor = rows.rows.length > limit ? rows.rows[limit - 1]?.id : undefined;

    return reply.status(200).send({ items, nextCursor });
  });

  // GET /v1/incidents/:id
  app.get("/v1/incidents/:id", async (request, reply) => {
    const { id } = request.params as { id: string };

    const incidentResult = await pool.query(
      `SELECT id, project_id, fingerprint, alertname, service, environment, severity, status,
              summary, starts_at, resolved_at, acknowledged_at, created_at, updated_at, version
       FROM incidents WHERE id = $1 AND project_id = $2`,
      [id, "00000000-0000-0000-0000-000000000001"]
    );

    if (!incidentResult.rows[0]) {
      return reply.status(404).send({
        type: "https://reanimate.dev/errors/not-found",
        title: "Not Found",
        status: 404,
        detail: `Incident ${id} not found`,
        traceId: request.id,
      });
    }

    const investigationsResult = await pool.query(
      `SELECT id, incident_id, state, attempt, model, started_at, completed_at, failure_reason, created_at, updated_at
       FROM investigations WHERE incident_id = $1 ORDER BY attempt ASC`,
      [id]
    );

    const eventsResult = await pool.query(
      `SELECT id, kind, occurred_at, captured_at, summary
       FROM incident_events WHERE incident_id = $1
       ORDER BY occurred_at ASC, event_sequence ASC LIMIT 200`,
      [id]
    );

    return reply.status(200).send({
      incident: rowToIncident(incidentResult.rows[0]),
      investigations: investigationsResult.rows.map(rowToInvestigation),
      recentEvents: eventsResult.rows.map((e) => ({
        id: e.id,
        kind: e.kind,
        occurredAt: (e.occurred_at as Date).toISOString(),
        capturedAt: (e.captured_at as Date).toISOString(),
        summary: e.summary ?? undefined,
      })),
    });
  });

  // POST /v1/incidents/:id/acknowledge
  app.post("/v1/incidents/:id/acknowledge", async (request, reply) => {
    const { id } = request.params as { id: string };

    const result = await pool.query(
      `UPDATE incidents
       SET status = 'acknowledged', acknowledged_at = now(), updated_at = now(), version = version + 1
       WHERE id = $1 AND project_id = $2 AND status = 'firing'
       RETURNING id`,
      [id, "00000000-0000-0000-0000-000000000001"]
    );

    if (!result.rows[0]) {
      return reply.status(409).send({
        type: "https://reanimate.dev/errors/conflict",
        title: "Conflict",
        status: 409,
        detail: "Incident not found or cannot be acknowledged in its current state",
        traceId: request.id,
      });
    }

    return reply.status(200).send({ status: "acknowledged" });
  });

  // GET /v1/incidents/:id/events (SSE). Postgres is the source of truth: the
  // stream polls incident_events and resumes from Last-Event-ID.
  app.get("/v1/incidents/:id/events", async (request, reply) => {
    const { id } = request.params as { id: string };
    const exists = await pool.query("SELECT 1 FROM incidents WHERE id = $1 AND project_id = $2", [
      id,
      "00000000-0000-0000-0000-000000000001",
    ]);
    if (!exists.rows[0]) {
      return reply.status(404).send({ type: "https://reanimate.dev/errors/not-found", title: "Not Found", status: 404, traceId: request.id });
    }

    const header = request.headers["last-event-id"];
    let lastSeq = typeof header === "string" && /^\d+$/.test(header) ? Number(header) : -1;

    reply.hijack();
    reply.raw.writeHead(200, {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    });

    let closed = false;
    const push = async () => {
      if (closed) return;
      try {
        const events = await pool.query(
          `SELECT event_sequence, kind, occurred_at, summary
           FROM incident_events WHERE incident_id = $1 AND event_sequence > $2
           ORDER BY event_sequence ASC LIMIT 100`,
          [id, lastSeq]
        );
        for (const ev of events.rows) {
          lastSeq = Number(ev.event_sequence);
          reply.raw.write(
            `id: ${lastSeq}\nevent: incident.event\ndata: ${JSON.stringify({
              incidentId: id,
              kind: ev.kind,
              occurredAt: (ev.occurred_at as Date).toISOString(),
              summary: ev.summary,
            })}\n\n`
          );
        }
      } catch {
        // transient DB error: the client keeps Last-Event-ID and the next poll retries
      }
    };

    await push();
    const poll = setInterval(push, 2000);
    const heartbeat = setInterval(() => reply.raw.write(": heartbeat\n\n"), 15_000);
    request.raw.on("close", () => {
      closed = true;
      clearInterval(poll);
      clearInterval(heartbeat);
    });
  });

  // POST /v1/incidents/:id/investigations
  app.post("/v1/incidents/:id/investigations", async (request, reply) => {
    const { id } = request.params as { id: string };
    const body = request.body as { idempotencyKey?: string };
    const idempotencyKey = body?.idempotencyKey;

    // Check the incident exists
    const incident = await pool.query(
      "SELECT id FROM incidents WHERE id = $1 AND project_id = $2",
      [id, "00000000-0000-0000-0000-000000000001"]
    );
    if (!incident.rows[0]) {
      return reply.status(404).send({
        type: "https://reanimate.dev/errors/not-found",
        title: "Not Found",
        status: 404,
        detail: `Incident ${id} not found`,
        traceId: request.id,
      });
    }

    // Check for existing active/completed investigation
    const existing = await pool.query(
      `SELECT id, state FROM investigations
       WHERE incident_id = $1
       ORDER BY attempt DESC LIMIT 1`,
      [id]
    );

    if (existing.rows[0] && !["failed"].includes(existing.rows[0].state)) {
      return reply.status(200).send({
        investigationId: existing.rows[0].id,
        queued: false,
      });
    }

    // Queue via outbox
    const nextAttempt = existing.rows.length;
    const jobKey = idempotencyKey
      ? `investigate:manual:${idempotencyKey}`
      : `investigate:${id}:${nextAttempt}`;

    const client = await pool.connect();
    try {
      await client.query("BEGIN");

      const invResult = await client.query(
        `INSERT INTO investigations (incident_id, state, attempt)
         VALUES ($1, 'queued', $2)
         ON CONFLICT DO NOTHING
         RETURNING id`,
        [id, nextAttempt]
      );

      const investigationId = invResult.rows[0]?.id;
      if (!investigationId) {
        await client.query("ROLLBACK");
        return reply.status(409).send({
          type: "https://reanimate.dev/errors/conflict",
          title: "Conflict",
          status: 409,
          detail: "Investigation already in progress",
          traceId: request.id,
        });
      }

      await client.query(
        `INSERT INTO outbox (event_type, entity_id, payload, job_key)
         VALUES ('investigation.enqueue', $1, $2, $3)
         ON CONFLICT (job_key) DO NOTHING`,
        [id, JSON.stringify({ incidentId: id, investigationId, attempt: nextAttempt }), jobKey]
      );

      await client.query("COMMIT");
      return reply.status(202).send({ investigationId, queued: true });
    } catch (err) {
      await client.query("ROLLBACK");
      throw err;
    } finally {
      client.release();
    }
  });

  // GET /v1/investigations/:id
  app.get("/v1/investigations/:id", async (request, reply) => {
    const { id } = request.params as { id: string };

    const inv = await pool.query(
      `SELECT id, incident_id, state, attempt, model, input_hash, prompt_tokens,
              completion_tokens, model_call_count, failure_reason, started_at, completed_at,
              created_at, updated_at, model_output->'analysis' AS analysis
       FROM investigations WHERE id = $1`,
      [id]
    );
    if (!inv.rows[0]) {
      return reply.status(404).send({
        type: "https://reanimate.dev/errors/not-found",
        title: "Not Found",
        status: 404,
        traceId: request.id,
      });
    }

    const evidence = await pool.query(
      `SELECT id, investigation_id, kind, source, reference, summary, redacted,
              redaction_note, sha256, occurred_at, time_range_start, time_range_end,
              collected_at, gap_reason
       FROM evidence WHERE investigation_id = $1 ORDER BY collected_at ASC`,
      [id]
    );

    const hypotheses = await pool.query(
      `SELECT id, investigation_id, rank, summary, confidence,
              supporting_evidence_ids, contradicting_evidence_ids, alternatives,
              validation_plan, created_at
       FROM hypotheses WHERE investigation_id = $1 ORDER BY rank ASC`,
      [id]
    );

    const proposals = await pool.query(
      `SELECT id, state, diff_hash, stale_reason, created_at
       FROM patch_proposals WHERE investigation_id = $1 ORDER BY created_at DESC`,
      [id]
    );

    return reply.status(200).send({
      investigation: rowToInvestigation(inv.rows[0]),
      // Model reasoning (timeline, ruled-out causes); schema-validated with checked citations
      analysis: inv.rows[0].analysis ?? null,
      evidence: evidence.rows.map(rowToEvidence),
      hypotheses: hypotheses.rows.map(rowToHypothesis),
      proposals: proposals.rows.map((r) => ({
        id: r.id,
        state: r.state,
        diffHash: r.diff_hash,
        staleReason: r.stale_reason ?? null,
        createdAt: (r.created_at as Date).toISOString(),
      })),
    });
  });

  // POST /v1/investigations/:id/proposals — request an evidence-based remediation.
  // The worker decides eligibility deterministically; ineligible requests are
  // recorded as a "remediation_withheld" timeline event with the reason.
  app.post("/v1/investigations/:id/proposals", async (request, reply) => {
    const { id } = request.params as { id: string };

    const inv = await pool.query<{ state: string; incident_id: string }>(
      `SELECT i.state, i.incident_id FROM investigations i
       JOIN incidents x ON x.id = i.incident_id
       WHERE i.id = $1 AND x.project_id = $2`,
      [id, "00000000-0000-0000-0000-000000000001"]
    );
    const row = inv.rows[0];
    if (!row) {
      return reply.status(404).send({
        type: "https://reanimate.dev/errors/not-found",
        title: "Not Found",
        status: 404,
        traceId: request.id,
      });
    }
    if (row.state !== "hypothesis_ready") {
      return reply.status(409).send({
        type: "https://reanimate.dev/errors/conflict",
        title: "Conflict",
        status: 409,
        detail: `Investigation is ${row.state}; remediation requires hypothesis_ready`,
        traceId: request.id,
      });
    }

    // One proposal request per investigation (job_key dedupes repeats)
    await pool.query(
      `INSERT INTO outbox (event_type, entity_id, payload, job_key)
       VALUES ('remediation.propose', $1, $2, $3)
       ON CONFLICT (job_key) DO NOTHING`,
      [id, JSON.stringify({ investigationId: id }), `propose:${id}`]
    );

    return reply.status(202).send({ investigationId: id, queued: true });
  });
}

// --- Row mappers ---

function rowToIncidentSummary(r: Record<string, unknown>) {
  return {
    id: r.id,
    fingerprint: r.fingerprint,
    alertname: r.alertname,
    service: r.service,
    environment: r.environment,
    severity: r.severity,
    status: r.status,
    summary: r.summary ?? null,
    startsAt: (r.starts_at as Date).toISOString(),
    resolvedAt: r.resolved_at ? (r.resolved_at as Date).toISOString() : undefined,
    createdAt: (r.created_at as Date).toISOString(),
  };
}

function rowToIncident(r: Record<string, unknown>) {
  return {
    ...rowToIncidentSummary(r),
    projectId: r.project_id,
    acknowledgedAt: r.acknowledged_at ? (r.acknowledged_at as Date).toISOString() : undefined,
    updatedAt: (r.updated_at as Date).toISOString(),
    version: r.version,
  };
}

function rowToInvestigation(r: Record<string, unknown>) {
  return {
    id: r.id,
    incidentId: r.incident_id,
    state: r.state,
    attempt: r.attempt,
    model: r.model ?? null,
    inputHash: r.input_hash ?? null,
    promptTokens: r.prompt_tokens ?? null,
    completionTokens: r.completion_tokens ?? null,
    modelCallCount: r.model_call_count ?? 0,
    failureReason: r.failure_reason ?? null,
    startedAt: r.started_at ? (r.started_at as Date).toISOString() : null,
    completedAt: r.completed_at ? (r.completed_at as Date).toISOString() : null,
    createdAt: (r.created_at as Date).toISOString(),
    updatedAt: (r.updated_at as Date).toISOString(),
  };
}

function rowToEvidence(r: Record<string, unknown>) {
  return {
    id: r.id,
    investigationId: r.investigation_id,
    kind: r.kind,
    source: r.source,
    reference: r.reference,
    summary: r.summary,
    redacted: r.redacted,
    redactionNote: r.redaction_note ?? null,
    sha256: r.sha256,
    occurredAt: r.occurred_at ? (r.occurred_at as Date).toISOString() : null,
    timeRangeStart: r.time_range_start ? (r.time_range_start as Date).toISOString() : null,
    timeRangeEnd: r.time_range_end ? (r.time_range_end as Date).toISOString() : null,
    collectedAt: (r.collected_at as Date).toISOString(),
    gapReason: r.gap_reason ?? null,
  };
}

function rowToHypothesis(r: Record<string, unknown>) {
  return {
    id: r.id,
    investigationId: r.investigation_id,
    rank: r.rank,
    summary: r.summary,
    confidence: r.confidence,
    supportingEvidenceIds: r.supporting_evidence_ids ?? [],
    contradictingEvidenceIds: r.contradicting_evidence_ids ?? [],
    alternatives: r.alternatives ?? [],
    validationPlan: r.validation_plan ?? [],
    createdAt: (r.created_at as Date).toISOString(),
  };
}
