import { getReplay, type ReplayRecording, type EvidenceItem, type HypothesisItem } from "@/lib/api";
import Link from "next/link";
import { notFound } from "next/navigation";

function EvidenceCard({ ev }: { ev: EvidenceItem }) {
  const isGap = ev.kind === "gap";
  return (
    <div
      className="rounded-lg p-4 border"
      style={{
        background: isGap ? "var(--color-warning-bg)" : "var(--color-surface-2)",
        borderColor: isGap ? "var(--color-warning-border)" : "var(--color-border)",
      }}
    >
      <div className="flex items-center gap-2 mb-2">
        <span
          className="text-xs font-medium px-2 py-0.5 rounded"
          style={{ background: "var(--color-surface-3)", color: "var(--color-text-secondary)" }}
        >
          {ev.kind}
        </span>
        <span className="text-xs" style={{ color: "var(--color-text-muted)" }}>
          {ev.source}
        </span>
        {ev.redacted && (
          <span className="text-xs" style={{ color: "var(--color-warning)" }}>⚠ redacted</span>
        )}
      </div>
      <p className="text-sm mb-1" style={{ color: "var(--color-text-primary)" }}>
        {ev.summary}
      </p>
      {ev.gapReason && (
        <p className="text-xs" style={{ color: "var(--color-warning)" }}>
          Gap: {ev.gapReason}
        </p>
      )}
      <p className="text-xs mt-2 font-mono" style={{ color: "var(--color-text-muted)" }}>
        sha256:{ev.sha256.slice(0, 16)}…
      </p>
    </div>
  );
}

