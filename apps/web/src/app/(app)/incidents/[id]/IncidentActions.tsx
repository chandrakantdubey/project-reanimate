"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { startInvestigation, requestRemediation } from "@/lib/api";
import { randomUUID } from "@/lib/uuid";

interface Props {
  incidentId: string;
  investigationId: string | null;
  investigationState: string | null;
  proposals: Array<{ id: string; state: string; staleReason: string | null }>;
  withheldReason: string | null;
}

const ACTIVE = new Set(["queued", "collecting", "analyzing"]);

export function IncidentActions({ incidentId, investigationId, investigationState, proposals, withheldReason }: Props) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [live, setLive] = useState(false);

  // Live updates: the API streams incident_events (resumable via Last-Event-ID);
  // every new event refreshes the server-rendered page.
  useEffect(() => {
    const source = new EventSource(`/api/reanimate/incidents/${incidentId}/events`);
    source.onopen = () => setLive(true);
    source.addEventListener("incident.event", () => router.refresh());
    source.onerror = () => setLive(false);
    return () => source.close();
  }, [incidentId, router]);

  // Fallback when a proxy holds the event stream back: poll while work is in progress
  const working = (investigationState !== null && ACTIVE.has(investigationState)) || proposals.some((p) => ["patch_proposed", "verifying", "pr_pending"].includes(p.state));
  useEffect(() => {
    if (!working) return;
    const t = setInterval(() => router.refresh(), 5000);
    return () => clearInterval(t);
  }, [working, router]);
  async function run(fn: () => Promise<unknown>) {
    setBusy(true);
    setError(null);
    try {
      await fn();
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message.replace(/^API \d+ on [^:]+: /, "") : "Request failed");
    } finally {
      setBusy(false);
    }
  }

  const canInvestigate = !investigationState || investigationState === "failed" || investigationState === "insufficient_evidence";
  const canPropose =
    investigationState === "hypothesis_ready" &&
    investigationId !== null &&
    !proposals.some((p) => !["rejected", "stale", "validation_failed"].includes(p.state));

  return (
    <section aria-labelledby="actions-heading" className="mt-4">
      <h3 id="actions-heading" className="text-xs font-medium mb-2" style={{ color: "var(--color-text-muted)" }}>
        ACTIONS
      </h3>
      <div className="rounded-xl border p-4 space-y-3" style={{ background: "var(--color-surface-1)", borderColor: "var(--color-border)" }}>
        <p className="text-xs flex items-center gap-2" style={{ color: "var(--color-text-muted)" }} aria-live="polite">
          <span
            className="w-1.5 h-1.5 rounded-full"
            style={{ background: live ? "var(--color-healthy)" : "var(--color-text-muted)" }}
            aria-hidden="true"
          />
          {live ? "Live updates on" : "Live updates off (refresh to update)"}
          {investigationState && ACTIVE.has(investigationState) && " · investigation running"}
        </p>

        {error && (
          <p role="alert" className="text-xs p-2 rounded" style={{ background: "var(--color-firing-bg)", border: "1px solid var(--color-firing-border)", color: "var(--color-firing)" }}>
            {error}
          </p>
        )}

        {canInvestigate && (
          <button
            type="button"
            disabled={busy}
            onClick={() => run(() => startInvestigation(incidentId, randomUUID()))}
            className="w-full px-4 py-2 rounded text-sm font-medium disabled:opacity-40"
            style={{ background: "var(--color-ai-bg)", border: "1px solid var(--color-ai-border)", color: "var(--color-ai)" }}
          >
            {investigationState ? "Re-run investigation" : "Start investigation"}
          </button>
        )}

        {canPropose && investigationId && (
          <button
            type="button"
            disabled={busy}
            onClick={() => run(() => requestRemediation(investigationId))}
            className="w-full px-4 py-2 rounded text-sm font-medium disabled:opacity-40"
            style={{ background: "var(--color-info-bg)", border: "1px solid var(--color-info-border)", color: "var(--color-info)" }}
          >
            Request a verified fix
          </button>
        )}

        {withheldReason && (
          <p className="text-xs p-2 rounded" style={{ background: "var(--color-warning-bg)", border: "1px solid var(--color-warning-border)", color: "var(--color-warning)" }}>
            Remediation withheld: {withheldReason}
          </p>
        )}

        {proposals[0] && (
          <Link
            href={`/incidents/${incidentId}/proposals/${proposals[0].id}`}
            className="block w-full text-center px-4 py-2 rounded text-sm font-medium"
            style={{ background: "var(--color-life-bg)", border: "1px solid var(--color-life-border)", color: "var(--color-life)" }}
          >
            Open the proposed fix →
          </Link>
        )}
        {proposals.length > 1 && (
          <ul className="space-y-1" aria-label="Remediation proposals">
            {proposals.map((p) => (
              <li key={p.id} className="text-sm flex items-center justify-between gap-2">
                <Link href={`/incidents/${incidentId}/proposals/${p.id}`} className="underline" style={{ color: "var(--color-text-primary)" }}>
                  Proposal {p.id.slice(0, 8)}
                </Link>
                <span className="text-xs font-mono" style={{ color: "var(--color-text-muted)" }}>
                  {p.state.replace(/_/g, " ")}
                </span>
              </li>
            ))}
          </ul>
        )}

        <p className="text-xs" style={{ color: "var(--color-text-muted)" }}>
          A fix is only proposed when the evidence shows a configuration regression in this service. It is tested in a sandbox first; approving it and opening the pull request are two separate human clicks. Nothing is merged or deployed automatically.
        </p>
      </div>
    </section>
  );
}
