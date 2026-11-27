import { z } from "zod";
import { UtcTimestamp, Sha256 } from "./common.js";

export const ProposalState = z.enum([
  "patch_proposed",
  "verifying",
  "validation_failed",
  "awaiting_approval",
  "rejected",
  "approved",
  "pr_pending",
  "pr_failed",
  "pr_opened",
  "stale",
]);
export type ProposalState = z.infer<typeof ProposalState>;

export const PROPOSAL_TERMINAL_STATES = new Set<ProposalState>([
  "rejected",
  "pr_opened",
  "stale",
]);

export const PolicyCheck = z.object({
  rule: z.string(),
  passed: z.boolean(),
  detail: z.string().optional(),
});
export type PolicyCheck = z.infer<typeof PolicyCheck>;

export const VerificationStatus = z.enum([
  "pending",
  "running",
  "passed",
  "failed",
  "timeout",
  "infrastructure_error",
]);
export type VerificationStatus = z.infer<typeof VerificationStatus>;

export const VerificationRun = z.object({
  id: z.string().uuid(),
  proposalId: z.string().uuid(),
  runnerImageDigest: z.string(),
  diffHash: Sha256,
  baseSha: z.string(),
  policyVersion: z.string(),
  status: VerificationStatus,
  /** Original revision test result — must FAIL targeted assertion */
  originalResult: z
    .object({
      passed: z.boolean(),
      output: z.string().max(5000),
      exitCode: z.number().int(),
      durationMs: z.number(),
    })
    .optional(),
  /** Patched revision test result — must PASS all mandatory tests */
  patchedResult: z
    .object({
      passed: z.boolean(),
      output: z.string().max(5000),
      exitCode: z.number().int(),
      durationMs: z.number(),
    })
    .optional(),
  policyChecks: z.array(PolicyCheck),
  startedAt: UtcTimestamp,
  completedAt: UtcTimestamp.optional(),
});
export type VerificationRun = z.infer<typeof VerificationRun>;

export const PatchProposal = z.object({
  id: z.string().uuid(),
  incidentId: z.string().uuid(),
  investigationId: z.string().uuid(),
  repo: z.string(),
  baseBranch: z.string(),
  baseSha: z.string(),
  /** Allowlisted configuration action */
  action: z.object({
    type: z.literal("update_config"),
    filePath: z.string(),
    configKey: z.string(),
    expectedCurrentValue: z.string(),
    proposedValue: z.string(),
    evidenceIds: z.array(z.string().uuid()),
    rationale: z.string().max(1000),
  }),
  /** Actual unified diff content */
  diffContent: z.string().max(50000),
  /** SHA-256 of the canonical diff — immutable after verification */
  diffHash: Sha256,
  policyVersion: z.string(),
  state: ProposalState,
  version: z.number().int().nonnegative(),
  staleReason: z.string().optional(),
  createdAt: UtcTimestamp,
  updatedAt: UtcTimestamp,
});
export type PatchProposal = z.infer<typeof PatchProposal>;

export const Approval = z.object({
  id: z.string().uuid(),
  proposalId: z.string().uuid(),
  actorId: z.string(),
  decision: z.enum(["approved", "rejected"]),
  rejectionReason: z.string().optional(),
  proposalVersion: z.number().int(),
  diffHash: Sha256,
  baseSha: z.string(),
  policyVersion: z.string(),
  at: UtcTimestamp,
});
export type Approval = z.infer<typeof Approval>;

export const PullRequest = z.object({
  id: z.string().uuid(),
  proposalId: z.string().uuid(),
  repo: z.string(),
  number: z.number().int().nonnegative(),
  url: z.string().url(),
  headRef: z.string(),
  createdAt: UtcTimestamp,
});
export type PullRequest = z.infer<typeof PullRequest>;
