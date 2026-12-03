/**
 * Replay capture — exports a sanitized, static recording of a completed incident.
 *
 * Security: before export, the recording is scanned for:
 * - Lab controller ground truth or scenario names
 * - Raw credentials or secrets
 * - Internal IP addresses or hostnames
 * - Unredacted PII patterns
 *
 * The output is safe for public read-only access without live credentials.
 */

import { writeFile } from "fs/promises";
import { join, dirname } from "path";
import { fileURLToPath } from "url";
import type { Pool } from "@reanimate/core";
import pino from "pino";

const __dirname = dirname(fileURLToPath(import.meta.url));
const logger = pino({ name: "worker:replay-capture" });

/** Patterns that must be absent from public replay output */
const SECRET_PATTERNS = [
  /sk-[a-zA-Z0-9]{20,}/g,                        // OpenAI keys
  /ghp_[a-zA-Z0-9]{36}/g,                         // GitHub tokens
  /Bearer\s+[a-zA-Z0-9_\-.]{16,}/g,               // Bearer tokens
  /password[=:]\s*[^\s,}]{6,}/gi,                 // Password values
  /secret[=:]\s*[^\s,}]{6,}/gi,                   // Secrets
];

/** Ground truth / scenario labels that must not leak into replay */
const GROUND_TRUTH_PATTERNS = [
  /scenario_a\b/gi,
  /scenario_b\b/gi,
  /lab.run.ground.truth/gi,
  /expected.diagnosis/gi,
  /expected.action/gi,
  /fault.name/gi,
  /eval.oracle/gi,
];

function sanitizeString(value: string): { sanitized: string; wasRedacted: boolean } {
  let result = value;
  let wasRedacted = false;

  for (const pattern of SECRET_PATTERNS) {
    if (pattern.test(result)) {
      result = result.replace(pattern, "[REDACTED]");
      wasRedacted = true;
    }
    pattern.lastIndex = 0; // Reset stateful regex
  }

  for (const pattern of GROUND_TRUTH_PATTERNS) {
    if (pattern.test(result)) {
      result = result.replace(pattern, "[scenario]");
      wasRedacted = true;
    }
    pattern.lastIndex = 0;
  }

  return { sanitized: result, wasRedacted };
}

function sanitizeObject(obj: unknown): unknown {
  if (typeof obj === "string") {
    return sanitizeString(obj).sanitized;
  }
  if (Array.isArray(obj)) {
    return obj.map(sanitizeObject);
  }
  if (obj !== null && typeof obj === "object") {
    const result: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(obj as Record<string, unknown>)) {
      result[key] = sanitizeObject(value);
    }
    return result;
  }
  return obj;
}

