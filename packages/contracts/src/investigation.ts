import { z } from "zod";
import { UtcTimestamp } from "./common.js";

export const InvestigationState = z.enum([
  "queued",
  "collecting",
  "analyzing",
  "hypothesis_ready",
  "insufficient_evidence",
  "failed",
]);
export type InvestigationState = z.infer<typeof InvestigationState>;

export const INVESTIGATION_TERMINAL_STATES = new Set<InvestigationState>([
  "hypothesis_ready",
  "insufficient_evidence",
  "failed",
]);

const optionalSha256 = z
  .string()
  .length(64)
  .regex(/^[0-9a-f]+$/)
  .optional();

export const Investigation = z.object({
  id: z.string().uuid(),
  incidentId: z.string().uuid(),
  state: InvestigationState,
  attempt: z.number().int().nonnegative(),
  /** Model provider + version used */
  model: z.string().optional(),
  /** SHA-256 of the input evidence bundle (for audit / reproducibility) */
  inputHash: optionalSha256,
  /** Total prompt tokens consumed */
  promptTokens: z.number().int().nonnegative().optional(),
  /** Total completion tokens consumed */
  completionTokens: z.number().int().nonnegative().optional(),
  /** Number of model calls made */
  modelCallCount: z.number().int().nonnegative().optional(),
  failureReason: z.string().optional(),
  startedAt: UtcTimestamp,
  completedAt: UtcTimestamp.optional(),
  createdAt: UtcTimestamp,
  updatedAt: UtcTimestamp,
});
export type Investigation = z.infer<typeof Investigation>;
