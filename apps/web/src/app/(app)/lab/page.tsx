"use client";

import { useState, useEffect, useCallback } from "react";
import {
  getLabStatus,
  startLabRun,
  resetLabRun,
  type LabStatus,
} from "@/lib/api";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { randomUUID } from "@/lib/uuid";

function LabStatusColor(status: string) {
  if (status === "observing" || status === "healthy") return "healthy" as const;
  if (status === "failed") return "firing" as const;
  if (status === "resetting") return "warning" as const;
  return "info" as const;
}

export default function LabPage() {
  const [labStatus, setLabStatus] = useState<LabStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [actionLoading, setActionLoading] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      const status = await getLabStatus();
      setLabStatus(status);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load lab status");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refresh();
    const interval = setInterval(refresh, 5000);
    return () => clearInterval(interval);
  }, [refresh]);

  async function handleStart(scenario: "scenario_a" | "scenario_b") {
    setActionLoading(true);
    setActionError(null);
    try {
      await startLabRun({
        scenario,
        trafficRps: 10,
        idempotencyKey: randomUUID(),
      });
      await refresh();
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : "Failed to start lab run"
      );
    } finally {
      setActionLoading(false);
    }
  }

  async function handleReset() {
    if (!labStatus?.activeRun) return;
    setActionLoading(true);
    setActionError(null);
    try {
      await resetLabRun(labStatus.activeRun.id);
      await refresh();
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : "Failed to reset lab run"
      );
    } finally {
      setActionLoading(false);
    }
  }

  const activeRun = labStatus?.activeRun;
  const isRunning =
    activeRun &&
    ["preparing", "healthy", "injecting", "observing"].includes(
      activeRun.status
    );
  const isResetting = activeRun?.status === "resetting";

  return (
    <div className="max-w-4xl mx-auto px-6 py-6">
      {/* Header */}
      <div className="mb-6">
        <div className="flex items-center gap-3 mb-2">
          <h1
            className="text-lg font-semibold"
            style={{ color: "var(--color-text-primary)" }}
          >
            Incident Lab
          </h1>
          <span
            className="text-xs px-2 py-0.5 rounded font-medium"
            style={{
              background: "var(--color-ai-bg)",
              border: "1px solid var(--color-ai-border)",
              color: "var(--color-ai)",
            }}
          >
            Protected
          </span>
        </div>
        <p className="text-sm" style={{ color: "var(--color-text-muted)" }}>
          Introduce controlled failures into the isolated Reanimate Shop workload.
          The investigation engine never receives scenario identity or ground truth.
        </p>
      </div>

      {/* Replay notice */}
      <div
        className="rounded-lg p-4 mb-6 border text-sm"
        style={{
          background: "var(--color-info-bg)",
          borderColor: "var(--color-info-border)",
          color: "var(--color-info)",
        }}
        role="note"
      >
        Public replay of both recorded scenarios is available at{" "}
        <a href="/replay" className="underline font-medium">
          /replay
        </a>{" "}
        without credentials or live infrastructure.
      </div>

      {/* Loading */}
      {loading && (
        <div
          className="rounded-xl border p-6 text-sm"
          style={{
            background: "var(--color-surface-1)",
            borderColor: "var(--color-border)",
            color: "var(--color-text-muted)",
          }}
        >
          Loading lab status…
        </div>
      )}

      {/* Error */}
      {error && (
        <div
          className="rounded-lg p-4 mb-4 border text-sm"
          style={{
            background: "var(--color-firing-bg)",
            borderColor: "var(--color-firing-border)",
            color: "var(--color-firing)",
          }}
          role="alert"
        >
          {error}
        </div>
      )}

      {actionError && (
        <div
          className="rounded-lg p-4 mb-4 border text-sm"
          style={{
            background: "var(--color-firing-bg)",
            borderColor: "var(--color-firing-border)",
            color: "var(--color-firing)",
          }}
          role="alert"
        >
          {actionError}
        </div>
      )}

      {/* Environment readiness */}
      {labStatus && (
        <>
          <section
            aria-labelledby="readiness-heading"
            className="rounded-xl border p-5 mb-5"
            style={{
              background: "var(--color-surface-1)",
              borderColor: "var(--color-border)",
            }}
          >
            <h2
              id="readiness-heading"
              className="text-xs font-medium mb-4"
              style={{ color: "var(--color-text-muted)" }}
            >
              ENVIRONMENT — {labStatus.readiness.environment.toUpperCase()}
            </h2>
            <ul className="space-y-2" aria-label="Readiness checks">
              {labStatus.readiness.checks.map((c) => (
                <li key={c.name} className="flex items-center gap-3 text-sm">
                  <span
                    className="w-2 h-2 rounded-full shrink-0"
                    style={{
                      background: c.passed
                        ? "var(--color-healthy)"
                        : "var(--color-firing)",
                    }}
                    aria-hidden="true"
                  />
                  <span style={{ color: "var(--color-text-primary)" }}>
                    {c.name}
                  </span>
                  {c.message && (
                    <span style={{ color: "var(--color-text-muted)" }}>
                      — {c.message}
                    </span>
                  )}
                </li>
              ))}
            </ul>

            {activeRun && (
              <div
                className="mt-4 pt-4 border-t"
                style={{ borderColor: "var(--color-border-subtle)" }}
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <StatusBadge
                      color={LabStatusColor(activeRun.status)}
                      label={activeRun.status.replace(/_/g, " ")}
                      pulse={activeRun.status === "observing"}
                    />
                    <span
                      className="text-xs"
                      style={{ color: "var(--color-text-muted)" }}
                    >
                      {activeRun.settings.trafficRps} RPS ·{" "}
                      {activeRun.settings.ttlSeconds}s TTL
                    </span>
                  </div>
                  <span
                    className="text-xs font-mono"
                    style={{ color: "var(--color-text-muted)" }}
                  >
                    {activeRun.id.slice(0, 8)}
                  </span>
                </div>

                <div className="mt-2 text-xs" style={{ color: "var(--color-text-muted)" }}>
                  Started{" "}
                  {new Date(activeRun.startedAt).toLocaleTimeString()} · Expires{" "}
                  {new Date(activeRun.expiresAt).toLocaleTimeString()}
                </div>
              </div>
            )}
          </section>

          {/* Controls */}
          <section aria-labelledby="controls-heading">
            <h2
              id="controls-heading"
              className="text-xs font-medium mb-4"
              style={{ color: "var(--color-text-muted)" }}
            >
              FAULT CONTROLS
            </h2>

            <div className="grid sm:grid-cols-2 gap-4 mb-5">
              {[
                {
                  id: "scenario_a" as const,
                  title: "Client Timeout Regression",
                  description:
                    "Deploys checkout revision with payment deadline reduced from 800 ms to 100 ms. Payment continues at ~300 ms.",
                  impact: "5xx errors · client deadline exceeded",
                  expected: "Scenario A investigation",
                },
                {
                  id: "scenario_b" as const,
                  title: "Downstream Dependency Degradation",
                  description:
                    "Increases payment service processing latency to ~1500 ms. Checkout revision and timeout are unchanged.",
                  impact: "5xx errors · payment latency spike",
                  expected: "Scenario B investigation",
                },
              ].map((s) => (
                <div
                  key={s.id}
                  className="rounded-xl border p-5"
                  style={{
                    background: "var(--color-surface-1)",
                    borderColor: "var(--color-border)",
                  }}
                >
                  <h3
                    className="font-medium mb-2"
                    style={{ color: "var(--color-text-primary)" }}
                  >
                    {s.title}
                  </h3>
                  <p
                    className="text-sm mb-3 leading-relaxed"
                    style={{ color: "var(--color-text-secondary)" }}
                  >
                    {s.description}
                  </p>
                  <div className="text-xs mb-4 space-y-1">
                    <div>
                      <span style={{ color: "var(--color-text-muted)" }}>
                        Impact:{" "}
                      </span>
                      <span style={{ color: "var(--color-firing)" }}>
                        {s.impact}
                      </span>
                    </div>
                    <div>
                      <span style={{ color: "var(--color-text-muted)" }}>
                        Expected:{" "}
                      </span>
                      <span style={{ color: "var(--color-ai)" }}>
                        {s.expected}
                      </span>
                    </div>
                  </div>
                  <button
                    onClick={() => handleStart(s.id)}
                    disabled={
                      !!isRunning || !!isResetting || actionLoading
                    }
                    className="w-full px-3 py-2 rounded text-sm font-medium transition-opacity disabled:opacity-40"
                    style={{
                      background: "var(--color-ai-bg)",
                      border: "1px solid var(--color-ai-border)",
                      color: "var(--color-ai)",
                      cursor: isRunning || isResetting || actionLoading ? "not-allowed" : "pointer",
                    }}
                    aria-busy={actionLoading}
                  >
                    {actionLoading ? "Starting…" : "Start run"}
                  </button>
                </div>
              ))}
            </div>

            {/* Reset */}
            {activeRun && (
              <div
                className="rounded-xl border p-4 flex items-center justify-between"
                style={{
                  background: "var(--color-surface-1)",
                  borderColor: "var(--color-border)",
                }}
              >
                <div>
                  <p
                    className="text-sm font-medium"
                    style={{ color: "var(--color-text-primary)" }}
                  >
                    Active run
                  </p>
                  <p
                    className="text-xs"
                    style={{ color: "var(--color-text-muted)" }}
                  >
                    Stop traffic and restore baseline before starting next scenario
                  </p>
                </div>
                <button
                  onClick={handleReset}
                  disabled={isResetting || actionLoading}
                  className="px-4 py-2 rounded text-sm font-medium transition-opacity disabled:opacity-40"
                  style={{
                    background: "var(--color-warning-bg)",
                    border: "1px solid var(--color-warning-border)",
                    color: "var(--color-warning)",
                    cursor: isResetting || actionLoading ? "not-allowed" : "pointer",
                  }}
                  aria-busy={actionLoading}
                >
                  {isResetting ? "Resetting…" : "Reset environment"}
                </button>
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
