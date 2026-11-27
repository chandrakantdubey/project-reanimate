import { createHash } from "crypto";

export interface TraceSpan {
  spanId: string;
  parentSpanId: string | undefined;
  operationName: string;
  serviceName: string;
  startTime: string;
  durationMs: number;
  status: "ok" | "error" | "unset";
  attributes: Record<string, string> | undefined;
}

export interface TempoEvidence {
  kind: "trace";
  source: "tempo";
  reference: { traceId: string; service: string };
  summary: string;
  content: { traceId: string; spans: TraceSpan[] };
  sha256: string;
  redacted: boolean;
}

export interface TempoGap {
  kind: "gap";
  source: "tempo";
  reference: { query: string };
  summary: string;
  gapReason: string;
  sha256: string;
  redacted: boolean;
}

/** Search Tempo for 5xx error traces in a service within the alert window */
export async function collectTempoEvidence(
  tempoUrl: string,
  service: string,
  alertStartTime: string,
  timeoutMs = 5000
): Promise<(TempoEvidence | TempoGap)[]> {
  const alertStart = new Date(alertStartTime);
  const start = new Date(alertStart.getTime() - 10 * 60 * 1000);
  const end = new Date(alertStart.getTime() + 5 * 60 * 1000);

  // Use Tempo's TraceQL search API
  const url = new URL(`${tempoUrl}/api/search`);
  url.searchParams.set(
    "q",
    `{resource.service.name="${service}" && status=error}`
  );
  url.searchParams.set("start", String(Math.floor(start.getTime() / 1000)));
  url.searchParams.set("end", String(Math.floor(end.getTime() / 1000)));
  url.searchParams.set("limit", "10");

  let traceIds: string[] = [];
  try {
    const response = await fetch(url.toString(), {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(timeoutMs),
    });

    if (!response.ok) {
      throw new Error(`Tempo search HTTP ${response.status}`);
    }

    const data = (await response.json()) as {
      traces?: Array<{ traceID: string; rootServiceName: string; rootTraceName: string }>;
    };

    traceIds = (data.traces ?? []).slice(0, 5).map((t) => t.traceID);
  } catch (err) {
    const isAbort = err instanceof Error && err.name === "AbortError";
    const reason = isAbort
      ? "Tempo search timed out"
      : `Tempo unavailable: ${err instanceof Error ? err.message : String(err)}`;

    return [
      {
        kind: "gap",
        source: "tempo",
        reference: { query: `service=${service} errors` },
        summary: `Tempo evidence gap: ${service}`,
        gapReason: reason,
        sha256: createHash("sha256").update(reason).digest("hex"),
        redacted: false,
      },
    ];
  }

  if (traceIds.length === 0) {
    return [];
  }

  // Fetch spans for each trace (bounded at 200 total)
  const results: TempoEvidence[] = [];

  for (const traceId of traceIds) {
    try {
      const traceUrl = `${tempoUrl}/api/traces/${traceId}`;
      const res = await fetch(traceUrl, {
        headers: { Accept: "application/json" },
        signal: AbortSignal.timeout(timeoutMs),
      });

      if (!res.ok) continue;

      const traceData = (await res.json()) as {
        batches?: Array<{
          resource?: { attributes?: Array<{ key: string; value: { stringValue?: string } }> };
          scopeSpans?: Array<{
            spans: Array<{
              spanId: string;
              parentSpanId?: string;
              name: string;
              startTimeUnixNano: string;
              endTimeUnixNano: string;
              status?: { code?: number };
              attributes?: Array<{ key: string; value: { stringValue?: string; intValue?: string } }>;
            }>;
          }>;
        }>;
      };

      const spans: TraceSpan[] = [];
      for (const batch of traceData.batches ?? []) {
        const resourceService =
          batch.resource?.attributes
            ?.find((a) => a.key === "service.name")
            ?.value?.stringValue ?? service;

        for (const scopeSpan of batch.scopeSpans ?? []) {
          for (const span of (scopeSpan.spans ?? []).slice(0, 200)) {
            const startMs =
              Math.floor(Number(span.startTimeUnixNano) / 1_000_000);
            const endMs =
              Math.floor(Number(span.endTimeUnixNano) / 1_000_000);
            const statusCode = span.status?.code ?? 0;
            const status: TraceSpan["status"] =
              statusCode === 2 ? "error" : statusCode === 1 ? "ok" : "unset";

            const attrs: Record<string, string> = {};
            for (const a of span.attributes ?? []) {
              attrs[a.key] =
                a.value.stringValue ?? a.value.intValue ?? "";
            }

            spans.push({
              spanId: span.spanId,
              parentSpanId: span.parentSpanId || undefined,
              operationName: span.name,
              serviceName: resourceService,
              startTime: new Date(startMs).toISOString(),
              durationMs: endMs - startMs,
              status,
              attributes: Object.keys(attrs).length > 0 ? attrs : undefined,
            });
          }
        }
      }

      if (spans.length === 0) continue;

      const errorCount = spans.filter((s) => s.status === "error").length;
      const contentStr = JSON.stringify({ traceId, spans });
      const hash = createHash("sha256").update(contentStr).digest("hex");

      results.push({
        kind: "trace",
        source: "tempo",
        reference: { traceId, service },
        summary: `Trace ${traceId.slice(0, 8)}…: ${spans.length} spans, ${errorCount} errors, service=${service}`,
        content: { traceId, spans: spans.slice(0, 200) },
        sha256: hash,
        redacted: false,
      });
    } catch {
      // Skip individual trace fetch failures — they become absent from evidence
    }
  }

  return results;
}
