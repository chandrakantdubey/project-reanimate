import { z } from "zod";
import { UtcTimestamp, SeverityLabel } from "./common.js";

export const IncidentStatus = z.enum(["firing", "acknowledged", "resolved"]);
export type IncidentStatus = z.infer<typeof IncidentStatus>;

export const Incident = z.object({
  id: z.string().uuid(),
  projectId: z.string().uuid(),
  fingerprint: z.string(),
  alertname: z.string(),
  service: z.string(),
  environment: z.string(),
  severity: SeverityLabel,
  status: IncidentStatus,
  summary: z.string().optional(),
  startsAt: UtcTimestamp,
  resolvedAt: UtcTimestamp.optional(),
  acknowledgedAt: UtcTimestamp.optional(),
  createdAt: UtcTimestamp,
  updatedAt: UtcTimestamp,
  version: z.number().int().nonnegative(),
});
export type Incident = z.infer<typeof Incident>;

export const IncidentSummary = Incident.pick({
  id: true,
  fingerprint: true,
  alertname: true,
  service: true,
  environment: true,
  severity: true,
  status: true,
  summary: true,
  startsAt: true,
  resolvedAt: true,
  createdAt: true,
});
export type IncidentSummary = z.infer<typeof IncidentSummary>;

/** Valid incident state transitions */
export const INCIDENT_TRANSITIONS: Record<IncidentStatus, IncidentStatus[]> = {
  firing: ["acknowledged", "resolved"],
  acknowledged: ["resolved"],
  resolved: [],
};

export const IncidentTimelineEventKind = z.enum([
  "alert_firing",
  "alert_resolved",
  "alert_acknowledged",
  "deployment",
  "evidence_collected",
  "investigation_started",
  "investigation_complete",
  "hypothesis_ready",
  "insufficient_evidence",
  "investigation_failed",
  "patch_proposed",
  "verification_started",
  "verification_complete",
  "approval",
  "rejection",
  "pr_created",
  "pr_failed",
]);
export type IncidentTimelineEventKind = z.infer<
  typeof IncidentTimelineEventKind
>;

export const IncidentTimelineEvent = z.object({
  id: z.string().uuid(),
  incidentId: z.string().uuid(),
  kind: IncidentTimelineEventKind,
  occurredAt: UtcTimestamp,
  capturedAt: UtcTimestamp,
  eventSequence: z.number().int().nonnegative(),
  resourceId: z.string().optional(),
  resourceKind: z.string().optional(),
  summary: z.string().optional(),
  metadata: z.record(z.string(), z.unknown()).optional(),
});
export type IncidentTimelineEvent = z.infer<typeof IncidentTimelineEvent>;
