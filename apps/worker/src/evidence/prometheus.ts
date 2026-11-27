import { createHash } from "crypto";

export interface MetricSample {
  metricName: string;
  labels: Record<string, string>;
  values: Array<[number, string]>; // [unix_ts, value]
}

export interface PrometheusEvidence {
  kind: "metric";
  source: "prometheus";
  reference: { metricName: string; query: string };
  summary: string;
  content: MetricSample[];
  timeRangeStart: string;
  timeRangeEnd: string;
  sha256: string;
  redacted: boolean;
}

export interface PrometheusGap {
  kind: "gap";
  source: "prometheus";
  reference: { query: string };
  summary: string;
  gapReason: string;
  sha256: string;
  redacted: boolean;
}

/** Maximum data points per metric to stay within evidence size limits */
const MAX_SAMPLES_PER_METRIC = 100;
const MAX_METRICS = 10;

/** Bounded Prometheus range query */
export async function collectPrometheusEvidence(
  prometheusUrl: string,
  service: string,
  environment: string,
  alertStartTime: string,
  timeoutMs = 5000
): Promise<(PrometheusEvidence | PrometheusGap)[]> {
  const alertStart = new Date(alertStartTime);
  const start = new Date(alertStart.getTime() - 15 * 60 * 1000); // 15 min before
  const end = new Date(alertStart.getTime() + 5 * 60 * 1000);   // 5 min after

  const queries = [
    {
      name: `${service}_request_rate_5xx`,
      query: `rate(http_server_request_duration_seconds_count{service="${service}",code=~"5.."}[1m])`,
    },
    {
      name: `${service}_request_rate_total`,
      query: `rate(http_server_request_duration_seconds_count{service="${service}"}[1m])`,
    },
    {
      name: `${service}_p95_latency`,
      query: `histogram_quantile(0.95, sum by (le) (rate(http_server_request_duration_seconds_bucket{service="${service}"}[2m])))`,
    },
    {
      name: `payment_p95_processing`,
      query: `histogram_quantile(0.95, sum by (le) (rate(payment_processing_duration_seconds_bucket[2m])))`,
    },
    {
      name: `${service}_deadline_exceeded_rate`,
      query: `rate(checkout_payment_deadline_exceeded_total[1m])`,
    },
  ];

  const results: (PrometheusEvidence | PrometheusGap)[] = [];
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  for (const q of queries.slice(0, MAX_METRICS)) {
    try {
      const url = new URL(`${prometheusUrl}/api/v1/query_range`);
      url.searchParams.set("query", q.query);
      url.searchParams.set("start", (start.getTime() / 1000).toFixed(3));
      url.searchParams.set("end", (end.getTime() / 1000).toFixed(3));
      url.searchParams.set("step", "30");

      const response = await fetch(url.toString(), {
        signal: controller.signal,
        headers: { Accept: "application/json" },
      });

      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }

      const data = (await response.json()) as {
        status: string;
        data: { resultType: string; result: Array<{ metric: Record<string, string>; values: Array<[number, string]> }> };
      };

      if (data.status !== "success" || !data.data.result.length) {
        continue; // No data for this query — not an error, metric may not exist yet
      }

      const samples: MetricSample[] = data.data.result.map((series) => ({
        metricName: q.name,
        labels: series.metric,
        values: series.values.slice(-MAX_SAMPLES_PER_METRIC),
      }));

      const contentStr = JSON.stringify(samples);
      const hash = createHash("sha256").update(contentStr).digest("hex");

      results.push({
        kind: "metric",
        source: "prometheus",
        reference: { metricName: q.name, query: q.query },
        summary: `${q.name}: ${samples.length} series, ${samples.reduce((n, s) => n + s.values.length, 0)} data points`,
        content: samples,
        timeRangeStart: start.toISOString(),
        timeRangeEnd: end.toISOString(),
        sha256: hash,
        redacted: false,
      });
    } catch (err) {
      const isAbort = err instanceof Error && err.name === "AbortError";
      const reason = isAbort
        ? "Prometheus query timed out"
        : `Prometheus unavailable: ${err instanceof Error ? err.message : String(err)}`;

      results.push({
        kind: "gap",
        source: "prometheus",
        reference: { query: q.query },
        summary: `Prometheus evidence gap: ${q.name}`,
        gapReason: reason,
        sha256: createHash("sha256").update(reason).digest("hex"),
        redacted: false,
      });

      if (isAbort) break; // Don't retry if we timed out globally
    }
  }

  clearTimeout(timer);
  return results;
}