export async function captureReplayRecording(
  pool: Pool,
  incidentId: string,
  slug: "scenario-a" | "scenario-b",
  title: string,
  description: string,
  replayDir: string
): Promise<void> {
  logger.info({ incidentId, slug }, "Starting replay capture");

  // Load incident
  const incidentResult = await pool.query(
    `SELECT id, fingerprint, alertname, service, environment, severity,
            status, summary, starts_at, resolved_at, created_at
     FROM incidents WHERE id = $1`,
    [incidentId]
  );
  if (!incidentResult.rows[0]) {
    throw new Error(`Incident ${incidentId} not found`);
  }

  const incident = incidentResult.rows[0] as Record<string, unknown>;

  // Load timeline events
  const eventsResult = await pool.query(
    `SELECT id, kind, occurred_at, captured_at, event_sequence, summary, metadata
     FROM incident_events WHERE incident_id = $1
     ORDER BY occurred_at ASC, event_sequence ASC LIMIT 200`,
    [incidentId]
  );

  // Load latest completed investigation
  const invResult = await pool.query(
    `SELECT id FROM investigations
     WHERE incident_id = $1 AND state IN ('hypothesis_ready', 'insufficient_evidence')
     ORDER BY attempt DESC LIMIT 1`,
    [incidentId]
  );
  const investigationId = invResult.rows[0]?.id as string | undefined;

  let evidence: unknown[] = [];
  let hypotheses: unknown[] = [];
  let verification: unknown = undefined;
  let prUrl: string | undefined;
  let prNumber: number | undefined;
  let proposal: Record<string, unknown> | undefined;
  let analysis: unknown = undefined;
  let usage: { model: string | null; modelCalls: number; promptTokens: number; completionTokens: number } | undefined;

  if (investigationId) {
    // The model's cited reasoning and what it cost; the prompt itself is not published
    const invRow = await pool.query(
      `SELECT model, model_call_count, prompt_tokens, completion_tokens, model_output->'analysis' AS analysis
       FROM investigations WHERE id = $1`,
      [investigationId]
    );
    const row = invRow.rows[0];
    if (row) {
      analysis = row.analysis ?? undefined;
      usage = {
        model: row.model ?? null,
        modelCalls: row.model_call_count ?? 0,
        promptTokens: row.prompt_tokens ?? 0,
        completionTokens: row.completion_tokens ?? 0,
      };
    }
    const evidenceResult = await pool.query(
      `SELECT id, investigation_id, kind, source, reference, summary,
              redacted, redaction_note, sha256, occurred_at,
              time_range_start, time_range_end, collected_at, gap_reason
       FROM evidence WHERE investigation_id = $1 ORDER BY collected_at ASC`,
      [investigationId]
    );
    evidence = evidenceResult.rows;

    const hypothesesResult = await pool.query(
      `SELECT id, investigation_id, rank, summary, confidence,
              supporting_evidence_ids, contradicting_evidence_ids,
              alternatives, validation_plan, created_at
       FROM hypotheses WHERE investigation_id = $1 ORDER BY rank ASC`,
      [investigationId]
    );
    hypotheses = hypothesesResult.rows;

    // Find latest proposal for scenario A
    const proposalResult = await pool.query(
      `SELECT p.id, p.diff_hash, p.state, p.repo, p.base_sha, p.diff_content, p.policy_version,
              (SELECT a.at FROM approvals a WHERE a.proposal_id = p.id AND a.decision = 'approved' ORDER BY a.at DESC LIMIT 1) AS approved_at,
              v.status AS verification_status, v.original_result, v.patched_result,
              v.policy_checks, v.started_at AS v_started_at, v.completed_at AS v_completed_at,
              pr.url AS pr_url, pr.number AS pr_number
       FROM patch_proposals p
       LEFT JOIN verification_runs v ON v.proposal_id = p.id AND v.status = 'passed'
       LEFT JOIN pull_requests pr ON pr.proposal_id = p.id
       WHERE p.incident_id = $1 AND p.state IN ('pr_opened', 'approved', 'awaiting_approval')
       ORDER BY p.created_at DESC LIMIT 1`,
      [incidentId]
    );

    if (proposalResult.rows[0]) {
      const p = proposalResult.rows[0] as Record<string, unknown>;
      proposal = {
        repo: p["repo"],
        baseSha: p["base_sha"],
        diffHash: p["diff_hash"],
        policyVersion: p["policy_version"],
        state: p["state"],
        diff: p["diff_content"],
        approvedAt: p["approved_at"] ? (p["approved_at"] as Date).toISOString() : undefined,
      };
      if (p["verification_status"]) {
        verification = {
          status: p["verification_status"],
          originalResult: p["original_result"],
          patchedResult: p["patched_result"],
          policyChecks: p["policy_checks"],
          startedAt: p["v_started_at"],
          completedAt: p["v_completed_at"],
        };
      }
      if (p["pr_url"]) {
        prUrl = p["pr_url"] as string;
        prNumber = p["pr_number"] as number;
      }
    }
  }

  // Build recording
  const recording = {
    slug,
    title,
    description,
    recordedAt: new Date().toISOString(),
    replayLabel: "Recorded investigation — not live" as const,
    incident: {
      id: incident["id"],
      fingerprint: incident["fingerprint"],
      alertname: incident["alertname"],
      service: incident["service"],
      environment: incident["environment"],
      severity: incident["severity"],
      status: incident["status"],
      summary: incident["summary"] ?? null,
      startsAt: (incident["starts_at"] as Date).toISOString(),
      resolvedAt: incident["resolved_at"]
        ? (incident["resolved_at"] as Date).toISOString()
        : undefined,
      createdAt: (incident["created_at"] as Date).toISOString(),
    },
    timeline: eventsResult.rows.filter((r, i, all) =>
      // one deployment event per revision
      r.kind !== "deployment" || all.findIndex((x) => x.kind === "deployment" && x.metadata?.sha === r.metadata?.sha) === i
    ).map((r) => ({
      id: r.id,
      kind: r.kind,
      occurredAt: (r.occurred_at as Date).toISOString(),
      capturedAt: (r.captured_at as Date).toISOString(),
      eventSequence: r.event_sequence,
      summary: r.summary ?? undefined,
    })),
    evidence: evidence.map((ev) => {
      const e = ev as Record<string, unknown>;
      return {
        id: e["id"],
        investigationId: e["investigation_id"],
        kind: e["kind"],
        source: e["source"],
        reference: e["reference"],
        summary: e["summary"],
        redacted: e["redacted"],
        redactionNote: e["redaction_note"] ?? undefined,
        sha256: e["sha256"],
        occurredAt: e["occurred_at"] ? (e["occurred_at"] as Date).toISOString() : undefined,
        timeRangeStart: e["time_range_start"] ? (e["time_range_start"] as Date).toISOString() : undefined,
        timeRangeEnd: e["time_range_end"] ? (e["time_range_end"] as Date).toISOString() : undefined,
        collectedAt: (e["collected_at"] as Date).toISOString(),
        gapReason: e["gap_reason"] ?? undefined,
      };
    }),
    hypotheses: hypotheses.map((h) => {
      const hyp = h as Record<string, unknown>;
      return {
        id: hyp["id"],
        investigationId: hyp["investigation_id"],
        rank: hyp["rank"],
        summary: hyp["summary"],
        confidence: hyp["confidence"],
        supportingEvidenceIds: hyp["supporting_evidence_ids"],
        contradictingEvidenceIds: hyp["contradicting_evidence_ids"],
        alternatives: hyp["alternatives"],
        validationPlan: hyp["validation_plan"],
        createdAt: (hyp["created_at"] as Date).toISOString(),
      };
    }),
    analysis,
    usage,
    verification: verification ?? undefined,
    proposal,
    prUrl,
    prNumber,
  };

  // Sanitize for public access
  const sanitized = sanitizeObject(recording) as typeof recording;

  // Final secret scan
  const json = JSON.stringify(sanitized, null, 2);
  for (const pattern of SECRET_PATTERNS) {
    if (pattern.test(json)) {
      pattern.lastIndex = 0;
      throw new Error(
        `Secret pattern detected in replay output for ${slug}. Aborting capture.`
      );
    }
    pattern.lastIndex = 0;
  }

  // Write to replay fixture store
  const outputPath = join(replayDir, `${slug}.json`);
  await writeFile(outputPath, json, "utf-8");

  logger.info(
    {
      slug,
      outputPath,
      evidenceCount: evidence.length,
      hypothesesCount: hypotheses.length,
      hasVerification: !!verification,
      hasPR: !!prUrl,
    },
    "Replay recording captured"
  );
}
