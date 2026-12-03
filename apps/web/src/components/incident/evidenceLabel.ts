import type { EvidenceItem } from "@/lib/api";

/** A human label for an evidence item, used on citation chips instead of a raw UUID */
export function evidenceLabel(ev: Pick<EvidenceItem, "kind" | "source" | "reference">): string {
  const r = ev.reference ?? {};
  switch (ev.kind) {
    case "metric":
      return `metric · ${r["metricName"] ?? ev.source}`;
    case "log":
      return `logs · ${r["service"] ?? ev.source}`;
    case "trace":
      return `trace · ${(r["traceId"] ?? "").slice(0, 8)}`;
    case "deployment":
      return `deploy · ${(r["sha"] ?? "").slice(0, 7)}`;
    case "gap":
      return `gap · ${ev.source}`;
    default:
      return `${ev.kind} · ${ev.source}`;
  }
}

export const KIND_TITLES: Record<string, string> = {
  metric: "Metrics (Prometheus)",
  log: "Logs (Loki)",
  trace: "Traces (Tempo)",
  deployment: "Deployments and code diffs",
  gap: "Gaps: what could not be checked",
};
