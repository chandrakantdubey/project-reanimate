import type { EvidenceItem } from "@/lib/api";
import { evidenceLabel } from "./evidenceLabel";

/** A citation that jumps to (and opens) the cited evidence card */
export function EvidenceChip({ id, byId, tone = "neutral" }: { id: string; byId: Map<string, EvidenceItem>; tone?: "support" | "contradict" | "neutral" }) {
  const ev = byId.get(id);
  const color = tone === "support" ? "var(--color-life)" : tone === "contradict" ? "var(--color-firing)" : "var(--color-text-mono)";
  return (
    <a
      href={`#ev-${id}`}
      className="text-xs px-1.5 py-0.5 rounded font-mono hover:underline"
      style={{ background: "var(--color-surface-3)", color }}
      title={ev ? ev.summary : id}
    >
      {ev ? evidenceLabel(ev) : id.slice(0, 8)}
    </a>
  );
}
