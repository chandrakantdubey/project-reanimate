import { getIncident, getInvestigation, type EvidenceItem, type HypothesisItem } from "@/lib/api";
import Link from "next/link";
import { StatusBadge, statusForIncident, statusForInvestigation } from "@/components/ui/StatusBadge";
import { notFound } from "next/navigation";
import { IncidentActions } from "./IncidentActions";

function formatTs(ts: string): string {
  return new Date(ts).toLocaleString("en-US", {
    year: "numeric", month: "short", day: "numeric",
    hour: "2-digit", minute: "2-digit", second: "2-digit",
    timeZone: "UTC", timeZoneName: "short",
  });
}

function EvidenceCard({ ev }: { ev: EvidenceItem }) {
  const isGap = ev.kind === "gap";
  return (
    <div
      id={`ev-${ev.id}`}
      className="rounded-lg p-4 border scroll-mt-4"
      style={{
        background: isGap ? "var(--color-warning-bg)" : "var(--color-surface-2)",
        borderColor: isGap ? "var(--color-warning-border)" : "var(--color-border)",
      }}
    >
      <div className="flex items-start justify-between gap-2 mb-2">
        <div>
          <span
            className="text-xs font-medium px-2 py-0.5 rounded"
            style={{
              background: "var(--color-surface-3)",
              color: "var(--color-text-secondary)",
            }}
          >
            {ev.kind}
          </span>
          <span className="text-xs ml-2" style={{ color: "var(--color-text-muted)" }}>
            {ev.source}
          </span>
        </div>
        {ev.redacted && (
          <span
            className="text-xs"
            style={{ color: "var(--color-warning)" }}
            title="Some content was redacted"
          >
            ⚠ redacted
          </span>
        )}
      </div>
      <p className="text-sm mb-2" style={{ color: "var(--color-text-primary)" }}>
        {ev.summary}
      </p>
      {ev.gapReason && (
        <p className="text-xs" style={{ color: "var(--color-warning)" }}>
          Gap: {ev.gapReason}
        </p>
      )}
      <div className="flex flex-wrap gap-3 mt-2 text-xs" style={{ color: "var(--color-text-muted)" }}>
        <span>Collected: {formatTs(ev.collectedAt)}</span>
        {ev.occurredAt && <span>Occurred: {formatTs(ev.occurredAt)}</span>}
        <span
          className="font-mono"
          title={`SHA-256: ${ev.sha256}`}
          aria-label={`Content hash: ${ev.sha256.slice(0, 8)}...`}
        >
          #{ev.sha256.slice(0, 8)}
        </span>
      </div>
    </div>
  );
}

