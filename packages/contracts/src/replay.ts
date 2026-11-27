import { z } from "zod";
import { UtcTimestamp } from "./common.js";
import { IncidentSummary, IncidentTimelineEvent } from "./incident.js";
import { Evidence } from "./evidence.js";
import { Hypothesis } from "./hypothesis.js";
import { VerificationRun } from "./proposal.js";

/** A sanitized, static replay recording. No live credentials or mutations possible. */
export const ReplayScenarioSlug = z.enum(["scenario-a", "scenario-b"]);
export type ReplayScenarioSlug = z.infer<typeof ReplayScenarioSlug>;

export const ReplayRecording = z.object({
  slug: ReplayScenarioSlug,
  title: z.string(),
  description: z.string(),
  recordedAt: UtcTimestamp,
  incident: IncidentSummary,
  timeline: z.array(IncidentTimelineEvent),
  evidence: z.array(Evidence),
  hypotheses: z.array(Hypothesis),
  verification: VerificationRun.optional(),
  prUrl: z.string().url().optional(),
  prNumber: z.number().int().optional(),
  /** Explicit label that this is a recording, not live */
  replayLabel: z.literal("Recorded investigation — not live"),
});
export type ReplayRecording = z.infer<typeof ReplayRecording>;
