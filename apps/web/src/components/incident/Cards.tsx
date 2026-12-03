import type { EvidenceItem, HypothesisItem } from "@/lib/api";
import { EvidenceChip } from "./EvidenceChip";
import { KIND_TITLES } from "./evidenceLabel";

export function formatTs(ts: string): string {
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

export function HypothesisCard({ h, rank, byId }: { h: HypothesisItem; rank: number; byId: Map<string, EvidenceItem> }) {
  const confidenceColor =
    h.confidence === "high" ? "var(--color-life)" : h.confidence === "medium" ? "var(--color-warning)" : "var(--color-text-muted)";
  return (
    <div
      className="rounded-xl p-5 border"
      style={{
        background: rank === 0 ? "linear-gradient(180deg, rgba(107,70,193,0.12), var(--color-surface-2) 60%)" : "var(--color-surface-2)",
        borderColor: rank === 0 ? "var(--color-ai-border)" : "var(--color-border)",
      }}
    >
      <div className="flex items-center justify-between gap-3 mb-3">
        <div className="flex items-center gap-2">
          <span className="text-xs px-2 py-0.5 rounded font-medium" style={{ background: "var(--color-ai-bg)", border: "1px solid var(--color-ai-border)", color: "var(--color-ai)" }}>
            {rank === 0 ? "Most likely cause" : `Alternative #${rank + 1}`}
          </span>
          <span className="text-xs font-medium" style={{ color: confidenceColor }}>{h.confidence} confidence</span>
        </div>
      </div>
      <p className={rank === 0 ? "text-base leading-relaxed" : "text-sm"} style={{ color: "var(--color-text-primary)" }}>
        {h.summary}
      </p>
      {h.supportingEvidenceIds.length > 0 && (
        <div className="mt-4">
          <p className="text-xs font-medium" style={{ color: "var(--color-life)" }}>Backed by</p>
          <div className="flex flex-wrap gap-1 mt-1">
            {h.supportingEvidenceIds.map((id) => <EvidenceChip key={id} id={id} byId={byId} tone="support" />)}
          </div>
        </div>
      )}
      {h.contradictingEvidenceIds.length > 0 && (
        <div className="mt-3">
          <p className="text-xs font-medium" style={{ color: "var(--color-firing)" }}>Points against it</p>
          <div className="flex flex-wrap gap-1 mt-1">
            {h.contradictingEvidenceIds.map((id) => <EvidenceChip key={id} id={id} byId={byId} tone="contradict" />)}
          </div>
        </div>
      )}
      {(h.alternatives.length > 0 || h.validationPlan.length > 0) && (
        <div className="grid sm:grid-cols-2 gap-4 mt-4">
          {h.alternatives.length > 0 && (
            <div>
              <p className="text-xs font-medium mb-1" style={{ color: "var(--color-text-muted)" }}>Still possible</p>
              <ul className="space-y-1">
                {h.alternatives.map((alt, i) => (
                  <li key={i} className="text-xs" style={{ color: "var(--color-text-secondary)" }}>· {alt}</li>
                ))}
              </ul>
            </div>
          )}
          {h.validationPlan.length > 0 && (
            <div>
              <p className="text-xs font-medium mb-1" style={{ color: "var(--color-text-muted)" }}>How to confirm</p>
              <ul className="space-y-1">
                {h.validationPlan.map((v, i) => (
                  <li key={i} className="text-xs" style={{ color: "var(--color-text-secondary)" }}>· {v}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export function EvidenceGroups({ evidence }: { evidence: EvidenceItem[] }) {
  const order = ["metric", "log", "trace", "deployment", "gap"];
  const kinds = [...new Set(evidence.map((e) => e.kind))].sort((a, b) => order.indexOf(a) - order.indexOf(b));
  return (
    <div className="space-y-2">
      {kinds.map((kind) => {
        const items = evidence.filter((e) => e.kind === kind);
        return (
          <details key={kind} className="rounded-xl border group" style={{ background: "var(--color-surface-1)", borderColor: "var(--color-border)" }}>
            <summary className="flex items-center justify-between px-4 py-3 text-sm list-none" style={{ color: "var(--color-text-primary)" }}>
              <span>{KIND_TITLES[kind] ?? kind}</span>
              <span className="text-xs" style={{ color: "var(--color-text-muted)" }}>
                {items.length} item{items.length === 1 ? "" : "s"} <span aria-hidden="true" className="inline-block transition-transform group-open:rotate-90">›</span>
              </span>
            </summary>
            <div className="space-y-3 px-3 pb-3">
              {items.map((ev) => <EvidenceCard key={ev.id} ev={ev} />)}
            </div>
          </details>
        );
      })}
    </div>
  );
}

