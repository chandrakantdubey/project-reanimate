import { z } from "zod";
import { UtcTimestamp } from "./common.js";

export const LabRunStatus = z.enum([
  "idle",
  "preparing",
  "healthy",
  "injecting",
  "observing",
  "completed",
  "resetting",
  "failed",
]);
export type LabRunStatus = z.infer<typeof LabRunStatus>;

export const LAB_ACTIVE_STATUSES = new Set<LabRunStatus>([
  "preparing",
  "healthy",
  "injecting",
  "observing",
  "resetting",
]);

/** Allowlisted scenario selectors — the investigation engine never sees these values */
export const LabScenario = z.enum(["scenario_a", "scenario_b"]);
export type LabScenario = z.infer<typeof LabScenario>;

export const LabRunSettings = z.object({
  /** RPS for synthetic traffic (1–20) */
  trafficRps: z.number().int().min(1).max(20).default(10),
  /** Maximum run duration in seconds */
  ttlSeconds: z.number().int().min(60).max(600).default(300),
});
export type LabRunSettings = z.infer<typeof LabRunSettings>;

/** Public-facing lab run record — ground truth (scenario) is EXCLUDED */
export const LabRun = z.object({
  id: z.string().uuid(),
  environment: z.string(),
  status: LabRunStatus,
  settings: LabRunSettings,
  startedAt: UtcTimestamp,
  expiresAt: UtcTimestamp,
  completedAt: UtcTimestamp.optional(),
  cleanedUpAt: UtcTimestamp.optional(),
  linkedIncidentId: z.string().uuid().optional(),
  failureReason: z.string().optional(),
  createdAt: UtcTimestamp,
  updatedAt: UtcTimestamp,
});
export type LabRun = z.infer<typeof LabRun>;

/** Private ground truth record — only accessible to lab controller / evaluator roles */
export const LabRunGroundTruth = z.object({
  runId: z.string().uuid(),
  scenario: LabScenario,
  expectedDiagnosis: z.string(),
  expectedAction: z.string(),
  createdAt: UtcTimestamp,
});
export type LabRunGroundTruth = z.infer<typeof LabRunGroundTruth>;

/** Environment readiness check */
export const EnvironmentReadiness = z.object({
  environment: z.string(),
  ready: z.boolean(),
  checks: z.array(
    z.object({
      name: z.string(),
      passed: z.boolean(),
      message: z.string().optional(),
    })
  ),
  activeRunId: z.string().uuid().optional(),
  checkedAt: UtcTimestamp,
});
export type EnvironmentReadiness = z.infer<typeof EnvironmentReadiness>;
