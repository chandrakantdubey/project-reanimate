import { z } from "zod";
import { UtcTimestamp, ConfidenceLabel } from "./common.js";

export const Hypothesis = z.object({
  id: z.string().uuid(),
  investigationId: z.string().uuid(),
  rank: z.number().int().nonnegative(),
  summary: z.string().max(1000),
  confidence: ConfidenceLabel,
  /** Evidence IDs from the same investigation that support this hypothesis */
  supportingEvidenceIds: z.array(z.string().uuid()),
  /** Evidence IDs that contradict or weaken this hypothesis */
  contradictingEvidenceIds: z.array(z.string().uuid()),
  /** Alternative explanations considered */
  alternatives: z.array(z.string().max(500)),
  /** Suggested next actions or validation steps */
  validationPlan: z.array(z.string().max(500)),
  createdAt: UtcTimestamp,
});
export type Hypothesis = z.infer<typeof Hypothesis>;

/** Full investigation result — either hypotheses or explicit abstention */
export const HypothesesOutcome = z.object({
  outcome: z.literal("hypotheses"),
  investigationId: z.string().uuid(),
  hypotheses: z.array(Hypothesis).min(1).max(10),
  limitations: z.array(z.string().max(500)).optional(),
});
export type HypothesesOutcome = z.infer<typeof HypothesesOutcome>;

export const InsufficientEvidenceOutcome = z.object({
  outcome: z.literal("insufficient_evidence"),
  investigationId: z.string().uuid(),
  missingSources: z.array(z.string()),
  nextActions: z.array(z.string().max(500)),
  limitations: z.array(z.string().max(500)).optional(),
});
export type InsufficientEvidenceOutcome = z.infer<
  typeof InsufficientEvidenceOutcome
>;

/** Discriminated union of all investigation outcomes */
export const InvestigationOutcome = z.discriminatedUnion("outcome", [
  HypothesesOutcome,
  InsufficientEvidenceOutcome,
]);
export type InvestigationOutcome = z.infer<typeof InvestigationOutcome>;

/** Raw model response schema (what the LLM must return) */
export const ModelHypothesisResponse = z.object({
  outcome: z.enum(["hypotheses", "insufficient_evidence"]),
  hypotheses: z
    .array(
      z.object({
        summary: z.string().max(1000),
        confidence: ConfidenceLabel,
        supportingEvidenceIds: z.array(z.string()),
        contradictingEvidenceIds: z.array(z.string()),
        alternatives: z.array(z.string().max(500)),
        validationPlan: z.array(z.string().max(500)),
      })
    )
    .optional(),
  missingSources: z.array(z.string()).optional(),
  nextActions: z.array(z.string().max(500)).optional(),
  limitations: z.array(z.string().max(500)).optional(),
});
export type ModelHypothesisResponse = z.infer<typeof ModelHypothesisResponse>;