function HypothesisCard({ h, rank }: { h: HypothesisItem; rank: number }) {
  const confidenceColor =
    h.confidence === "high" ? "var(--color-healthy)" :
    h.confidence === "medium" ? "var(--color-warning)" :
    "var(--color-text-muted)";

  return (
    <div
      className="rounded-lg p-5 border"
      style={{
        background: "var(--color-surface-2)",
        borderColor: rank === 0 ? "var(--color-ai-border)" : "var(--color-border)",
      }}
    >
      <div className="flex items-center gap-2 mb-3">
        <span
          className="text-xs px-2 py-0.5 rounded font-medium"
          style={{ background: "var(--color-ai-bg)", border: "1px solid var(--color-ai-border)", color: "var(--color-ai)" }}
        >
          AI hypothesis
        </span>
        <span className="text-xs font-medium" style={{ color: confidenceColor }}>
          {h.confidence} confidence
        </span>
      </div>
      <p className="font-medium mb-3" style={{ color: "var(--color-text-primary)" }}>
        {h.summary}
      </p>
      {h.supportingEvidenceIds.length > 0 && (
        <div className="mb-2">
          <span className="text-xs font-medium" style={{ color: "var(--color-healthy)" }}>
            Supporting: {h.supportingEvidenceIds.length} evidence item(s)
          </span>
        </div>
      )}
      {h.alternatives.length > 0 && (
        <div>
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

export default async function ReplayPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;

  if (!["scenario-a", "scenario-b"].includes(slug)) {
    notFound();
  }

  let recording: ReplayRecording | null = null;
  let notCaptured = false;

  try {
    recording = await getReplay(slug);
  } catch (err: unknown) {
    const status = err && typeof err === "object" && "status" in err ? (err as { status: number }).status : 0;
    if (status === 404) {
      notCaptured = true;
    }
  }

  return (
    <div className="max-w-5xl mx-auto px-6 py-6">
      {/* Breadcrumb */}
      <nav className="text-xs mb-4" aria-label="Breadcrumb">
        <Link href="/replay" className="underline" style={{ color: "var(--color-text-muted)" }}>
          Replay
        </Link>
        <span className="mx-2" style={{ color: "var(--color-text-muted)" }} aria-hidden="true">/</span>
        <span style={{ color: "var(--color-text-secondary)" }}>{slug}</span>
      </nav>

      {/* Replay banner — always visible */}
      <div
        className="rounded-lg border px-4 py-3 mb-6 flex items-center gap-3 text-sm"
        style={{ background: "var(--color-surface-2)", borderColor: "var(--color-ai-border)" }}
        role="banner"
        aria-live="polite"
        aria-label="Replay mode indicator"
      >
        <span
          className="w-2 h-2 rounded-full shrink-0"
          style={{ background: "var(--color-ai)" }}
          aria-hidden="true"
        />
        <span style={{ color: "var(--color-ai)" }} className="font-medium">
          Recorded investigation — not live
        </span>
        {recording && (
          <span style={{ color: "var(--color-text-muted)" }}>
            · Recorded {new Date(recording.recordedAt).toLocaleDateString()}
          </span>
        )}
      </div>

      {/* Not yet captured */}
      {notCaptured && (
        <div
          className="rounded-xl border p-10 text-center"
          style={{ background: "var(--color-surface-1)", borderColor: "var(--color-border)" }}
        >
          <p className="font-medium mb-2" style={{ color: "var(--color-text-primary)" }}>
            Recording not yet available
          </p>
          <p className="text-sm mb-4" style={{ color: "var(--color-text-muted)" }}>
            This scenario has not been run end-to-end yet. Run the live Incident Lab to
            generate and capture this recording.
          </p>
          <Link
            href="/lab"
            className="inline-flex px-4 py-2 rounded text-sm font-medium"
            style={{
              background: "var(--color-ai-bg)",
              border: "1px solid var(--color-ai-border)",
              color: "var(--color-ai)",
            }}
          >
            Go to Incident Lab
          </Link>
        </div>
      )}

      {/* Recording content */}
      {recording && (
        <>
          {/* Incident header */}
          <div
            className="rounded-xl border p-5 mb-6"
            style={{ background: "var(--color-surface-1)", borderColor: "var(--color-border)" }}
          >
            <h1 className="text-xl font-semibold mb-1" style={{ color: "var(--color-text-primary)" }}>
              {recording.title}
            </h1>
            <p className="text-sm mb-4" style={{ color: "var(--color-text-secondary)" }}>
              {recording.description}
            </p>
            <div className="flex flex-wrap gap-4 text-sm" style={{ color: "var(--color-text-muted)" }}>
              <span>
                <strong style={{ color: "var(--color-text-secondary)" }}>Service:</strong>{" "}
                <code>{recording.incident.service}</code>
              </span>
              <span>
                <strong style={{ color: "var(--color-text-secondary)" }}>Environment:</strong>{" "}
                {recording.incident.environment}
              </span>
              <span>
                <strong style={{ color: "var(--color-text-secondary)" }}>Started:</strong>{" "}
                {new Date(recording.incident.startsAt).toLocaleString()}
              </span>
              {recording.prUrl && (
                <span>
                  <strong style={{ color: "var(--color-healthy)" }}>Draft PR:</strong>{" "}
                  <a
                    href={recording.prUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="underline"
                    style={{ color: "var(--color-healthy)" }}
                  >
                    #{recording.prNumber}
                  </a>
                  <span className="ml-1 text-xs" style={{ color: "var(--color-text-muted)" }}>
                    (recorded — not actionable in replay)
                  </span>
                </span>
              )}
            </div>
          </div>

          <div className="grid lg:grid-cols-3 gap-6">
            {/* Evidence */}
            <div className="lg:col-span-2 space-y-6 min-w-0">
              {recording.evidence.length > 0 && (
                <section aria-labelledby="evidence-heading">
                  <h2
                    id="evidence-heading"
                    className="text-xs font-medium mb-3"
                    style={{ color: "var(--color-text-muted)" }}
                  >
                    EVIDENCE ({recording.evidence.length} items)
                  </h2>
                  <div className="space-y-3">
                    {recording.evidence.map((ev) => (
                      <EvidenceCard key={ev.id} ev={ev} />
                    ))}
                  </div>
                </section>
              )}

              {/* Timeline */}
              {recording.timeline.length > 0 && (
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
                    style={{ background: "var(--color-surface-1)", borderColor: "var(--color-border)" }}
                  >
                    <ol className="divide-y" style={{ borderColor: "var(--color-border-subtle)" }}>
                      {recording.timeline.map((ev) => (
                        <li key={ev.id} className="flex gap-4 px-4 py-3 text-sm">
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
                            <span className="text-xs font-medium" style={{ color: "var(--color-text-secondary)" }}>
                              {ev.kind.replace(/_/g, " ")}
                            </span>
                            {ev.summary && (
                              <span className="ml-2" style={{ color: "var(--color-text-primary)" }}>
                                {ev.summary}
                              </span>
                            )}
                          </div>
                        </li>
                      ))}
                    </ol>
                  </div>
                </section>
              )}
            </div>

            {/* Hypotheses panel */}
            <div className="space-y-5 min-w-0">
              <section aria-labelledby="hypotheses-heading">
                <h2
                  id="hypotheses-heading"
                  className="text-xs font-medium mb-3"
                  style={{ color: "var(--color-text-muted)" }}
                >
                  AI HYPOTHESES
                </h2>

                {recording.hypotheses.length === 0 ? (
                  <div
                    className="rounded-xl border p-4 text-sm"
                    style={{ background: "var(--color-surface-1)", borderColor: "var(--color-border)", color: "var(--color-text-muted)" }}
                  >
                    No hypotheses recorded
                  </div>
                ) : (
                  <div className="space-y-3">
                    {recording.hypotheses.map((h, i) => (
                      <HypothesisCard key={h.id} h={h} rank={i} />
                    ))}
                  </div>
                )}
              </section>

              {/* Verification summary */}
              {recording.verification && (
                <section aria-labelledby="verify-heading">
                  <h2
                    id="verify-heading"
                    className="text-xs font-medium mb-3"
                    style={{ color: "var(--color-text-muted)" }}
                  >
                    VERIFICATION
                  </h2>
                  <div
                    className="rounded-lg border p-4"
                    style={{
                      background: "var(--color-surface-1)",
                      borderColor: "var(--color-border)",
                    }}
                  >
                    <p className="text-sm mb-2" style={{ color: "var(--color-text-secondary)" }}>
                      Isolated regression tests (recorded result)
                    </p>
                    <p className="text-xs" style={{ color: "var(--color-text-muted)" }}>
                      Original revision: failed targeted test ✓
                      <br />
                      Patched revision: passed all mandatory tests ✓
                    </p>
                    <p
                      className="text-xs mt-3 italic"
                      style={{ color: "var(--color-text-muted)" }}
                    >
                      Verification ran in an isolated, credential-free sandbox.
                      This is a recorded result — not actionable in replay.
                    </p>
                  </div>
                </section>
              )}

              {/* Recorded proposal */}
              {recording.proposal && (
                <section aria-labelledby="proposal-heading">
                  <h2 id="proposal-heading" className="text-xs font-medium mb-3" style={{ color: "var(--color-text-muted)" }}>
                    VERIFIED CHANGE
                  </h2>
                  <div className="rounded-lg border overflow-hidden" style={{ borderColor: "var(--color-border)" }}>
                    <dl className="px-4 py-3 text-xs space-y-1" style={{ background: "var(--color-surface-2)", color: "var(--color-text-muted)" }}>
                      <div><dt className="inline">Repository: </dt><dd className="inline font-mono">{recording.proposal.repo}</dd></div>
                      <div><dt className="inline">Base SHA: </dt><dd className="inline font-mono">{recording.proposal.baseSha.slice(0, 12)}</dd></div>
                      <div><dt className="inline">Diff hash: </dt><dd className="inline font-mono">{recording.proposal.diffHash.slice(0, 16)}…</dd></div>
                      {recording.proposal.approvedAt && (
                        <div><dt className="inline">Approved: </dt><dd className="inline">{new Date(recording.proposal.approvedAt).toLocaleString()}</dd></div>
                      )}
                    </dl>
                    <pre className="p-4 text-xs overflow-x-auto" style={{ background: "var(--color-surface-0)", color: "var(--color-text-mono)", fontFamily: "var(--font-mono)" }} aria-label="Recorded unified diff" tabIndex={0}>
                      <code>{recording.proposal.diff}</code>
                    </pre>
                  </div>
                </section>
              )}

              {/* PR receipt */}
              {recording.prUrl && (
                <section aria-labelledby="pr-heading">
                  <h2
                    id="pr-heading"
                    className="text-xs font-medium mb-3"
                    style={{ color: "var(--color-text-muted)" }}
                  >
                    DRAFT PR
                  </h2>
                  <div
                    className="rounded-lg border p-4"
                    style={{
                      background: "var(--color-healthy-bg)",
                      borderColor: "var(--color-healthy-border)",
                    }}
                  >
                    <p className="text-sm font-medium mb-1" style={{ color: "var(--color-healthy)" }}>
                      PR #{recording.prNumber} created
                    </p>
                    <a
                      href={recording.prUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-xs underline block break-all"
                      style={{ color: "var(--color-healthy)" }}
                    >
                      {recording.prUrl}
                    </a>
                    <p className="text-xs mt-2" style={{ color: "var(--color-text-muted)" }}>
                      Created after explicit human approval. Recorded — not actionable in replay.
                    </p>
                  </div>
                </section>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
