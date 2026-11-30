/**
 * Minimal Loki shipper for pino: buffers JSON log lines and pushes them to
 * Loki every second. Bounded (drops oldest past 1000 lines) and never throws
 * into the request path. Labels are neutral: service + environment only.
 */
import type { DestinationStream } from "pino";

const MAX_BUFFER = 1000;

export function lokiStream(service: string, environment: string): DestinationStream {
  const url = process.env["LOKI_PUSH_URL"] ?? "http://localhost:3100/loki/api/v1/push";
  const buffer: Array<[string, string]> = [];

  const flush = async () => {
    if (buffer.length === 0) return;
    const values = buffer.splice(0, buffer.length);
    try {
      await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ streams: [{ stream: { service, environment }, values }] }),
        signal: AbortSignal.timeout(3000),
      });
    } catch {
      // Loki unavailable: logs still go to stdout; investigation records a gap
    }
  };
  setInterval(flush, 1000).unref();

  return {
    write(line: string) {
      buffer.push([`${BigInt(Date.now()) * 1_000_000n}`, line.trimEnd()]);
      if (buffer.length > MAX_BUFFER) buffer.splice(0, buffer.length - MAX_BUFFER);
    },
  };
}