function HypothesisCard({ h, rank }: { h: HypothesisItem; rank: number }) {
  const confidenceColor =
    h.confidence === "high"
      ? "var(--color-healthy)"
      : h.confidence === "medium"
      ? "var(--color-warning)"
      : "var(--color-text-muted)";

  return (
    <div
      className="rounded-lg p-5 border"
      style={{
        background: "var(--color-surface-2)",
        borderColor: rank === 0 ? "var(--color-ai-border)" : "var(--color-border)",
      }}
    >
      <div className="flex items-start justify-between gap-3 mb-3">
        <div className="flex items-center gap-2">
          <span
            className="text-xs px-2 py-0.5 rounded font-medium"
            style={{
              background: "var(--color-ai-bg)",
              border: "1px solid var(--color-ai-border)",
              color: "var(--color-ai)",
            }}
          >
            AI hypothesis
          </span>
          <span
            className="text-xs font-medium"
            style={{ color: confidenceColor }}
          >
            {h.confidence} confidence
          </span>
        </div>
        <span className="text-xs" style={{ color: "var(--color-text-muted)" }}>
          #{rank + 1}
        </span>
      </div>

      <p
        className="font-medium mb-3"
        style={{ color: "var(--color-text-primary)" }}
      >
        {h.summary}
      </p>

      {h.supportingEvidenceIds.length > 0 && (
        <div className="mb-2">
          <span className="text-xs font-medium" style={{ color: "var(--color-healthy)" }}>
            Supporting evidence:
          </span>
          <div className="flex flex-wrap gap-1 mt-1">
            {h.supportingEvidenceIds.map((id) => (
              <a
                href={`#ev-${id}`}
                key={id}
                className="text-xs px-1.5 py-0.5 rounded"
                style={{
                  background: "var(--color-surface-3)",
                  color: "var(--color-text-mono)",
                }}
              >
                {id.slice(0, 8)}
              </a>
            ))}
          </div>
        </div>
      )}

      {h.contradictingEvidenceIds.length > 0 && (
        <div className="mb-2">
          <span className="text-xs font-medium" style={{ color: "var(--color-firing)" }}>
            Contradicting evidence:
          </span>
          <div className="flex flex-wrap gap-1 mt-1">
            {h.contradictingEvidenceIds.map((id) => (
              <a
                href={`#ev-${id}`}
                key={id}
                className="text-xs px-1.5 py-0.5 rounded"
                style={{
                  background: "var(--color-surface-3)",
                  color: "var(--color-text-mono)",
                }}
              >
                {id.slice(0, 8)}
              </a>
            ))}
          </div>
        </div>
      )}

      {h.alternatives.length > 0 && (
        <div className="mt-3">
          <p className="text-xs font-medium mb-1" style={{ color: "var(--color-text-muted)" }}>
            Alternatives considered:
          </p>
          <ul className="space-y-1">
            {h.alternatives.map((alt, i) => (
              <li key={i} className="text-xs" style={{ color: "var(--color-text-secondary)" }}>
                · {alt}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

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

  return (
    <div className="max-w-6xl mx-auto px-6 py-6">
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

      <div className="grid lg:grid-cols-3 gap-6">
        {/* Timeline + Evidence */}
        <div className="lg:col-span-2 space-y-6 min-w-0">
          {/* Timeline */}
          <section aria-labelledby="timeline-heading">
            <h2
              id="timeline-heading"
              className="text-xs font-medium mb-3"
              style={{ color: "var(--color-text-muted)" }}
            >
              TIMELINE
            </h2>
            <div
              className="rounded-xl border"
              style={{
                background: "var(--color-surface-1)",
                borderColor: "var(--color-border)",
              }}
            >
              {recentEvents.length === 0 ? (
                <p className="p-4 text-sm" style={{ color: "var(--color-text-muted)" }}>
                  No timeline events yet
                </p>
              ) : (
                <ol className="divide-y" style={{ borderColor: "var(--color-border-subtle)" }}>
                  {recentEvents.map((ev) => (
                    <li key={ev.id} className="flex gap-4 px-4 py-3">
                      <time
                        className="text-xs shrink-0 w-32"
                        dateTime={ev.occurredAt}
                        style={{ color: "var(--color-text-muted)" }}
                      >
                        {new Date(ev.occurredAt).toLocaleTimeString("en-US", {
                          hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false, timeZone: "UTC",
                        })}
                      </time>
                      <div>
                        <span
                          className="text-xs font-medium mr-2"
                          style={{ color: "var(--color-text-secondary)" }}
                        >
                          {ev.kind.replace(/_/g, " ")}
                        </span>
                        {ev.summary && (
                          <span className="text-sm" style={{ color: "var(--color-text-primary)" }}>
                            {ev.summary}
                          </span>
                        )}
                      </div>
                    </li>
                  ))}
                </ol>
              )}
            </div>
          </section>

          {/* Evidence */}
          {investigationDetail && investigationDetail.evidence.length > 0 && (
            <section aria-labelledby="evidence-heading">
              <h2
                id="evidence-heading"
                className="text-xs font-medium mb-3"
                style={{ color: "var(--color-text-muted)" }}
              >
                EVIDENCE ({investigationDetail.evidence.length} items)
              </h2>
              <div className="space-y-3">
                {investigationDetail.evidence.map((ev) => (
                  <EvidenceCard key={ev.id} ev={ev} />
                ))}
              </div>
            </section>
          )}
        </div>

        {/* Investigation panel */}
        <div className="space-y-6 min-w-0">
          <section aria-labelledby="investigation-heading">
            <h2
              id="investigation-heading"
              className="text-xs font-medium mb-3"
              style={{ color: "var(--color-text-muted)" }}
            >
              INVESTIGATION
            </h2>

            {!latestInvestigation ? (
              <div
                className="rounded-xl border p-4"
                style={{
                  background: "var(--color-surface-1)",
                  borderColor: "var(--color-border)",
                }}
              >
                <p className="text-sm mb-3" style={{ color: "var(--color-text-secondary)" }}>
                  No investigation started yet.
                </p>
                <p className="text-xs" style={{ color: "var(--color-text-muted)" }}>
                  An investigation will be queued automatically when the alert fires,
                  or start one manually.
                </p>
              </div>
            ) : (
              <div
                className="rounded-xl border p-4"
                style={{
                  background: "var(--color-surface-1)",
                  borderColor: "var(--color-border)",
                }}
              >
                <div className="flex items-center justify-between mb-3">
                  <StatusBadge
                    color={statusForInvestigation(latestInvestigation.state)}
                    label={latestInvestigation.state.replace(/_/g, " ")}
                  />
                  <span className="text-xs" style={{ color: "var(--color-text-muted)" }}>
                    attempt {latestInvestigation.attempt + 1} of {investigations.length}
                  </span>
                </div>

                {latestInvestigation.model && (
                  <p className="text-xs mb-2" style={{ color: "var(--color-text-muted)" }}>
                    Model: <span className="font-mono">{latestInvestigation.model}</span>
                  </p>
                )}

                {latestInvestigation.failureReason && (
                  <p className="text-xs" style={{ color: "var(--color-firing)" }}>
                    {latestInvestigation.failureReason.length > 240
                      ? `${latestInvestigation.failureReason.slice(0, 240)}…`
                      : latestInvestigation.failureReason}
                  </p>
                )}

                {latestInvestigation.startedAt && (
                  <p className="text-xs mt-2" style={{ color: "var(--color-text-muted)" }}>
                    Started {formatTs(latestInvestigation.startedAt)}
                  </p>
                )}

                {latestInvestigation.completedAt && (
                  <p className="text-xs" style={{ color: "var(--color-text-muted)" }}>
                    Completed {formatTs(latestInvestigation.completedAt)}
                  </p>
                )}
              </div>
            )}

            {/* Hypotheses */}
            {investigationDetail && investigationDetail.hypotheses.length > 0 && (
              <div className="mt-4 space-y-3">
                <h3
                  className="text-xs font-medium"
                  style={{ color: "var(--color-text-muted)" }}
                >
                  HYPOTHESES
                </h3>
                {investigationDetail.hypotheses.map((h, i) => (
                  <HypothesisCard key={h.id} h={h} rank={i} />
                ))}
              </div>
            )}

            <IncidentActions
              incidentId={incident.id}
              investigationId={latestInvestigation?.id ?? null}
              investigationState={latestInvestigation?.state ?? null}
              proposals={investigationDetail?.proposals ?? []}
              withheldReason={withheld?.summary ?? null}
            />

            {/* Insufficient evidence */}
            {latestInvestigation?.state === "insufficient_evidence" && (
              <div
                className="mt-4 rounded-lg p-4 border"
                style={{
                  background: "var(--color-warning-bg)",
                  borderColor: "var(--color-warning-border)",
                }}
              >
                <p className="text-sm font-medium mb-1" style={{ color: "var(--color-warning)" }}>
                  Insufficient evidence
                </p>
                <p className="text-xs" style={{ color: "var(--color-text-secondary)" }}>
                  The investigation could not determine root cause from available evidence.
                  No remediation has been proposed.
                </p>
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
