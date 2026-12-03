"use client";

import { useState, useEffect, useCallback } from "react";
import Link from "next/link";
import { getLabStatus, startLabRun, resetLabRun, type LabStatus, type LabRunView } from "@/lib/api";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { randomUUID } from "@/lib/uuid";

const ACTIVE = ["preparing", "healthy", "injecting", "observing", "resetting"];

function runColor(status: string) {
  if (status === "observing" || status === "healthy" || status === "idle") return "healthy" as const;
  if (status === "failed") return "firing" as const;
  if (status === "resetting" || status === "injecting") return "warning" as const;
  return "info" as const;
}

const SCENARIOS = [
  {
    id: "scenario_a" as const,
    title: "Client timeout regression",
    description:
      "Commits a checkout config change to the workload repo (payment deadline 800 → 100 ms) and deploys it. Payment stays at ~300 ms.",
    outcome: "A correct diagnosis blames the config change, and a verified one-line fix becomes a draft PR.",
  },
  {
    id: "scenario_b" as const,
    title: "Downstream dependency degradation",
    description:
      "Raises payment processing latency to ~1500 ms. The checkout revision and its 800 ms deadline are unchanged.",
    outcome: "Same symptoms, different cause: a correct diagnosis blames payment and proposes no patch.",
  },
];

/** The lab run phases in order, as a strip; the incident link appears when the real alert fires */
const PHASES: Array<{ key: string; label: string }> = [
  { key: "preparing", label: "Starting traffic" },
  { key: "healthy", label: "Healthy baseline" },
  { key: "injecting", label: "Injecting fault" },
  { key: "observing", label: "Shop failing" },
  { key: "incident", label: "Alert → incident" },
];

function RunPhases({ run }: { run: LabRunView }) {
  const idx = run.linkedIncidentId ? 4 : Math.max(0, PHASES.findIndex((p) => p.key === run.status));
  return (
    <ol className="flex flex-wrap gap-x-1 gap-y-2 items-center mb-4" aria-label="Run progress">
      {PHASES.map((p, i) => {
        const done = i < idx || (i === idx && !!run.linkedIncidentId);
        const current = i === idx && !done;
        return (
          <li key={p.key} className="flex items-center gap-1">
            <span
              className={`text-xs px-2 py-1 rounded-full ${current ? "pulse-life" : ""}`}
              aria-current={current ? "step" : undefined}
              style={{
                background: done ? "var(--color-life-bg)" : current ? "var(--color-ai-bg)" : "var(--color-surface-2)",
                color: done ? "var(--color-life)" : current ? "var(--color-ai)" : "var(--color-text-muted)",
              }}
            >
              {done ? "✓ " : current ? "● " : "○ "}
              {p.label}
            </span>
            {i < PHASES.length - 1 && <span aria-hidden="true" className="text-xs" style={{ color: "var(--color-stitch)" }}>┄</span>}
          </li>
        );
      })}
    </ol>
  );
}

