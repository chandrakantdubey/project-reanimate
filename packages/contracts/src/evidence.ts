import { z } from "zod";
import { UtcTimestamp, Sha256 } from "./common.js";

export const EvidenceKind = z.enum([
  "metric",
  "trace",
  "log",
  "deployment",
  "source_diff",
  "gap",
]);
export type EvidenceKind = z.infer<typeof EvidenceKind>;

export const EvidenceSource = z.enum([
  "prometheus",
  "tempo",
  "loki",
  "github",
  "deployment_record",
  "none",
]);
export type EvidenceSource = z.infer<typeof EvidenceSource>;

export const Evidence = z.object({
  id: z.string().uuid(),
  investigationId: z.string().uuid(),
  kind: EvidenceKind,
  source: EvidenceSource,
  /** Human-readable reference (traceId, metric name, file path, etc.) */
  reference: z.record(z.string(), z.string()),
  collectedAt: UtcTimestamp,
  /** Source occurrence time (may differ from collection time) */
  occurredAt: UtcTimestamp.optional(),
  /** Time range queried, if applicable */
  timeRangeStart: UtcTimestamp.optional(),
  timeRangeEnd: UtcTimestamp.optional(),
  /** Short human-readable summary of this piece of evidence */
  summary: z.string().max(500),
  /** Whether sensitive content was redacted */
  redacted: z.boolean(),
  redactionNote: z.string().optional(),
  /** SHA-256 of the full evidence content */
  sha256: Sha256,
  /** For gap evidence: reason the source was unavailable */
  gapReason: z.string().optional(),
});
export type Evidence = z.infer<typeof Evidence>;

/** Bounded metric series snapshot */
export const MetricEvidence = Evidence.extend({
  kind: z.literal("metric"),
  source: z.literal("prometheus"),
  content: z.object({
    metricName: z.string(),
    labels: z.record(z.string(), z.string()),
    values: z.array(z.tuple([z.number(), z.string()])).max(1000),
    unit: z.string().optional(),
  }),
});
export type MetricEvidence = z.infer<typeof MetricEvidence>;

/** Bounded trace span snapshot */
export const TraceEvidence = Evidence.extend({
  kind: z.literal("trace"),
  source: z.literal("tempo"),
  content: z.object({
    traceId: z.string(),
    spans: z.array(
      z.object({
        spanId: z.string(),
        parentSpanId: z.string().optional(),
        operationName: z.string(),
        serviceName: z.string(),
        startTime: UtcTimestamp,
        durationMs: z.number(),
        status: z.enum(["ok", "error", "unset"]),
        attributes: z.record(z.string(), z.string()).optional(),
      })
    ).max(200),
  }),
});
export type TraceEvidence = z.infer<typeof TraceEvidence>;

/** Bounded log excerpt */
export const LogEvidence = Evidence.extend({
  kind: z.literal("log"),
  source: z.literal("loki"),
  content: z.object({
    lines: z.array(
      z.object({
        timestamp: UtcTimestamp,
        level: z.string().optional(),
        message: z.string().max(2000),
        labels: z.record(z.string(), z.string()).optional(),
      })
    ).max(400),
  }),
});
export type LogEvidence = z.infer<typeof LogEvidence>;

/** Deployment observation */
export const DeploymentEvidence = Evidence.extend({
  kind: z.literal("deployment"),
  source: z.literal("deployment_record"),
  content: z.object({
    service: z.string(),
    environment: z.string(),
    sha: z.string(),
    previousSha: z.string().optional(),
    deployedAt: UtcTimestamp,
    releaseId: z.string().optional(),
    diffUrl: z.string().url().optional(),
  }),
});
export type DeploymentEvidence = z.infer<typeof DeploymentEvidence>;

/** Source diff excerpt */
export const SourceDiffEvidence = Evidence.extend({
  kind: z.literal("source_diff"),
  source: z.literal("github"),
  content: z.object({
    repo: z.string(),
    baseSha: z.string(),
    headSha: z.string(),
    changedFiles: z.array(z.string()).max(50),
    diffExcerpt: z.string().max(10000),
    proximityScore: z.number().min(0).max(1),
  }),
});
export type SourceDiffEvidence = z.infer<typeof SourceDiffEvidence>;
