import { createServer } from "http";
import { randomUUID } from "crypto";
import pino from "pino";
import client from "prom-client";
import { context, propagation, SpanStatusCode, trace } from "@opentelemetry/api";
import { NodeSDK } from "@opentelemetry/sdk-node";
import { OTLPTraceExporter } from "@opentelemetry/exporter-trace-otlp-http";
import { OTLPMetricExporter } from "@opentelemetry/exporter-metrics-otlp-http";
import { PeriodicExportingMetricReader } from "@opentelemetry/sdk-metrics";

// ─── Configuration ─────────────────────────────────────────────────────────────

const PORT = Number(process.env["PAYMENT_PORT"] ?? 3012);
/** Server-side processing latency (ms) — configurable by lab controller */
const PAYMENT_LATENCY_MS = Number(process.env["PAYMENT_LATENCY_MS"] ?? 300);
const OTEL_ENDPOINT =
  process.env["OTEL_EXPORTER_OTLP_ENDPOINT"] ?? "http://localhost:4318";

import { lokiStream } from "./loki.js";

const logger = pino(
  { name: "payment", base: { service: "payment", environment: "demo" } },
  pino.multistream([{ stream: process.stdout }, { stream: lokiStream("payment", "demo") }])
);

// ─── Telemetry setup ───────────────────────────────────────────────────────────

const sdk = new NodeSDK({
  serviceName: "payment",
  traceExporter: new OTLPTraceExporter({ url: `${OTEL_ENDPOINT}/v1/traces` }),
  metricReaders: [
    new PeriodicExportingMetricReader({
      exporter: new OTLPMetricExporter({
        url: `${OTEL_ENDPOINT}/v1/metrics`,
      }),
      exportIntervalMillis: 5000,
    }),
  ],
});

sdk.start();

const tracer = trace.getTracer("payment", "1.0.0");

const register = new client.Registry();
client.collectDefaultMetrics({ register, prefix: "payment_" });

const paymentRequests = new client.Counter({
  name: "payment_requests_total",
  help: "Total payment requests processed",
  labelNames: ["status"] as const,
  registers: [register],
});

const paymentDuration = new client.Histogram({
  name: "payment_processing_duration_seconds",
  help: "Payment processing duration (server-side, measured even when caller times out)",
  labelNames: ["status"] as const,
  buckets: [0.05, 0.1, 0.2, 0.25, 0.3, 0.35, 0.4, 0.5, 0.8, 1.0, 1.5, 2.0, 3.0, 5.0],
  registers: [register],
});

/** Runtime-adjustable latency — lab controller updates via /internal/config */
let currentLatencyMs = PAYMENT_LATENCY_MS;

// ─── HTTP Server ─────────────────────────────────────────────────────────────

const server = createServer(async (req, res) => {
  if (req.url === "/metrics" && req.method === "GET") {
    res.writeHead(200, { "Content-Type": register.contentType });
    res.end(await register.metrics());
    return;
  }

  if (req.url === "/healthz") {
    res.writeHead(200);
    res.end(
      JSON.stringify({ status: "ok", latency_ms: currentLatencyMs })
    );
    return;
  }

  // Lab controller config endpoint (lab controller only)
  if (req.url === "/internal/config" && req.method === "POST") {
    const body = await readBody(req);
    try {
      const parsed = JSON.parse(body) as Record<string, unknown>;
      if (typeof parsed["latency_ms"] === "number") {
        currentLatencyMs = parsed["latency_ms"] as number;
        logger.info({ latency_ms: currentLatencyMs }, "latency updated");
        res.writeHead(200);
        res.end(JSON.stringify({ latency_ms: currentLatencyMs }));
        return;
      }
    } catch {
      // fall through
    }
    res.writeHead(400);
    res.end(JSON.stringify({ error: "invalid_config" }));
    return;
  }

  if (req.url === "/process" && req.method === "POST") {
    await handleProcess(req, res);
    return;
  }

  res.writeHead(404, { "Content-Type": "application/json" });
  res.end(JSON.stringify({ error: "not_found" }));
});

async function handleProcess(
  req: import("http").IncomingMessage,
  res: import("http").ServerResponse
): Promise<void> {
  const start = Date.now();
  const paymentId = randomUUID();

  // Join the caller's trace (W3C traceparent from checkout)
  const carrier: Record<string, string> = {};
  for (const [k, v] of Object.entries(req.headers)) if (typeof v === "string") carrier[k] = v;
  const parentCtx = propagation.extract(context.active(), carrier);

  let callerGone = false;
  res.on("close", () => {
    if (!res.writableEnded) callerGone = true;
  });

  return tracer.startActiveSpan(
    "POST /process",
    { attributes: { "payment.id": paymentId } },
    parentCtx,
    async (span) => {
      try {
        let orderId = "unknown";
        let amount = 0;
        try {
          const parsed = JSON.parse((await readBody(req)) || "{}") as Record<string, unknown>;
          orderId = String(parsed["order_id"] ?? "unknown");
          amount = Number(parsed["amount"] ?? 0);
        } catch {
          span.setStatus({ code: SpanStatusCode.ERROR, message: "invalid request" });
          paymentRequests.inc({ status: "400" });
          res.writeHead(400, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: "invalid_request" }));
          return;
        }

        // Synthetic processing always runs to completion, so server-side latency
        // is measured even when the caller has already given up.
        const latencyMs = currentLatencyMs;
        await sleep(latencyMs);
        const durationSec = (Date.now() - start) / 1000;
        span.setAttribute("payment.processing_ms", latencyMs);

        if (callerGone) {
          paymentRequests.inc({ status: "499" });
          paymentDuration.observe({ status: "499" }, durationSec);
          span.setAttribute("payment.caller_disconnected", true);
          span.setStatus({ code: SpanStatusCode.ERROR, message: "caller disconnected before response" });
          logger.warn(
            { payment_id: paymentId, order_id: orderId, processing_ms: latencyMs },
            "payment completed after caller disconnected"
          );
          return;
        }

        const approved = amount > 0; // synthetic outcome, no real gateway
        const status = approved ? "200" : "422";
        paymentRequests.inc({ status });
        paymentDuration.observe({ status }, durationSec);
        span.setStatus(approved ? { code: SpanStatusCode.OK } : { code: SpanStatusCode.ERROR, message: "declined" });
        logger.info({ payment_id: paymentId, order_id: orderId, processing_ms: latencyMs, approved }, "payment processed");

        res.writeHead(approved ? 200 : 422, { "Content-Type": "application/json" });
        res.end(JSON.stringify({
          payment_id: paymentId,
          order_id: orderId,
          status: approved ? "approved" : "declined",
          processing_ms: latencyMs,
        }));
      } finally {
        span.end();
      }
    }
  );
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function readBody(
  req: import("http").IncomingMessage
): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    let body = "";
    req.on("data", (chunk: Buffer) => {
      body += chunk.toString();
      if (body.length > 64 * 1024) {
        reject(new Error("body_too_large"));
        req.destroy();
      }
    });
    req.on("end", () => resolve(body));
    req.on("error", reject);
  });
}

server.listen(PORT, process.env["HOST"] ?? "0.0.0.0", () => {
  logger.info(
    { port: PORT, latency_ms: currentLatencyMs },
    "Payment service started"
  );
});

process.on("SIGTERM", async () => {
  await sdk.shutdown();
  server.close();
  process.exit(0);
});
