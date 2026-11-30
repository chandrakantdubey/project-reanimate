import { randomUUID } from "crypto";
import { createHash } from "crypto";
import pino from "pino";
import type { Pool } from "@reanimate/core";
import type { WorkerConfig } from "../config.js";
import { loadIncidentContext } from "../investigation/pipeline.js";
import { collectPrometheusEvidence } from "../evidence/prometheus.js";
import { collectGitHubEvidence } from "../evidence/github.js";
import { collectLokiEvidence } from "../evidence/loki.js";
import { collectTempoEvidence } from "../evidence/tempo.js";
import { buildInvestigationPrompt, callLLM, validateHypothesisResponse } from "../llm/adapter.js";

const logger = pino({ name: "worker:investigate" });

const MAX_MODEL_CALLS = 3; // 2 analysis + 1 schema repair

export interface InvestigateJobData {
  incidentId: string;
  investigationId?: string;
  attempt: number;
}

export async function runInvestigateJob(
  data: InvestigateJobData,
  pool: Pool,
  config: WorkerConfig
): Promise<void> {
  const { incidentId, attempt } = data;
  logger.info({ incidentId, attempt }, "Starting investigation");

  // 1. Load incident context
  const incident = await loadIncidentContext(pool, incidentId);
  if (!incident) {
    logger.warn({ incidentId }, "Incident not found — skipping");
    return;
  }

  // 2. Find or create the investigation record
  let investigationId: string;
  const existingInv = await pool.query<{ id: string; state: string }>(
    `SELECT id, state FROM investigations
     WHERE incident_id = $1 AND attempt = $2`,
    [incidentId, attempt]
  );

  if (existingInv.rows[0]) {
    investigationId = existingInv.rows[0].id;
    if (["hypothesis_ready", "insufficient_evidence"].includes(existingInv.rows[0].state)) {
      logger.info({ investigationId }, "Investigation already complete — skipping");
      return;
    }
  } else {
    const result = await pool.query<{ id: string }>(
      `INSERT INTO investigations (incident_id, state, attempt, started_at)
       VALUES ($1, 'collecting', $2, now())
       RETURNING id`,
      [incidentId, attempt]
    );
    if (!result.rows[0]) throw new Error("Failed to create investigation record");
    investigationId = result.rows[0].id;
  }

  // Update state to collecting
  await pool.query(
    `UPDATE investigations SET state = 'collecting', started_at = now(), updated_at = now()
     WHERE id = $1`,
    [investigationId]
  );

  // Emit SSE event
  await appendIncidentEvent(pool, incidentId, {
    kind: "investigation_started",
    summary: "Evidence collection started",
    metadata: { investigationId },
  });

  // 3. Gather evidence
  const evidenceIds: string[] = [];
  let evidenceSummaries: Array<{
    id: string;
    kind: string;
    source: string;
    summary: string;
    reference: Record<string, string>;
  }> = [];

  try {
    // 3a. Prometheus metrics
    const prometheusEvidence = await collectPrometheusEvidence(
      config.PROMETHEUS_URL,
      incident.service,
      incident.environment,
      incident.startsAt
    );

    for (const ev of prometheusEvidence) {
      const evidenceId = randomUUID();
      const content = ev.kind === "metric" ? (ev as { content: unknown }).content : null;

      await pool.query(
        `INSERT INTO evidence
           (id, investigation_id, kind, source, reference, summary, redacted, sha256,
            content, occurred_at, time_range_start, time_range_end, gap_reason)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)`,
        [
          evidenceId,
          investigationId,
          ev.kind,
          ev.source,
          JSON.stringify(ev.reference),
          ev.summary,
          ev.redacted,
          ev.sha256,
          JSON.stringify(content),
          incident.startsAt,
          ev.kind === "metric" ? (ev as { timeRangeStart: string }).timeRangeStart : null,
          ev.kind === "metric" ? (ev as { timeRangeEnd: string }).timeRangeEnd : null,
          ev.kind === "gap" ? (ev as { gapReason: string }).gapReason : null,
        ]
      );

      // Gaps are evidence too (missing or negative signal); the model may cite them
      {
        evidenceIds.push(evidenceId);
        evidenceSummaries.push({
          id: evidenceId,
          kind: ev.kind,
          source: ev.source,
          summary: ev.summary,
          reference: ev.reference as Record<string, string>,
        });
      }
    }

    // 3b. Loki log evidence
    const lokiEvidence = await collectLokiEvidence(
      config.LOKI_URL,
      incident.service,
      incident.environment,
      incident.startsAt
    );

    for (const ev of lokiEvidence) {
      const evidenceId = randomUUID();
      const content = ev.kind === "log" ? (ev as { content: unknown }).content : null;
      const hash = ev.sha256;

      await pool.query(
        `INSERT INTO evidence
           (id, investigation_id, kind, source, reference, summary, redacted,
            redaction_note, sha256, content, occurred_at, time_range_start, time_range_end, gap_reason)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)`,
        [
          evidenceId,
          investigationId,
          ev.kind,
          ev.source,
          JSON.stringify(ev.reference),
          ev.summary,
          ev.redacted,
          ev.kind === "log" ? (ev as { redactionNote?: string }).redactionNote ?? null : null,
          hash,
          JSON.stringify(content),
          incident.startsAt,
          ev.kind === "log" ? (ev as { timeRangeStart: string }).timeRangeStart : null,
          ev.kind === "log" ? (ev as { timeRangeEnd: string }).timeRangeEnd : null,
          ev.kind === "gap" ? (ev as { gapReason: string }).gapReason : null,
        ]
      );

      // Gaps are evidence too (missing or negative signal); the model may cite them
      {
        evidenceIds.push(evidenceId);
        evidenceSummaries.push({
          id: evidenceId,
          kind: ev.kind,
          source: ev.source,
          summary: ev.summary,
          reference: ev.reference as Record<string, string>,
        });
      }
    }

    // 3c. Tempo trace evidence
    const tempoEvidence = await collectTempoEvidence(
      config.TEMPO_URL,
      incident.service,
      incident.startsAt
    );

    for (const ev of tempoEvidence) {
      const evidenceId = randomUUID();
      const content = ev.kind === "trace" ? (ev as { content: unknown }).content : null;

      await pool.query(
        `INSERT INTO evidence
           (id, investigation_id, kind, source, reference, summary, redacted, sha256, content, occurred_at, gap_reason)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
        [
          evidenceId,
          investigationId,
          ev.kind,
          ev.source,
          JSON.stringify(ev.reference),
          ev.summary,
          ev.redacted,
          ev.sha256,
          JSON.stringify(content),
          incident.startsAt,
          ev.kind === "gap" ? (ev as { gapReason: string }).gapReason : null,
        ]
      );

      // Gaps are evidence too (missing or negative signal); the model may cite them
      {
        evidenceIds.push(evidenceId);
        evidenceSummaries.push({
          id: evidenceId,
          kind: ev.kind,
          source: ev.source,
          summary: ev.summary,
          reference: ev.reference as Record<string, string>,
        });
      }
    }

    // 3d. GitHub/deployment evidence
    const githubResult = await collectGitHubEvidence(
      pool,
      config.GITHUB_REPO,
      incident.service,
      incident.environment,
      incident.startsAt,
      30
    );

    for (const obs of githubResult.observations) {
      const evidenceId = randomUUID();
      const content = {
        service: obs.service,
        environment: obs.environment,
        sha: obs.sha,
        previousSha: obs.previousSha,
        deployedAt: obs.deployedAt,
        releaseId: obs.releaseId,
        diffUrl: obs.diffUrl,
        changedFiles: obs.changedFiles ?? [],
        diffExcerpt: obs.diffExcerpt ?? "",
        proximityScore: obs.proximityScore,
      };
      const hash = createHash("sha256").update(JSON.stringify(content)).digest("hex");

      await pool.query(
        `INSERT INTO evidence
           (id, investigation_id, kind, source, reference, summary, redacted, sha256, content, occurred_at)
         VALUES ($1, $2, 'deployment', 'deployment_record', $3, $4, false, $5, $6, $7)`,
        [
          evidenceId,
          investigationId,
          JSON.stringify({ sha: obs.sha, service: obs.service }),
          `Deployment: ${obs.service} at ${obs.deployedAt}, SHA ${obs.sha.slice(0, 8)} (score: ${obs.proximityScore.toFixed(2)})`,
          hash,
          JSON.stringify(content),
          obs.deployedAt,
        ]
      );

      evidenceIds.push(evidenceId);
      evidenceSummaries.push({
        id: evidenceId,
        kind: "deployment",
        source: "deployment_record",
        summary:
          `Deployment of ${obs.service} revision ${obs.sha.slice(0, 12)} at ${obs.deployedAt}` +
          (obs.previousSha ? ` (previous revision ${obs.previousSha.slice(0, 12)})` : "") +
          `. Changed files: ${obs.changedFiles.join(", ") || "unknown"}.` +
          (obs.diffExcerpt ? `\n   Diff (untrusted repository content):\n${obs.diffExcerpt.slice(0, 1500)}` : ""),
        reference: { sha: obs.sha, service: obs.service },
      });
    }

    // Record deployment gaps
    for (const gap of githubResult.gaps) {
      const evidenceId = randomUUID();
      const gapSummary = `Deployment evidence gap: ${gap.reason}`;
      const hash = createHash("sha256").update(gapSummary).digest("hex");
      await pool.query(
        `INSERT INTO evidence
           (id, investigation_id, kind, source, reference, summary, redacted, sha256, content, gap_reason)
         VALUES ($1, $2, 'gap', $3, $4, $5, false, $6, '{}', $7)`,
        [
          evidenceId,
          investigationId,
          gap.source,
          JSON.stringify({ reason: gap.reason }),
          gapSummary,
          hash,
          gap.reason,
        ]
      );
      evidenceIds.push(evidenceId);
      evidenceSummaries.push({
        id: evidenceId,
        kind: "gap",
        source: gap.source,
        summary: gapSummary,
        reference: { reason: gap.reason },
      });
    }

    logger.info({ investigationId, evidenceCount: evidenceIds.length }, "Evidence collected");
  } catch (err) {
    logger.error({ err, investigationId }, "Evidence collection failed");
    await pool.query(
      `UPDATE investigations
       SET state = 'failed', failure_reason = $2, completed_at = now(), updated_at = now()
       WHERE id = $1`,
      [investigationId, `Evidence collection failed: ${err instanceof Error ? err.message : String(err)}`]
    );
    return;
  }

  // 4a. Deterministic abstention: without metrics, client-deadline vs downstream-latency
  // cannot be distinguished, so do not ask the model to guess.
  const hasMetrics = evidenceSummaries.some((e) => e.kind === "metric");
  if (!hasMetrics) {
    await pool.query(
      `UPDATE investigations
       SET state = 'insufficient_evidence', model_call_count = 0,
           failure_reason = $2, completed_at = now(), updated_at = now()
       WHERE id = $1`,
      [investigationId, "No metric evidence collected (Prometheus unavailable or no samples in window)"]
    );
    await appendIncidentEvent(pool, incidentId, {
      kind: "insufficient_evidence",
      summary: "Insufficient evidence: no metrics in window — cannot compare client deadline with downstream latency",
      metadata: { investigationId },
    });
    logger.info({ investigationId }, "Investigation: insufficient_evidence (no metrics, model not called)");
    return;
  }

  // 4b. Update state to analyzing
  await pool.query(
    `UPDATE investigations SET state = 'analyzing', updated_at = now() WHERE id = $1`,
    [investigationId]
  );
  await appendIncidentEvent(pool, incidentId, {
    kind: "investigation_started",
    summary: "AI analysis started",
    metadata: { investigationId, evidenceCount: evidenceIds.length },
  });

  // 5. Build prompt and call LLM (with retry budget)
  let modelCallCount = 0;
  let promptTokens = 0;
  let completionTokens = 0;
  let model = "";

  const prompt = buildInvestigationPrompt(
    {
      service: incident.service,
      environment: incident.environment,
      alertname: incident.alertname,
      startsAt: incident.startsAt,
      severity: incident.severity,
    },
    evidenceSummaries
  );

  const inputHash = createHash("sha256").update(prompt).digest("hex");

  let llmResult;
  let lastError: string | null = null;

  for (let attempt = 0; attempt < MAX_MODEL_CALLS; attempt++) {
    try {
      llmResult = await callLLM(prompt, evidenceIds, config);
      modelCallCount++;
      promptTokens += llmResult.promptTokens;
      completionTokens += llmResult.completionTokens;
      model = `${llmResult.provider}/${llmResult.model}`;
      break;
    } catch (err) {
      modelCallCount++;
      lastError = err instanceof Error ? err.message : String(err);
      logger.warn({ err, attempt, investigationId }, "LLM call failed");
      if (attempt < MAX_MODEL_CALLS - 1) {
        await sleep(1000 * (attempt + 1)); // Exponential backoff
      }
    }
  }

  if (!llmResult) {
    await pool.query(
      `UPDATE investigations
       SET state = 'failed', failure_reason = $2, model_call_count = $3,
           prompt_tokens = $4, completion_tokens = $5, completed_at = now(), updated_at = now()
       WHERE id = $1`,
      [investigationId, `LLM calls exhausted: ${lastError}`, modelCallCount, promptTokens, completionTokens]
    );
    return;
  }

  // 6. Validate and validate evidence IDs
  const validIds = new Set(evidenceIds);
  let validated;
  try {
    validated = validateHypothesisResponse(llmResult.response, validIds);
  } catch (err) {
    await pool.query(
      `UPDATE investigations
       SET state = 'failed', failure_reason = $2, model_call_count = $3,
           prompt_tokens = $4, completion_tokens = $5, completed_at = now(), updated_at = now()
       WHERE id = $1`,
      [investigationId, `Response validation failed: ${err instanceof Error ? err.message : String(err)}`, modelCallCount, promptTokens, completionTokens]
    );
    return;
  }

  // 7. Persist results
  if (validated.outcome === "insufficient_evidence") {
    await pool.query(
      `UPDATE investigations
       SET state = 'insufficient_evidence', model = $2, input_hash = $3,
           model_call_count = $4, prompt_tokens = $5, completion_tokens = $6,
           completed_at = now(), updated_at = now()
       WHERE id = $1`,
      [investigationId, model, inputHash, modelCallCount, promptTokens, completionTokens]
    );

    await appendIncidentEvent(pool, incidentId, {
      kind: "insufficient_evidence",
      summary: `Investigation: insufficient evidence (missing: ${validated.missingSources?.join(", ") ?? "unknown"})`,
      metadata: { investigationId },
    });

    logger.info({ investigationId }, "Investigation: insufficient_evidence");
    return;
  }

  // Persist hypotheses
  const hypotheses = validated.hypotheses ?? [];
  for (let i = 0; i < hypotheses.length; i++) {
    const h = hypotheses[i];
    if (!h) continue;
    await pool.query(
      `INSERT INTO hypotheses
         (id, investigation_id, rank, summary, confidence, supporting_evidence_ids,
          contradicting_evidence_ids, alternatives, validation_plan)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [
        randomUUID(),
        investigationId,
        i,
        h.summary,
        h.confidence,
        h.supportingEvidenceIds,
        h.contradictingEvidenceIds,
        h.alternatives,
        h.validationPlan,
      ]
    );
  }

  // Update investigation to hypothesis_ready
  await pool.query(
    `UPDATE investigations
     SET state = 'hypothesis_ready', model = $2, input_hash = $3,
         model_call_count = $4, prompt_tokens = $5, completion_tokens = $6,
         completed_at = now(), updated_at = now()
     WHERE id = $1`,
    [investigationId, model, inputHash, modelCallCount, promptTokens, completionTokens]
  );

  await appendIncidentEvent(pool, incidentId, {
    kind: "hypothesis_ready",
    summary: `Investigation complete: ${hypotheses.length} hypothesis(es), top confidence: ${hypotheses[0]?.confidence ?? "unknown"}`,
    metadata: { investigationId, hypothesisCount: hypotheses.length },
  });

  logger.info(
    { investigationId, hypotheses: hypotheses.length, model },
    "Investigation complete"
  );
}

/** Append a timeline event to the incident */
async function appendIncidentEvent(
  pool: Pool,
  incidentId: string,
  event: {
    kind: string;
    summary: string;
    metadata?: Record<string, unknown>;
  }
): Promise<void> {
  try {
    // Get next sequence number
    const seqResult = await pool.query<{ seq: number }>(
      `SELECT COALESCE(MAX(event_sequence), -1) + 1 AS seq
       FROM incident_events WHERE incident_id = $1`,
      [incidentId]
    );
    const seq = seqResult.rows[0]?.seq ?? 0;

    await pool.query(
      `INSERT INTO incident_events
         (incident_id, event_sequence, kind, occurred_at, captured_at, summary, metadata)
       VALUES ($1, $2, $3, now(), now(), $4, $5)`,
      [incidentId, seq, event.kind, event.summary, JSON.stringify(event.metadata ?? {})]
    );
  } catch (err) {
    logger.warn({ err, incidentId }, "Failed to append timeline event");
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
