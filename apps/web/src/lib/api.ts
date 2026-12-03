/**
 * API client for Reanimate control plane.
 * Used by both server components and client components.
 */

const isBrowser = typeof window !== "undefined";

/**
 * Browser: same-origin proxy (/api/reanimate/*), which forwards the session cookie.
 * Server components: call the API directly with the signed-in user's cookie.
 * The web app holds no API credential of its own; the API decides what each user may do.
 */
function resolveUrl(path: string): string {
  if (isBrowser) return `/api/reanimate${path.replace(/^\/v1/, "")}`;
  return `${process.env["API_URL"] ?? "http://localhost:3001"}${path}`;
}
async function authHeaders(): Promise<Record<string, string>> {
  if (isBrowser) return {};
  const { cookies } = await import("next/headers");
  const session = (await cookies()).get("reanimate_session")?.value;
  return session ? { Cookie: `reanimate_session=${encodeURIComponent(session)}` } : {};
}
async function apiFetch<T>(
  path: string,
  options?: RequestInit
): Promise<T> {
  const url = resolveUrl(path);
  const res = await fetch(url, {
    ...options,
    cache: "no-store",
    headers: {
      "Content-Type": "application/json",
      ...(await authHeaders()),
      ...options?.headers,
    },
  });
  if (!res.ok) {
    const body = await res.text();
    throw new ApiError(res.status, body, path);
  }
  return res.json() as Promise<T>;
}
/** RFC 7807 bodies carry a human-readable `detail`; fall back to the raw body */
function problemDetail(body: string): string {
  try {
    const parsed = JSON.parse(body) as { detail?: unknown };
    if (typeof parsed.detail === "string") return parsed.detail;
  } catch {
    /* not JSON */
  }
  return body;
}
export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly body: string,
    public readonly path: string
  ) {
    super(`API ${status} on ${path}: ${problemDetail(body)}`);
    this.name = "ApiError";
  }
}

// ─── Incidents ────────────────────────────────────────────────────────────────

export interface IncidentSummary {
  id: string;
  fingerprint: string;
  alertname: string;
  service: string;
  environment: string;
  severity: "critical" | "warning" | "info";
  status: "firing" | "acknowledged" | "resolved";
  summary: string | null;
  startsAt: string;
  resolvedAt?: string;
  createdAt: string;
}

export interface IncidentListResponse {
  items: IncidentSummary[];
  nextCursor?: string;
}

export async function listIncidents(params?: {
  status?: string;
  service?: string;
  cursor?: string;
  limit?: number;
}): Promise<IncidentListResponse> {
  const qs = new URLSearchParams();
  if (params?.status) qs.set("status", params.status);
  if (params?.service) qs.set("service", params.service);
  if (params?.cursor) qs.set("cursor", params.cursor);
  if (params?.limit) qs.set("limit", String(params.limit));
  return apiFetch(`/v1/incidents?${qs}`);
}

export interface IncidentDetail {
  incident: IncidentSummary & {
    projectId: string;
    acknowledgedAt?: string;
    updatedAt: string;
    version: number;
  };
  investigations: InvestigationSummary[];
  recentEvents: TimelineEvent[];
}

export async function getIncident(id: string): Promise<IncidentDetail> {
  return apiFetch(`/v1/incidents/${id}`);
}

export async function acknowledgeIncident(id: string): Promise<void> {
  await apiFetch(`/v1/incidents/${id}/acknowledge`, { method: "POST", body: "{}" });
}

// ─── Investigations ───────────────────────────────────────────────────────────

export interface InvestigationSummary {
  id: string;
  incidentId: string;
  state: string;
  attempt: number;
  model: string | null;
  failureReason: string | null;
  startedAt: string | null;
  completedAt: string | null;
  createdAt: string;
}

export interface EvidenceItem {
  id: string;
  investigationId: string;
  kind: string;
  source: string;
  reference: Record<string, string>;
  summary: string;
  redacted: boolean;
  redactionNote: string | null;
  sha256: string;
  occurredAt: string | null;
  timeRangeStart: string | null;
  timeRangeEnd: string | null;
  collectedAt: string;
  gapReason: string | null;
}

export interface HypothesisItem {
  id: string;
  investigationId: string;
  rank: number;
  summary: string;
  confidence: "low" | "medium" | "high";
  supportingEvidenceIds: string[];
  contradictingEvidenceIds: string[];
  alternatives: string[];
  validationPlan: string[];
  createdAt: string;
}

export interface InvestigationAnalysis {
  timeline: Array<{ at?: string; event: string; evidenceIds: string[] }>;
  ruledOut: Array<{ cause: string; reason: string; evidenceIds: string[] }>;
}
export interface InvestigationDetail {
  /** Model reasoning; null for investigations recorded before it existed */
  analysis: InvestigationAnalysis | null;
  investigation: InvestigationSummary & {
    inputHash: string | null;
    promptTokens: number | null;
    completionTokens: number | null;
    modelCallCount: number;
  };
  evidence: EvidenceItem[];
  hypotheses: HypothesisItem[];
  proposals: Array<{ id: string; state: string; diffHash: string; staleReason: string | null; createdAt: string }>;
}

export async function requestRemediation(investigationId: string): Promise<{ queued: boolean }> {
  return apiFetch(`/v1/investigations/${investigationId}/proposals`, { method: "POST", body: "{}" });
}

export async function getInvestigation(id: string): Promise<InvestigationDetail> {
  return apiFetch(`/v1/investigations/${id}`);
}

