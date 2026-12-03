/**
 * Bounded data excerpts for the model prompt.
 *
 * Summaries alone make the model trust our arithmetic. Excerpts let it check the
 * numbers itself: a downsampled metric series, the most telling log lines and the
 * slowest or failing trace spans. Everything is size-capped and secret-masked, and
 * still goes inside the untrusted-evidence markers of the prompt.
 */

const MAX_EXCERPT_CHARS = 900;

/** Mask values that look like credentials before they reach a model provider */
export function maskSecrets(text: string): string {
  return text
    .replace(/(bearer\s+)[A-Za-z0-9._~+/=-]{8,}/gi, "$1[masked]")
    .replace(/\b(password|passwd|secret|token|api[_-]?key|authorization)(["']?\s*[:=]\s*["']?)[^\s"',;]+/gi, "$1$2[masked]")
    .replace(/\b(gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|sk-[A-Za-z0-9_-]{20,}|AKIA[0-9A-Z]{16})\b/g, "[masked]")
    .replace(/\b[A-Fa-f0-9]{48,}\b/g, "[masked-hex]");
}

function cap(text: string): string {
  return text.length > MAX_EXCERPT_CHARS ? `${text.slice(0, MAX_EXCERPT_CHARS - 1)}…` : text;
}

function fmt(n: number): string {
  if (!Number.isFinite(n)) return "NaN";
  return Number(n.toPrecision(3)).toString();
}

interface MetricSeries {
  labels?: Record<string, string>;
  values?: Array<[number, string]>;
}
interface LogLineLike {
  timestamp?: string;
  level?: string;
  message?: string;
}
interface SpanLike {
  operationName?: string;
  serviceName?: string;
  durationMs?: number;
  status?: string;
  attributes?: Record<string, string>;
}

/** Up to 3 series, each downsampled to at most 8 points, as offsets from the window start */
function metricExcerpt(series: MetricSeries[]): string {
  const lines: string[] = [];
  for (const s of series.slice(0, 3)) {
    const values = (s.values ?? []).filter(([, v]) => Number.isFinite(Number(v)));
    if (values.length === 0) continue;
    const t0 = values[0]![0];
    const step = Math.max(1, Math.ceil(values.length / 8));
    const points = values
      .filter((_, i) => i % step === 0 || i === values.length - 1)
      .map(([t, v]) => `+${Math.round(t - t0)}s=${fmt(Number(v))}`);
    const labels = Object.entries(s.labels ?? {})
      .filter(([k]) => !k.startsWith("__") && k !== "job" && k !== "instance")
      .map(([k, v]) => `${k}=${v}`)
      .join(",");
    lines.push(`${labels ? `{${labels}} ` : ""}${points.join(" ")}`);
  }
  return lines.join("\n");
}

/** Errors and warnings first, then other lines; distinct messages only; 8 lines */
function logExcerpt(lines: LogLineLike[]): string {
  const rank = (l: LogLineLike) => (/error|fatal/i.test(l.level ?? "") ? 0 : /warn/i.test(l.level ?? "") ? 1 : 2);
  const seen = new Set<string>();
  const picked: string[] = [];
  for (const l of [...lines].sort((a, b) => rank(a) - rank(b))) {
    const msg = (l.message ?? "").replace(/\s+/g, " ").trim();
    const key = msg.replace(/\d+/g, "#");
    if (!msg || seen.has(key)) continue;
    seen.add(key);
    const time = (l.timestamp ?? "").slice(11, 19);
    picked.push(`${time} ${l.level ?? "?"} ${msg.slice(0, 160)}`);
    if (picked.length === 8) break;
  }
  return picked.join("\n");
}

/** Failing spans first, then the slowest; 6 spans */
function traceExcerpt(spans: SpanLike[]): string {
  return [...spans]
    .sort((a, b) => Number(b.status === "error") - Number(a.status === "error") || (b.durationMs ?? 0) - (a.durationMs ?? 0))
    .slice(0, 6)
    .map((s) => {
      const code = s.attributes?.["http.status_code"] ?? s.attributes?.["http.response.status_code"];
      return `${s.serviceName ?? "?"} ${s.operationName ?? "?"} ${fmt(s.durationMs ?? NaN)}ms ${s.status ?? "unset"}${code ? ` http=${code}` : ""}`;
    })
    .join("\n");
}

/** A short, masked data excerpt for one evidence item, or undefined when there is nothing to add */
export function evidenceExcerpt(kind: string, content: unknown): string | undefined {
  if (!content) return undefined;
  let text = "";
  if (kind === "metric" && Array.isArray(content)) text = metricExcerpt(content as MetricSeries[]);
  else if (kind === "log") text = logExcerpt(((content as { lines?: LogLineLike[] }).lines ?? []) as LogLineLike[]);
  else if (kind === "trace") text = traceExcerpt(((content as { spans?: SpanLike[] }).spans ?? []) as SpanLike[]);
  text = text.trim();
  return text ? cap(maskSecrets(text)) : undefined;
}
