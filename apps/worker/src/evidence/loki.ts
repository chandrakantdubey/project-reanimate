import { createHash } from "crypto";

export interface LogLine {
  timestamp: string;
  level: string | undefined;
  message: string;
  labels: Record<string, string> | undefined;
}

export interface LokiEvidence {
  kind: "log";
  source: "loki";
  reference: { query: string; service: string };
  summary: string;
  content: { lines: LogLine[] };
  timeRangeStart: string;
  timeRangeEnd: string;
  sha256: string;
  redacted: boolean;
  redactionNote: string | undefined;
}

export interface LokiGap {
  kind: "gap";
  source: "loki";
  reference: { query: string };
  summary: string;
  gapReason: string;
  sha256: string;
  redacted: boolean;
}

/** Dangerous strings that might attempt prompt injection via log content */
const INJECTION_PATTERNS = [
  /ignore\s+(prior|previous|all)\s+instructions/i,
  /system\s+prompt/i,
  /\[INST\]/i,
  /<\|im_start\|>/i,
  /you\s+are\s+(now\s+)?(an?|the)\s+AI/i,
];

/** Redact potential prompt injection attempts from log lines (treat as data) */
function redactInjection(message: string): { message: string; redacted: boolean } {
  for (const pattern of INJECTION_PATTERNS) {
    if (pattern.test(message)) {
      return {
        message: `[REDACTED: potential injection pattern detected in log content]`,
        redacted: true,
      };
    }
  }
  return { message, redacted: false };
}

/** Structured fields worth surfacing in the summary (generic HTTP/client fields) */
const SUMMARY_FIELDS = ["status", "error", "deadline_ms", "payment_call_ms", "processing_ms", "latency_ms", "approved"];

/** Group lines by message (fields included) and report the most frequent ones */
function summarizeLines(service: string, lines: LogLine[]): string {
  const counts = new Map<string, number>();
  for (const l of lines) counts.set(l.message, (counts.get(l.message) ?? 0) + 1);
  const top = [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 4)
    .map(([m, n]) => `${n}x "${m.slice(0, 140)}"`)
    .join("; ");
  return `${lines.length} log lines from ${service}: ${top}`.slice(0, 500);
}

export async function collectLokiEvidence(
  lokiUrl: string,
  service: string,
  environment: string,
  alertStartTime: string,
  timeoutMs = 5000
): Promise<(LokiEvidence | LokiGap)[]> {
  const alertStart = new Date(alertStartTime);
  const start = new Date(alertStart.getTime() - 10 * 60 * 1000); // 10 min before
  const end = new Date(alertStart.getTime() + 5 * 60 * 1000);   // 5 min after

  const query = `{service="${service}",environment="${environment}"}`;

  const url = new URL(`${lokiUrl}/loki/api/v1/query_range`);
  url.searchParams.set("query", query);
  url.searchParams.set("start", String(start.getTime() * 1_000_000)); // nanoseconds
  url.searchParams.set("end", String(end.getTime() * 1_000_000));
  url.searchParams.set("limit", "400");
  url.searchParams.set("direction", "backward");

  try {
    const response = await fetch(url.toString(), {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(timeoutMs),
    });

    if (!response.ok) {
      throw new Error(`Loki HTTP ${response.status}`);
    }

    const data = (await response.json()) as {
      status: string;
      data: {
        resultType: string;
        result: Array<{
          stream: Record<string, string>;
          values: Array<[string, string]>; // [nanosecond ts, log line]
        }>;
      };
    };

    if (data.status !== "success") {
      throw new Error(`Loki status: ${data.status}`);
    }

    const lines: LogLine[] = [];
    let hadInjection = false;

    for (const stream of data.data.result) {
      for (const [nanoTs, rawMessage] of stream.values.slice(0, 400)) {
        const tsMs = Math.floor(Number(nanoTs) / 1_000_000);
        const ts = new Date(tsMs).toISOString();

        // Parse JSON log if possible
        let message = rawMessage;
        let level: string | undefined;
        try {
          const parsed = JSON.parse(rawMessage) as Record<string, unknown>;
          message = String(parsed["msg"] ?? parsed["message"] ?? rawMessage);
          level = String(parsed["level"] ?? parsed["severity"] ?? "");
          const fields = SUMMARY_FIELDS.filter((f) => parsed[f] !== undefined)
            .map((f) => `${f}=${String(parsed[f]).slice(0, 60)}`)
            .join(" ");
          if (fields) message = `${message} [${fields}]`;
        } catch {
          // Plain text log — use as-is
        }

        // Redact prompt injection attempts (treat log content as untrusted data)
        const sanitized = redactInjection(message);
        if (sanitized.redacted) hadInjection = true;

        lines.push({
          timestamp: ts,
          level: level || undefined,
          message: sanitized.message,
          labels: stream.stream,
        });
      }
    }

    if (lines.length === 0) {
      // No logs found — not necessarily an error, service may not emit logs to Loki yet
      return [];
    }

    const contentStr = JSON.stringify(lines);
    const hash = createHash("sha256").update(contentStr).digest("hex");

    return [
      {
        kind: "log",
        source: "loki",
        reference: { query, service },
        summary: summarizeLines(service, lines),
        content: { lines: lines.slice(0, 400) },
        timeRangeStart: start.toISOString(),
        timeRangeEnd: end.toISOString(),
        sha256: hash,
        redacted: hadInjection,
        redactionNote: hadInjection
          ? "One or more log lines contained potential injection patterns and were redacted. Log content is treated as untrusted data."
          : undefined,
      },
    ];
  } catch (err) {
    const isAbort = err instanceof Error && err.name === "AbortError";
    const reason = isAbort
      ? "Loki query timed out"
      : `Loki unavailable: ${err instanceof Error ? err.message : String(err)}`;

    return [
      {
        kind: "gap",
        source: "loki",
        reference: { query },
        summary: `Loki evidence gap: ${service}`,
        gapReason: reason,
        sha256: createHash("sha256").update(reason).digest("hex"),
        redacted: false,
      },
    ];
  }
}