export async function startInvestigation(
  incidentId: string,
  idempotencyKey: string
): Promise<{ investigationId: string; queued: boolean }> {
  return apiFetch(`/v1/incidents/${incidentId}/investigations`, {
    method: "POST",
    body: JSON.stringify({ idempotencyKey }),
  });
}

// ─── Proposals ────────────────────────────────────────────────────────────────

export interface ProposalDetail {
  pullRequest?: { number: number; url: string; headRef: string; createdAt: string };
  proposal: {
    id: string;
    incidentId: string;
    investigationId: string;
    repo: string;
    baseBranch: string;
    baseSha: string;
    action: Record<string, unknown>;
    diffContent: string;
    diffHash: string;
    policyVersion: string;
    state: string;
    version: number;
    staleReason: string | null;
    createdAt: string;
    updatedAt: string;
  };
  verification?: {
    id: string;
    status: string;
    originalResult: { passed: boolean; output: string; exitCode: number } | null;
    patchedResult: { passed: boolean; output: string; exitCode: number } | null;
    policyChecks: Array<{ rule: string; passed: boolean; detail?: string }>;
    startedAt: string;
    completedAt: string | null;
  };
  approval?: {
    id: string;
    actorId: string;
    decision: "approved" | "rejected";
    at: string;
  };
}

export async function getProposal(id: string): Promise<ProposalDetail> {
  return apiFetch(`/v1/proposals/${id}`);
}

export async function approveProposal(
  id: string,
  body: {
    proposalVersion: number;
    diffHash: string;
    baseSha: string;
    policyVersion: string;
  }
): Promise<{ approvalId: string }> {
  return apiFetch(`/v1/proposals/${id}/approve`, {
    method: "POST",
    body: JSON.stringify(body),
  });
}

export async function rejectProposal(
  id: string,
  body: { proposalVersion: number; reason: string }
): Promise<{ approvalId: string }> {
  return apiFetch(`/v1/proposals/${id}/reject`, {
    method: "POST",
    body: JSON.stringify(body),
  });
}

export async function createPullRequest(
  id: string,
  idempotencyKey: string
): Promise<{ prNumber: number | null; prUrl: string | null; created: boolean }> {
  return apiFetch(`/v1/proposals/${id}/pull-request`, {
    method: "POST",
    body: JSON.stringify({ idempotencyKey }),
  });
}

// ─── Lab ─────────────────────────────────────────────────────────────────────

export interface LabRunView {
  id: string;
  environment: string;
  status: string;
  settings: { trafficRps: number; ttlSeconds: number };
  startedAt: string;
  expiresAt: string;
  completedAt?: string;
  linkedIncidentId?: string;
  failureReason?: string;
  traffic: { sent: number; ok: number; failed: number };
  baselineCheckedAt?: string;
}

export interface LabStatus {
  readiness: {
    environment: string;
    ready: boolean;
    checks: Array<{ name: string; passed: boolean; message?: string }>;
    activeRunId?: string;
    checkedAt: string;
  };
  activeRun?: LabRunView;
  lastRun?: LabRunView;
}

export async function getLabStatus(): Promise<LabStatus> {
  return apiFetch("/v1/lab/status");
}

export async function startLabRun(params: {
  scenario: "scenario_a" | "scenario_b";
  trafficRps?: number;
  idempotencyKey: string;
}): Promise<{ runId: string; status: string }> {
  return apiFetch("/v1/lab/runs", {
    method: "POST",
    body: JSON.stringify({
      scenario: params.scenario,
      settings: params.trafficRps ? { trafficRps: params.trafficRps } : undefined,
      idempotencyKey: params.idempotencyKey,
    }),
  });
}

export async function resetLabRun(runId: string): Promise<{ status: string }> {
  return apiFetch(`/v1/lab/runs/${runId}/reset`, {
    method: "POST",
    body: "{}",
  });
}

// ─── Replay ───────────────────────────────────────────────────────────────────

export interface ReplayRecording {
  slug: string;
  title: string;
  description: string;
  recordedAt: string;
  replayLabel: string;
  incident: IncidentSummary;
  timeline: TimelineEvent[];
  evidence: EvidenceItem[];
  hypotheses: HypothesisItem[];
  /** Present in recordings captured after the analysis feature shipped */
  analysis?: InvestigationAnalysis;
  usage?: { model: string | null; modelCalls: number; promptTokens: number; completionTokens: number };
  verification?: {
    status: string;
    policyChecks?: Array<{ rule: string; passed: boolean }>;
  };
  proposal?: {
    repo: string;
    baseSha: string;
    diffHash: string;
    policyVersion: string;
    state: string;
    diff: string;
    approvedAt?: string;
  };
  prUrl?: string;
  prNumber?: number;
}

export async function getReplay(slug: string): Promise<ReplayRecording> {
  return apiFetch(`/v1/replay/incidents/${slug}`, {
    headers: {}, // No auth required
  });
}

// ─── Types ────────────────────────────────────────────────────────────────────

export interface TimelineEvent {
  id: string;
  kind: string;
  occurredAt: string;
  summary?: string;
}

// ─── Auth ─────────────────────────────────────────────────────────────────────
export type Role = "viewer" | "operator" | "approver";
export interface Me {
  user: { email: string; role: Role } | null;
}
export async function getMe(): Promise<Me> {
  return apiFetch<Me>("/v1/auth/me");
}
export async function logout(): Promise<void> {
  await apiFetch<{ ok: boolean }>("/v1/auth/logout", { method: "POST", body: "{}" });
}
const RANK: Record<Role, number> = { viewer: 0, operator: 1, approver: 2 };
export function roleAtLeast(have: Role | undefined, need: Role): boolean {
  return have !== undefined && RANK[have] >= RANK[need];
}
