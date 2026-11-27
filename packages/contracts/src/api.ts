import { z } from "zod";
import { IncidentSummary, Incident } from "./incident.js";
import { Investigation } from "./investigation.js";
import { Evidence } from "./evidence.js";
import { Hypothesis } from "./hypothesis.js";
import { PatchProposal, VerificationRun, Approval } from "./proposal.js";
import { LabRun, LabRunSettings, EnvironmentReadiness, LabScenario } from "./labrun.js";

/** Cursor-paginated list response */
export const PaginatedList = <T extends z.ZodTypeAny>(itemSchema: T) =>
  z.object({
    items: z.array(itemSchema),
    nextCursor: z.string().optional(),
    total: z.number().int().nonnegative().optional(),
  });

/** GET /v1/incidents */
export const IncidentListResponse = PaginatedList(IncidentSummary);
export type IncidentListResponse = z.infer<typeof IncidentListResponse>;

/** GET /v1/incidents/:id */
export const IncidentDetailResponse = z.object({
  incident: Incident,
  investigations: z.array(Investigation),
  recentEvents: z.array(
    z.object({
      id: z.string().uuid(),
      kind: z.string(),
      occurredAt: z.string(),
      summary: z.string().optional(),
    })
  ),
});
export type IncidentDetailResponse = z.infer<typeof IncidentDetailResponse>;

/** POST /v1/incidents/:id/acknowledge */
export const AcknowledgeRequest = z.object({});
export const AcknowledgeResponse = z.object({ status: z.string() });

/** POST /v1/incidents/:id/investigations */
export const StartInvestigationRequest = z.object({
  idempotencyKey: z.string().uuid(),
});
export const StartInvestigationResponse = z.object({
  investigationId: z.string().uuid(),
  queued: z.boolean(),
});

/** GET /v1/investigations/:id */
export const InvestigationDetailResponse = z.object({
  investigation: Investigation,
  evidence: z.array(Evidence),
  hypotheses: z.array(Hypothesis),
});
export type InvestigationDetailResponse = z.infer<typeof InvestigationDetailResponse>;

/** POST /v1/investigations/:id/proposals */
export const CreateProposalRequest = z.object({
  idempotencyKey: z.string().uuid(),
});
export const CreateProposalResponse = z.object({
  proposalId: z.string().uuid(),
});

/** GET /v1/proposals/:id */
export const ProposalDetailResponse = z.object({
  proposal: PatchProposal,
  verification: VerificationRun.optional(),
  approval: Approval.optional(),
});
export type ProposalDetailResponse = z.infer<typeof ProposalDetailResponse>;

/** POST /v1/proposals/:id/approve */
export const ApproveProposalRequest = z.object({
  proposalVersion: z.number().int(),
  diffHash: z.string().length(64),
  baseSha: z.string(),
  policyVersion: z.string(),
});
export const ApproveProposalResponse = z.object({ approvalId: z.string().uuid() });

/** POST /v1/proposals/:id/reject */
export const RejectProposalRequest = z.object({
  proposalVersion: z.number().int(),
  reason: z.string().min(1).max(500),
});
export const RejectProposalResponse = z.object({ approvalId: z.string().uuid() });

/** POST /v1/proposals/:id/pull-request */
export const CreatePullRequestRequest = z.object({
  idempotencyKey: z.string().uuid(),
});
export const CreatePullRequestResponse = z.object({
  prNumber: z.number().int(),
  prUrl: z.string().url(),
  created: z.boolean(),
});

/** GET /v1/lab/status */
export const LabStatusResponse = z.object({
  readiness: EnvironmentReadiness,
  activeRun: LabRun.optional(),
});
export type LabStatusResponse = z.infer<typeof LabStatusResponse>;

/** POST /v1/lab/runs */
export const StartLabRunRequest = z.object({
  scenario: LabScenario,
  settings: LabRunSettings.optional(),
  idempotencyKey: z.string().uuid(),
});
export const StartLabRunResponse = z.object({
  runId: z.string().uuid(),
  status: z.string(),
});

/** POST /v1/lab/runs/:id/reset */
export const ResetLabRunRequest = z.object({});
export const ResetLabRunResponse = z.object({ status: z.string() });

/** SSE event types */
export const SseEventType = z.enum([
  "incident.updated",
  "investigation.state_changed",
  "evidence.collected",
  "hypothesis.ready",
  "proposal.state_changed",
  "lab_run.state_changed",
  "heartbeat",
]);
export type SseEventType = z.infer<typeof SseEventType>;

export const SseEvent = z.object({
  id: z.string(),
  type: SseEventType,
  data: z.record(z.string(), z.unknown()),
  sequence: z.number().int(),
});
export type SseEvent = z.infer<typeof SseEvent>;
