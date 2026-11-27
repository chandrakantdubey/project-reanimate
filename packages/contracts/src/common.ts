import { z } from "zod";

/** UTC ISO-8601 timestamp string */
export const UtcTimestamp = z
  .string()
  .datetime({ offset: false })
  .describe("UTC ISO-8601 timestamp");

export type UtcTimestamp = z.infer<typeof UtcTimestamp>;

/** Canonical SHA-256 hex string */
export const Sha256 = z
  .string()
  .length(64)
  .regex(/^[0-9a-f]+$/)
  .describe("SHA-256 hex digest");

export type Sha256 = z.infer<typeof Sha256>;

/** Short hex ID (Git SHA prefix, trace ID, etc.) */
export const HexId = z.string().regex(/^[0-9a-f]+$/);
export type HexId = z.infer<typeof HexId>;

/** RFC-7807 problem detail */
export const ProblemDetail = z.object({
  type: z.string().url().optional(),
  title: z.string(),
  status: z.number().int(),
  detail: z.string().optional(),
  traceId: z.string().optional(),
});
export type ProblemDetail = z.infer<typeof ProblemDetail>;

/** Confidence label used in hypotheses */
export const ConfidenceLabel = z.enum(["low", "medium", "high"]);
export type ConfidenceLabel = z.infer<typeof ConfidenceLabel>;

/** Severity label for incidents */
export const SeverityLabel = z.enum(["critical", "warning", "info"]);
export type SeverityLabel = z.infer<typeof SeverityLabel>;
