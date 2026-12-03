import { getIncident, getInvestigation } from "@/lib/api";
import Link from "next/link";
import { StatusBadge, statusForIncident, statusForInvestigation } from "@/components/ui/StatusBadge";
import { notFound } from "next/navigation";
import { IncidentActions } from "./IncidentActions";
import { IncidentProgress } from "@/components/incident/Progress";
import { AnalysisPanel } from "@/components/incident/Analysis";
import { EvidenceAnchorOpener } from "@/components/incident/EvidenceAnchorOpener";
import { HypothesisCard, EvidenceGroups, formatTs } from "@/components/incident/Cards";

export default async function IncidentPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  let incidentData;

  try {
    incidentData = await getIncident(id);
  } catch {
    notFound();
  }

  const { incident, investigations, recentEvents } = incidentData;
  // Show the newest completed attempt; fall back to the newest attempt of any state
  const latestInvestigation =
    [...investigations].reverse().find((i) => ["hypothesis_ready", "insufficient_evidence"].includes(i.state)) ??
    investigations[investigations.length - 1];
  const withheld = [...recentEvents].reverse().find((e) => e.kind === "remediation_withheld");

  let investigationDetail = null;
  if (latestInvestigation && ["hypothesis_ready", "insufficient_evidence"].includes(latestInvestigation.state)) {
    try {
      investigationDetail = await getInvestigation(latestInvestigation.id);
    } catch {
      // Investigation detail unavailable — not fatal
    }
  }

  const byId = new Map((investigationDetail?.evidence ?? []).map((e) => [e.id, e]));
  const latestProposal = investigationDetail?.proposals[0] ?? null;
  const prOpened = latestProposal?.state === "pr_opened" || recentEvents.some((e) => e.kind === "pr_created");

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-6">
      {/* Breadcrumb */}
      <nav className="text-xs mb-4" aria-label="Breadcrumb">
        <Link
          href="/incidents"
          className="underline"
          style={{ color: "var(--color-text-muted)" }}
        >
          Mission Control
        </Link>
        <span className="mx-2" style={{ color: "var(--color-text-muted)" }} aria-hidden="true">
          /
        </span>
        <span style={{ color: "var(--color-text-secondary)" }}>
          {incident.alertname}
        </span>
      </nav>

      {/* Incident header */}
      <div
        className="rounded-xl border p-5 mb-6"
        style={{
          background: "var(--color-surface-1)",
          borderColor: "var(--color-border)",
        }}
      >
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="flex items-center gap-3 mb-2">
              <StatusBadge
                color={statusForIncident(incident.status, incident.severity)}
                label={incident.status}
                pulse={incident.status === "firing"}
              />
              <span className="text-xs font-medium px-2 py-0.5 rounded"
                style={{ background: "var(--color-surface-3)", color: "var(--color-text-muted)" }}>
                {incident.severity}
              </span>
            </div>
            <h1
              className="text-xl font-semibold mb-1"
              style={{ color: "var(--color-text-primary)" }}
            >
              {incident.alertname}
            </h1>
            {incident.summary && (
              <p style={{ color: "var(--color-text-secondary)" }}>{incident.summary}</p>
            )}
          </div>
          <div className="text-right text-sm space-y-1" style={{ color: "var(--color-text-muted)" }}>
            <div>
              <span className="font-mono text-xs">{incident.service}</span>
              <span className="mx-1">·</span>
              <span>{incident.environment}</span>
            </div>
            <div>Started {formatTs(incident.startsAt)}</div>
            {incident.resolvedAt && (
              <div style={{ color: "var(--color-healthy)" }}>
                Resolved {formatTs(incident.resolvedAt)}
              </div>
            )}
          </div>
        </div>
      </div>

      <IncidentProgress
        incidentStatus={incident.status}
        investigationState={latestInvestigation?.state ?? null}
        proposalState={latestProposal?.state ?? null}
        remediationWithheld={!!withheld}
        prOpened={prOpened}
      />
      <EvidenceAnchorOpener />

      <div className="grid lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 space-y-6 min-w-0">
          {/* Diagnosis first: this is what a person came for */}
          <section aria-labelledby="diagnosis-heading">
            <h2 id="diagnosis-heading" className="text-xs font-medium mb-3" style={{ color: "var(--color-text-muted)" }}>
              DIAGNOSIS
            </h2>
            {investigationDetail && investigationDetail.hypotheses.length > 0 ? (
              <div className="space-y-3">
                {investigationDetail.hypotheses.map((h, i) => (
                  <HypothesisCard key={h.id} h={h} rank={i} byId={byId} />
                ))}
              </div>
            ) : latestInvestigation?.state === "insufficient_evidence" ? (
              <div className="rounded-xl p-5 border" style={{ background: "var(--color-warning-bg)", borderColor: "var(--color-warning-border)" }}>
                <p className="font-medium mb-1" style={{ color: "var(--color-warning)" }}>Insufficient evidence: no guess, no patch</p>
                <p className="text-sm" style={{ color: "var(--color-text-secondary)" }}>
                  The evidence could not distinguish between causes, so Reanimate reports what is missing instead of inventing an answer.
                </p>
              </div>
            ) : (
              <div className="rounded-xl p-5 stitched" style={{ background: "var(--color-surface-1)" }}>
                <p className="text-sm" style={{ color: "var(--color-text-secondary)" }}>
                  No diagnosis yet. The investigation starts automatically when the alert fires; progress shows above.
                </p>
              </div>
            )}
          </section>

          {investigationDetail?.analysis && <AnalysisPanel analysis={investigationDetail.analysis} byId={byId} />}

          {investigationDetail && investigationDetail.evidence.length > 0 && (
            <section aria-labelledby="evidence-heading">
              <h2 id="evidence-heading" className="text-xs font-medium mb-1" style={{ color: "var(--color-text-muted)" }}>
                EVIDENCE ({investigationDetail.evidence.length} items)
              </h2>
              <p className="text-xs mb-3" style={{ color: "var(--color-text-muted)" }}>
                Collected by code, not by the AI: bounded queries around the alert time, redacted, hashed and stored. Click a citation to jump here.
              </p>
              <EvidenceGroups evidence={investigationDetail.evidence} />
            </section>
          )}
        </div>

        <div className="space-y-6 min-w-0">
          <section aria-labelledby="investigation-heading">
            <h2 id="investigation-heading" className="text-xs font-medium mb-3" style={{ color: "var(--color-text-muted)" }}>
              INVESTIGATION
            </h2>
            {!latestInvestigation ? (
              <div className="rounded-xl border p-4" style={{ background: "var(--color-surface-1)", borderColor: "var(--color-border)" }}>
                <p className="text-sm" style={{ color: "var(--color-text-secondary)" }}>Not started yet.</p>
              </div>
            ) : (
              <div className="rounded-xl border p-4 space-y-1" style={{ background: "var(--color-surface-1)", borderColor: "var(--color-border)" }}>
                <div className="flex items-center justify-between mb-2">
                  <StatusBadge color={statusForInvestigation(latestInvestigation.state)} label={latestInvestigation.state.replace(/_/g, " ")} />
                  <span className="text-xs" style={{ color: "var(--color-text-muted)" }}>
                    attempt {latestInvestigation.attempt + 1} of {investigations.length}
                  </span>
                </div>
                {latestInvestigation.model && (
                  <p className="text-xs" style={{ color: "var(--color-text-muted)" }}>
                    Model <span className="font-mono">{latestInvestigation.model}</span>
                  </p>
                )}
                {investigationDetail && investigationDetail.investigation.promptTokens !== null && (
                  <p className="text-xs" style={{ color: "var(--color-text-muted)" }}>
                    {investigationDetail.investigation.modelCallCount} model call{investigationDetail.investigation.modelCallCount === 1 ? "" : "s"} ·{" "}
                    {((investigationDetail.investigation.promptTokens ?? 0) + (investigationDetail.investigation.completionTokens ?? 0)).toLocaleString("en-US")} tokens
                    {" "}({(investigationDetail.investigation.promptTokens ?? 0).toLocaleString("en-US")} in / {(investigationDetail.investigation.completionTokens ?? 0).toLocaleString("en-US")} out)
                  </p>
                )}
                {latestInvestigation.failureReason && (
                  <p className="text-xs" style={{ color: "var(--color-firing)" }}>
                    {latestInvestigation.failureReason.length > 240 ? `${latestInvestigation.failureReason.slice(0, 240)}…` : latestInvestigation.failureReason}
                  </p>
                )}
                {latestInvestigation.startedAt && latestInvestigation.completedAt && (
                  <p className="text-xs" style={{ color: "var(--color-text-muted)" }}>
                    Took {Math.max(1, Math.round((Date.parse(latestInvestigation.completedAt) - Date.parse(latestInvestigation.startedAt)) / 1000))} s · finished {formatTs(latestInvestigation.completedAt)}
                  </p>
                )}
              </div>
            )}

            <IncidentActions
              incidentId={incident.id}
              investigationId={latestInvestigation?.id ?? null}
              investigationState={latestInvestigation?.state ?? null}
              proposals={investigationDetail?.proposals ?? []}
              withheldReason={withheld?.summary ?? null}
            />
          </section>

          <section aria-labelledby="timeline-heading">
            <h2 id="timeline-heading" className="text-xs font-medium mb-3" style={{ color: "var(--color-text-muted)" }}>
              ACTIVITY LOG
            </h2>
            <div className="rounded-xl border" style={{ background: "var(--color-surface-1)", borderColor: "var(--color-border)" }}>
              {recentEvents.length === 0 ? (
                <p className="p-4 text-sm" style={{ color: "var(--color-text-muted)" }}>No events yet</p>
              ) : (
                <ol>
                  {recentEvents.map((ev, i) => (
                    <li key={ev.id} className={`px-4 py-2.5 ${i > 0 ? "border-t border-dashed" : ""}`} style={{ borderColor: "var(--color-stitch)" }}>
                      <div className="flex items-center gap-2">
                        <time className="text-xs font-mono" dateTime={ev.occurredAt} style={{ color: "var(--color-text-muted)" }}>
                          {new Date(ev.occurredAt).toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false, timeZone: "UTC" })}
                        </time>
                        <span className="text-xs font-medium" style={{ color: "var(--color-text-secondary)" }}>{ev.kind.replace(/_/g, " ")}</span>
                      </div>
                      {ev.summary && <p className="text-xs mt-0.5" style={{ color: "var(--color-text-primary)" }}>{ev.summary}</p>}
                    </li>
                  ))}
                </ol>
              )}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