function RunCard({ run, title }: { run: LabRunView; title: string }) {
  const total = run.traffic.ok + run.traffic.failed;
  const errorPct = total > 0 ? Math.round((run.traffic.failed / total) * 100) : 0;
  return (
    <div className="rounded-xl border p-5" style={{ background: "var(--color-surface-1)", borderColor: "var(--color-border)" }}>
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
        <h2 className="text-xs font-medium" style={{ color: "var(--color-text-muted)" }}>{title}</h2>
        <span className="text-xs font-mono" style={{ color: "var(--color-text-muted)" }}>{run.id.slice(0, 8)}</span>
      </div>
      {title === "ACTIVE RUN" && <RunPhases run={run} />}
      <div className="flex flex-wrap items-center gap-3 mb-3">
        <StatusBadge color={runColor(run.status)} label={run.status} pulse={run.status === "observing"} />
        <span className="text-xs" style={{ color: "var(--color-text-muted)" }}>
          {run.settings.trafficRps} req/s · TTL {run.settings.ttlSeconds}s · expires {new Date(run.expiresAt).toLocaleTimeString()}
        </span>
      </div>
      <dl className="grid grid-cols-3 gap-3 text-sm mb-3">
        {[
          ["Requests", run.traffic.sent],
          ["Succeeded", run.traffic.ok],
          ["Failed", `${run.traffic.failed} (${errorPct}%)`],
        ].map(([k, v]) => (
          <div key={String(k)}>
            <dt className="text-xs" style={{ color: "var(--color-text-muted)" }}>{k}</dt>
            <dd className="font-mono" style={{ color: "var(--color-text-primary)" }}>{v}</dd>
          </div>
        ))}
      </dl>
      {run.baselineCheckedAt && (
        <p className="text-xs mb-1" style={{ color: "var(--color-healthy)" }}>
          Healthy baseline verified at {new Date(run.baselineCheckedAt).toLocaleTimeString()}
        </p>
      )}
      {run.failureReason && (
        <p className="text-xs mb-1" style={{ color: "var(--color-firing)" }}>Note: {run.failureReason}</p>
      )}
      {run.linkedIncidentId ? (
        <Link
          href={`/incidents/${run.linkedIncidentId}`}
          className="mt-2 block w-full text-center px-4 py-2.5 rounded text-sm font-medium"
          style={{ background: "var(--color-life-bg)", border: "1px solid var(--color-life-border)", color: "var(--color-life)" }}
        >
          A real alert fired. Open the incident and watch the investigation →
        </Link>
      ) : (
        <p className="text-xs" style={{ color: "var(--color-text-muted)" }}>
          Waiting for the real alert: Prometheus fires when checkout returns more than 20% errors for 30 s (usually 60–90 s after the fault).
        </p>
      )}
    </div>
  );
}

