import type { EvidenceItem, InvestigationAnalysis } from "@/lib/api";
import { EvidenceChip } from "./EvidenceChip";

/** The model's evidence-cited reasoning: what happened when, and which other causes it excluded and why */
export function AnalysisPanel({ analysis, byId }: { analysis: InvestigationAnalysis; byId: Map<string, EvidenceItem> }) {
  const timeline = analysis.timeline ?? [];
  const ruledOut = analysis.ruledOut ?? [];
  if (timeline.length === 0 && ruledOut.length === 0) return null;
  return (
    <section aria-labelledby="analysis-heading" className="rounded-xl p-5 stitched" style={{ background: "var(--color-surface-1)" }}>
      <h2 id="analysis-heading" className="text-sm font-semibold mb-1" style={{ color: "var(--color-text-primary)" }}>
        How the AI reached it
      </h2>
      <p className="text-xs mb-4" style={{ color: "var(--color-text-muted)" }}>
        Every step cites evidence collected for this incident. Citations to anything else are rejected before this page sees them.
      </p>
      {timeline.length > 0 && (
        <>
          <h3 className="text-xs font-medium mb-2" style={{ color: "var(--color-text-secondary)" }}>What happened, in order</h3>
          <ol className="relative mb-5 ml-2 border-l" style={{ borderColor: "var(--color-stitch)", borderStyle: "dashed" }}>
            {timeline.map((t, i) => (
              <li key={i} className="pl-4 pb-3 relative">
                <span className="absolute -left-[5px] top-1.5 w-2 h-2 rounded-full" style={{ background: "var(--color-ai)" }} aria-hidden="true" />
                {t.at && <span className="text-xs font-mono mr-2" style={{ color: "var(--color-text-muted)" }}>{t.at}</span>}
                <span className="text-sm" style={{ color: "var(--color-text-primary)" }}>{t.event}</span>
                {t.evidenceIds.length > 0 && (
                  <div className="flex flex-wrap gap-1 mt-1">
                    {t.evidenceIds.map((id) => <EvidenceChip key={id} id={id} byId={byId} />)}
                  </div>
                )}
              </li>
            ))}
          </ol>
        </>
      )}
      {ruledOut.length > 0 && (
        <>
          <h3 className="text-xs font-medium mb-2" style={{ color: "var(--color-text-secondary)" }}>Other causes it checked</h3>
          <ul className="space-y-3">
            {ruledOut.map((r, i) => (
              <li key={i} className="rounded-lg p-3" style={{ background: "var(--color-surface-2)" }}>
                <p className="text-sm font-medium" style={{ color: "var(--color-text-primary)" }}>{r.cause}</p>
                <p className="text-xs mt-1" style={{ color: "var(--color-text-secondary)" }}>{r.reason}</p>
                {r.evidenceIds.length > 0 && (
                  <div className="flex flex-wrap gap-1 mt-2">
                    {r.evidenceIds.map((id) => <EvidenceChip key={id} id={id} byId={byId} />)}
                  </div>
                )}
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
