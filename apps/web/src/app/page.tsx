import Link from "next/link";

export default function HomePage() {
  return (
    <main
      id="main-content"
      className="min-h-screen"
      style={{ background: "var(--color-surface-0)" }}
    >
      {/* Header */}
      <header
        className="border-b px-6 h-14 flex items-center justify-between"
        style={{
          background: "var(--color-surface-1)",
          borderColor: "var(--color-border)",
        }}
      >
        <div className="flex items-center gap-2.5">
          <span
            className="w-7 h-7 rounded flex items-center justify-center text-white font-bold text-xs"
            style={{ background: "var(--color-ai-solid)" }}
          >
            R
          </span>
          <span className="font-semibold text-sm" style={{ color: "var(--color-text-primary)" }}>
            Reanimate
          </span>
        </div>
        <nav className="flex items-center gap-4 text-sm" aria-label="Site links">
          <Link
            href="/incidents"
            className="transition-colors"
            style={{ color: "var(--color-text-secondary)" }}
          >
            Mission Control
          </Link>
          <Link
            href="/replay"
            className="transition-colors"
            style={{ color: "var(--color-text-secondary)" }}
          >
            Replay
          </Link>
          <Link
            href="/lab"
            className="px-3 py-1.5 rounded text-xs font-medium"
            style={{
              background: "var(--color-ai-bg)",
              border: "1px solid var(--color-ai-border)",
              color: "var(--color-ai)",
            }}
          >
            Incident Lab →
          </Link>
        </nav>
      </header>

      {/* Hero */}
      <section className="max-w-5xl mx-auto px-6 pt-20 pb-12 text-center">
        <div
          className="inline-flex items-center gap-2 text-xs font-medium px-3 py-1.5 rounded-full mb-6"
          style={{
            background: "var(--color-ai-bg)",
            border: "1px solid var(--color-ai-border)",
            color: "var(--color-ai)",
          }}
        >
          <span
            className="w-1.5 h-1.5 rounded-full animate-pulse"
            style={{ background: "var(--color-ai)" }}
          />
          Evidence-driven AI investigation
        </div>

        <h1
          className="text-4xl sm:text-5xl font-bold mb-4 leading-tight"
          style={{ color: "var(--color-text-primary)" }}
        >
          From production alert
          <br />
          to verified fix.
        </h1>

        <p
          className="text-lg max-w-2xl mx-auto mb-10"
          style={{ color: "var(--color-text-secondary)", lineHeight: "1.7" }}
        >
          Reanimate connects operational telemetry, deployment history and source code
          into a single incident investigation workflow — with AI-ranked hypotheses,
          isolated patch verification and human-authorized GitHub PRs.
        </p>

        <div className="flex flex-col sm:flex-row gap-3 justify-center">
          <Link
            href="/replay"
            className="px-5 py-2.5 rounded font-medium text-sm text-white transition-colors"
            style={{ background: "var(--color-ai-solid)" }}
          >
            Explore recorded investigations
          </Link>
          <Link
            href="/incidents"
            className="px-5 py-2.5 rounded font-medium text-sm transition-colors"
            style={{
              background: "var(--color-surface-2)",
              color: "var(--color-text-primary)",
              border: "1px solid var(--color-border)",
            }}
          >
            Mission Control
          </Link>
        </div>
      </section>

      {/* Workflow */}
      <section
        className="max-w-5xl mx-auto px-6 pb-16"
        aria-labelledby="workflow-heading"
      >
        <h2 id="workflow-heading" className="sr-only">
          Investigation workflow
        </h2>
        <div
          className="rounded-xl p-6 border"
          style={{
            background: "var(--color-surface-1)",
            borderColor: "var(--color-border)",
          }}
        >
          <div
            className="text-xs font-medium mb-4"
            style={{ color: "var(--color-text-muted)" }}
          >
            INVESTIGATION PIPELINE
          </div>
          <ol
            className="flex flex-wrap gap-2 items-center"
            aria-label="Pipeline steps"
          >
            {[
              "Detect",
              "Correlate",
              "Investigate",
              "Explain",
              "Propose",
              "Verify",
              "Approve",
              "Remediate",
            ].map((step, i, arr) => (
              <li key={step} className="flex items-center gap-2">
                <span
                  className="px-3 py-1.5 rounded text-sm font-medium"
                  style={{
                    background:
                      step === "Approve" || step === "Remediate"
                        ? "var(--color-healthy-bg)"
                        : step === "Explain" || step === "Propose"
                        ? "var(--color-ai-bg)"
                        : "var(--color-surface-3)",
                    border: `1px solid ${
                      step === "Approve" || step === "Remediate"
                        ? "var(--color-healthy-border)"
                        : step === "Explain" || step === "Propose"
                        ? "var(--color-ai-border)"
                        : "var(--color-border)"
                    }`,
                    color:
                      step === "Approve" || step === "Remediate"
                        ? "var(--color-healthy)"
                        : step === "Explain" || step === "Propose"
                        ? "var(--color-ai)"
                        : "var(--color-text-secondary)",
                  }}
                >
                  {step}
                </span>
                {i < arr.length - 1 && (
                  <span
                    aria-hidden="true"
                    style={{ color: "var(--color-text-muted)" }}
                  >
                    →
                  </span>
                )}
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* Scenarios */}
      <section
        className="max-w-5xl mx-auto px-6 pb-16"
        aria-labelledby="scenarios-heading"
      >
        <h2
          id="scenarios-heading"
          className="text-xs font-medium mb-4"
          style={{ color: "var(--color-text-muted)" }}
        >
          INCIDENT SCENARIOS
        </h2>
        <div className="grid sm:grid-cols-2 gap-4">
          {[
            {
              slug: "scenario-a",
              title: "Client Timeout Regression",
              description:
                "A deployed configuration change reduces checkout's payment deadline from 800 ms to 100 ms. Payment continues at ~300 ms. Reanimate identifies the client regression and proposes a verified fix.",
              outcome: "Evidence-backed diagnosis + verified config patch + draft PR",
              outcomeColor: "var(--color-healthy)",
            },
            {
              slug: "scenario-b",
              title: "Downstream Dependency Degradation",
              description:
                "Payment service latency increases to ~1500 ms. Checkout configuration is unchanged. Similar 5xx symptoms — different root cause.",
              outcome: "Downstream degradation identified — no unsupported patch",
              outcomeColor: "var(--color-warning)",
            },
          ].map((s) => (
            <Link
              key={s.slug}
              href={`/replay/${s.slug}`}
              className="rounded-xl p-5 border block hover:border-opacity-60 transition-colors group"
              style={{
                background: "var(--color-surface-1)",
                borderColor: "var(--color-border)",
              }}
            >
              <div className="text-xs font-medium mb-1" style={{ color: "var(--color-text-muted)" }}>
                RECORDED INVESTIGATION
              </div>
              <h3
                className="font-semibold mb-2 group-hover:text-white transition-colors"
                style={{ color: "var(--color-text-primary)" }}
              >
                {s.title}
              </h3>
              <p
                className="text-sm mb-4 leading-relaxed"
                style={{ color: "var(--color-text-secondary)" }}
              >
                {s.description}
              </p>
              <div
                className="text-xs font-medium"
                style={{ color: s.outcomeColor }}
              >
                → {s.outcome}
              </div>
            </Link>
          ))}
        </div>
      </section>

      {/* Architecture summary */}
      <section
        className="max-w-5xl mx-auto px-6 pb-20"
        aria-labelledby="arch-heading"
      >
        <h2
          id="arch-heading"
          className="text-xs font-medium mb-4"
          style={{ color: "var(--color-text-muted)" }}
        >
          TECHNOLOGY STACK
        </h2>
        <div
          className="rounded-xl p-5 border"
          style={{
            background: "var(--color-surface-1)",
            borderColor: "var(--color-border)",
          }}
        >
          <dl className="grid sm:grid-cols-2 gap-x-8 gap-y-3 text-sm">
            {[
              ["Telemetry", "Prometheus · Loki · Tempo · OpenTelemetry"],
              ["Alert ingestion", "Alertmanager → Fastify API"],
              ["Persistence", "PostgreSQL + transactional outbox"],
              ["Queue", "Redis + BullMQ"],
              ["AI reasoning", "Provider-neutral structured-output adapter"],
              ["Verification", "Isolated, credential-free patch runner"],
              ["GitHub integration", "Scoped token · Draft PR only after approval"],
              ["Frontend", "Next.js (App Router) · Tailwind CSS"],
            ].map(([label, value]) => (
              <div key={label} className="flex gap-2">
                <dt
                  className="font-medium shrink-0 w-36"
                  style={{ color: "var(--color-text-secondary)" }}
                >
                  {label}
                </dt>
                <dd style={{ color: "var(--color-text-muted)" }}>{value}</dd>
              </div>
            ))}
          </dl>
        </div>
      </section>
    </main>
  );
}