export default function LabPage() {
  const [status, setStatus] = useState<LabStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(async () => {
    try {
      setStatus(await getLabStatus());
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load lab status");
    }
  }, []);

  useEffect(() => {
    refresh();
    const t = setInterval(refresh, 3000);
    return () => clearInterval(t);
  }, [refresh]);

  async function act(fn: () => Promise<unknown>) {
    setBusy(true);
    setError(null);
    try {
      await fn();
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message.replace(/^API \d+ on [^:]+: /, "") : "Request failed");
    } finally {
      setBusy(false);
    }
  }

  const active = status?.activeRun && ACTIVE.includes(status.activeRun.status) ? status.activeRun : undefined;
  const servicesOk = status?.readiness.checks.every((c) => c.passed) ?? false;

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 py-6">
      <div className="mb-6">
        <div className="flex items-center gap-3 mb-2">
          <h1 className="text-lg font-semibold" style={{ color: "var(--color-text-primary)" }}>Incident Lab</h1>
          <span className="text-xs px-2 py-0.5 rounded font-medium" style={{ background: "var(--color-ai-bg)", border: "1px solid var(--color-ai-border)", color: "var(--color-ai)" }}>
            Lab operator
          </span>
        </div>
        <p className="text-sm" style={{ color: "var(--color-text-secondary)" }}>
          Make the demo shop sick on purpose, then watch Reanimate work out why. The faults are real: real HTTP errors,
          logs, traces and a real Git commit. The investigation is blind; it never learns which fault you picked.
        </p>
        <ol className="grid sm:grid-cols-3 gap-3 mt-4" aria-label="How to try it">
          {[
            ["1", "Pick a fault", "Start one of the two runs below. Traffic flows through storefront → checkout → payment."],
            ["2", "Wait for the alert", "About 60–90 s later Prometheus fires a real alert and an incident appears."],
            ["3", "Follow the incident", "Read the AI diagnosis, request and approve a fix, open the draft PR, then reset."],
          ].map(([n, t, d]) => (
            <li key={n} className="rounded-lg p-3 stitched" style={{ background: "var(--color-surface-1)" }}>
              <p className="text-sm font-medium" style={{ color: "var(--color-text-primary)" }}>
                <span className="mr-2 font-mono" style={{ color: "var(--color-life)" }}>{n}</span>{t}
              </p>
              <p className="text-xs mt-1" style={{ color: "var(--color-text-muted)" }}>{d}</p>
            </li>
          ))}
        </ol>
      </div>

      {error && (
        <div role="alert" className="rounded-lg p-4 mb-4 border text-sm" style={{ background: "var(--color-firing-bg)", borderColor: "var(--color-firing-border)", color: "var(--color-firing)" }}>
          {error}
        </div>
      )}

      {!status && !error && (
        <div className="rounded-xl border p-6 text-sm" style={{ background: "var(--color-surface-1)", borderColor: "var(--color-border)", color: "var(--color-text-muted)" }}>
          Loading lab status…
        </div>
      )}

      {status && (
        <div className="space-y-5">
          <section aria-labelledby="readiness-heading" className="rounded-xl border p-5" style={{ background: "var(--color-surface-1)", borderColor: "var(--color-border)" }}>
            <h2 id="readiness-heading" className="text-xs font-medium mb-3" style={{ color: "var(--color-text-muted)" }}>
              ENVIRONMENT {status.readiness.environment.toUpperCase()} · checked {new Date(status.readiness.checkedAt).toLocaleTimeString()}
            </h2>
            <ul className="grid sm:grid-cols-2 gap-2" aria-label="Readiness checks">
              {status.readiness.checks.map((c) => (
                <li key={c.name} className="flex items-center gap-2 text-sm">
                  <span aria-hidden="true" style={{ color: c.passed ? "var(--color-healthy)" : "var(--color-firing)" }}>{c.passed ? "●" : "○"}</span>
                  <span style={{ color: "var(--color-text-primary)" }}>{c.name}</span>
                  <span className="text-xs" style={{ color: "var(--color-text-muted)" }}>
                    {c.passed ? "ok" : "unavailable"}{c.message ? ` · ${c.message}` : ""}
                  </span>
                </li>
              ))}
            </ul>
          </section>

          {active && (
            <>
              <RunCard run={active} title="ACTIVE RUN" />
              <button
                type="button"
                onClick={() => act(() => resetLabRun(active.id))}
                disabled={busy || active.status === "resetting"}
                className="w-full px-4 py-2 rounded text-sm font-medium disabled:opacity-40"
                style={{ background: "var(--color-warning-bg)", border: "1px solid var(--color-warning-border)", color: "var(--color-warning)" }}
              >
                {active.status === "resetting" ? "Resetting…" : "Reset: stop traffic and restore the healthy baseline"}
              </button>
            </>
          )}

          <section aria-labelledby="controls-heading">
            <h2 id="controls-heading" className="text-xs font-medium mb-3" style={{ color: "var(--color-text-muted)" }}>FAULT CONTROLS</h2>
            <div className="grid sm:grid-cols-2 gap-4">
              {SCENARIOS.map((s) => (
                <div key={s.id} className="rounded-xl border p-5 flex flex-col" style={{ background: "var(--color-surface-1)", borderColor: "var(--color-border)" }}>
                  <h3 className="font-medium mb-2" style={{ color: "var(--color-text-primary)" }}>{s.title}</h3>
                  <p className="text-sm mb-2 leading-relaxed" style={{ color: "var(--color-text-secondary)" }}>{s.description}</p>
                  <p className="text-xs mb-4 flex-1" style={{ color: "var(--color-text-muted)" }}>
                    <span style={{ color: "var(--color-life)" }}>Expected: </span>{s.outcome}
                  </p>
                  <button
                    type="button"
                    onClick={() => act(() => startLabRun({ scenario: s.id, trafficRps: 5, idempotencyKey: randomUUID() }))}
                    disabled={busy || !!active || !servicesOk}
                    className="w-full px-3 py-2 rounded text-sm font-medium disabled:opacity-40"
                    style={{ background: "var(--color-ai-bg)", border: "1px solid var(--color-ai-border)", color: "var(--color-ai)" }}
                  >
                    {active ? "A run is already active" : "Start this fault"}
                  </button>
                </div>
              ))}
            </div>
            <p className="text-xs mt-3" style={{ color: "var(--color-text-muted)" }}>
              {active
                ? "One run at a time: reset the active run first."
                : !servicesOk
                ? "Start is disabled until every readiness check passes."
                : "Each run verifies a healthy baseline for 20 s before injecting, then expires after its TTL."}
            </p>
          </section>

          {!active && status.lastRun && <RunCard run={status.lastRun} title="LAST RUN" />}
        </div>
      )}
    </div>
  );
}
