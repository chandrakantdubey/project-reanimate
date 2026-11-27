import Link from "next/link";

export default function ReplayIndexPage() {
  return (
    <div className="max-w-4xl mx-auto px-6 py-6">
      {/* Replay banner */}
      <div
        className="rounded-lg border px-4 py-3 mb-6 flex items-center gap-3 text-sm"
        style={{
          background: "var(--color-surface-2)",
          borderColor: "var(--color-border)",
        }}
        role="banner"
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
        <span style={{ color: "var(--color-text-muted)" }}>
          · No credentials required · No live infrastructure
        </span>
      </div>

      <div className="mb-6">
        <h1
          className="text-lg font-semibold mb-2"
          style={{ color: "var(--color-text-primary)" }}
        >
          Incident Replay
        </h1>
        <p className="text-sm" style={{ color: "var(--color-text-secondary)" }}>
          Authentic recordings of both P0 scenarios — real evidence, real hypotheses,
          real verification results. Explore the investigation without connecting
          to live infrastructure.
        </p>
      </div>

      <div className="grid sm:grid-cols-2 gap-5">
        {[
          {
            slug: "scenario-a",
            title: "Client Timeout Regression",
            description:
              "Checkout payment deadline reduced from 800 ms to 100 ms. Payment service unchanged at ~300 ms. Reanimate identifies the client regression, verifies a config patch in isolation, and creates a draft PR after human approval.",
            tags: ["deployment evidence", "config patch", "draft PR"],
            outcome: "hypothesis_ready · PR created",
            outcomeColor: "var(--color-healthy)",
          },
          {
            slug: "scenario-b",
            title: "Downstream Dependency Degradation",
            description:
              "Payment service latency raised to ~1500 ms. Checkout deadline and revision unchanged. Similar 5xx symptoms — different root cause. Reanimate explains the downstream degradation and withholds unsupported remediation.",
            tags: ["latency evidence", "no deployment change", "no patch"],
            outcome: "hypothesis_ready · no PR",
            outcomeColor: "var(--color-warning)",
          },
        ].map((s) => (
          <Link
            key={s.slug}
            href={`/replay/${s.slug}`}
            className="rounded-xl border p-5 block hover:border-opacity-80 transition-colors group"
            style={{
              background: "var(--color-surface-1)",
              borderColor: "var(--color-border)",
            }}
          >
            <div
              className="text-xs font-medium mb-1"
              style={{ color: "var(--color-text-muted)" }}
            >
              INCIDENT RECORDING
            </div>
            <h2
              className="font-semibold mb-2 group-hover:text-white transition-colors"
              style={{ color: "var(--color-text-primary)" }}
            >
              {s.title}
            </h2>
            <p
              className="text-sm mb-4 leading-relaxed"
              style={{ color: "var(--color-text-secondary)" }}
            >
              {s.description}
            </p>
            <div className="flex flex-wrap gap-2 mb-4">
              {s.tags.map((t) => (
                <span
                  key={t}
                  className="text-xs px-2 py-0.5 rounded"
                  style={{
                    background: "var(--color-surface-3)",
                    color: "var(--color-text-muted)",
                  }}
                >
                  {t}
                </span>
              ))}
            </div>
            <div
              className="text-xs font-medium"
              style={{ color: s.outcomeColor }}
            >
              {s.outcome} →
            </div>
          </Link>
        ))}
      </div>
    </div>
  );
}
