import { createServer } from "http";
import { randomUUID } from "crypto";
import pino from "pino";
import client from "prom-client";
import {
  context,
  propagation,
  SpanStatusCode,
  trace,
} from "@opentelemetry/api";
import { NodeSDK } from "@opentelemetry/sdk-node";
import { OTLPTraceExporter } from "@opentelemetry/exporter-trace-otlp-http";
import { OTLPMetricExporter } from "@opentelemetry/exporter-metrics-otlp-http";
import { PeriodicExportingMetricReader } from "@opentelemetry/sdk-metrics";

// ─── Configuration ─────────────────────────────────────────────────────────────

const PAYMENT_URL =
  process.env["PAYMENT_URL"] ?? "http://localhost:3012/process";
const PORT = Number(process.env["CHECKOUT_PORT"] ?? 3011);
/** Client deadline for payment calls (ms) — the regression target */
// Runtime value; the lab controller "deploys" a revision by posting to /internal/config
let PAYMENT_TIMEOUT_MS = Number(process.env["PAYMENT_TIMEOUT_MS"] ?? 800);
const OTEL_ENDPOINT =
  process.env["OTEL_EXPORTER_OTLP_ENDPOINT"] ?? "http://localhost:4318";

const logger = pino({ name: "checkout" });

// ─── Telemetry setup ───────────────────────────────────────────────────────────

const sdk = new NodeSDK({
  serviceName: "checkout",
  traceExporter: new OTLPTraceExporter({
    url: `${OTEL_ENDPOINT}/v1/traces`,
  }),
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

const tracer = trace.getTracer("checkout", "1.0.0");

// Prometheus registry — scraped by Prometheus directly
const register = new client.Registry();
client.collectDefaultMetrics({ register, prefix: "checkout_" });

const checkoutRequests = new client.Counter({
  name: "checkout_requests_total",
  help: "Total checkout requests",
  labelNames: ["status"] as const,
  registers: [register],
});

const checkoutDuration = new client.Histogram({
  name: "checkout_duration_seconds",
  help: "Checkout request duration in seconds",
  labelNames: ["status"] as const,
  buckets: [0.05, 0.1, 0.2, 0.4, 0.6, 0.8, 1.0, 2.0, 5.0],
  registers: [register],
});

const paymentDeadlineExceeded = new client.Counter({
  name: "checkout_payment_deadline_exceeded_total",
  help: "Payment calls cancelled due to client deadline",
  registers: [register],
});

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
      JSON.stringify({ status: "ok", payment_timeout_ms: PAYMENT_TIMEOUT_MS })
    );
    return;
  }

  // Lab controller only: apply the config of the deployed revision
  if (req.url === "/internal/config" && req.method === "POST") {
    try {
      const parsed = JSON.parse(await readBody(req)) as Record<string, unknown>;
      const value = parsed["payment_timeout_ms"];
      if (typeof value === "number" && Number.isInteger(value) && value > 0 && value <= 60_000) {
        PAYMENT_TIMEOUT_MS = value;
        logger.info({ payment_timeout_ms: value }, "deployed config applied");
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ payment_timeout_ms: value }));
        return;
      }
    } catch {
      // fall through
    }
    res.writeHead(400, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ error: "invalid_config" }));
    return;
  }

  if (req.url === "/checkout" && req.method === "POST") {
    await handleCheckout(req, res);
    return;
  }

  res.writeHead(404, { "Content-Type": "application/json" });
  res.end(JSON.stringify({ error: "not_found" }));
});

async function handleCheckout(
  req: import("http").IncomingMessage,
  res: import("http").ServerResponse
): Promise<void> {
  const start = Date.now();
  const orderId = randomUUID();

  return tracer.startActiveSpan(
    "POST /checkout",
    { attributes: { "order.id": orderId, "http.method": "POST" } },
    async (span) => {
      // Extract trace context from incoming request
      const carrier: Record<string, string> = {};
      for (const [k, v] of Object.entries(req.headers)) {
        if (typeof v === "string") carrier[k] = v;
      }
      const parentCtx = propagation.extract(context.active(), carrier);

      // Read body
      const body = await readBody(req);
      let amount: number;
      try {
        const parsed = JSON.parse(body || "{}") as Record<string, unknown>;
        amount = Number(parsed["amount"] ?? 0);
        if (!Number.isFinite(amount) || amount < 0) {
          throw new Error("invalid amount");
        }
      } catch {
        span.setStatus({ code: SpanStatusCode.ERROR });
        checkoutRequests.inc({ status: "400" });
        res.writeHead(400, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: "invalid_request" }));
        span.end();
        return;
      }

      // Call payment service with a real client deadline
      const paymentStart = Date.now();
      try {
        const paymentResult = await callPayment(orderId, amount, parentCtx);

        if (paymentResult.ok) {
          const durationSec = (Date.now() - start) / 1000;
          checkoutRequests.inc({ status: "200" });
          checkoutDuration.observe({ status: "200" }, durationSec);
          span.setStatus({ code: SpanStatusCode.OK });
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(
            JSON.stringify({
              order_id: orderId,
              status: "completed",
              payment: paymentResult.data,
              duration_ms: Date.now() - start,
            })
          );
        } else {
          throw new Error(paymentResult.error ?? "payment_failed");
        }
      } catch (err) {
        const durationSec = (Date.now() - start) / 1000;
        const isDeadline =
          err instanceof Error && err.name === "AbortError";
        const status = isDeadline ? "504" : "502";

        if (isDeadline) {
          paymentDeadlineExceeded.inc();
        }

        checkoutRequests.inc({ status });
        checkoutDuration.observe({ status }, durationSec);
        span.setStatus({
          code: SpanStatusCode.ERROR,
          message: err instanceof Error ? err.message : String(err),
        });
        span.setAttribute("payment.call_ms", Date.now() - paymentStart);
        span.setAttribute("payment.timeout_ms", PAYMENT_TIMEOUT_MS);

        logger.error(
          {
            order_id: orderId,
            status,
            deadline_ms: PAYMENT_TIMEOUT_MS,
            payment_call_ms: Date.now() - paymentStart,
            error: err instanceof Error ? err.message : String(err),
          },
          "checkout failed"
        );

        res.writeHead(Number(status), {
          "Content-Type": "application/json",
        });
        res.end(
          JSON.stringify({
            order_id: orderId,
            status: "failed",
            error: isDeadline
              ? "payment_deadline_exceeded"
              : "payment_failed",
            deadline_ms: PAYMENT_TIMEOUT_MS,
          })
        );
      } finally {
        span.end();
      }
    }
  );
}

/** Call payment service with client deadline (AbortController) */
async function callPayment(
  orderId: string,
  amount: number,
  parentCtx: import("@opentelemetry/api").Context
): Promise<{ ok: true; data: unknown } | { ok: false; error?: string }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), PAYMENT_TIMEOUT_MS);

  // Inject trace context into outgoing headers
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  propagation.inject(parentCtx, headers);

  try {
    const res = await fetch(PAYMENT_URL, {
      method: "POST",
      headers,
      body: JSON.stringify({
        order_id: orderId,
        amount,
        currency: "USD",
      }),
      signal: controller.signal,
    });

    if (res.ok) {
      const data = (await res.json()) as unknown;
      return { ok: true, data };
    }
    return { ok: false, error: `payment_status_${res.status}` };
  } finally {
    clearTimeout(timer);
  }
}

function readBody(
  req: import("http").IncomingMessage
): Promise<string> {
  return new Promise((resolve, reject) => {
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

server.listen(PORT, () => {
  logger.info(
    {
      port: PORT,
      payment_url: PAYMENT_URL,
      payment_timeout_ms: PAYMENT_TIMEOUT_MS,
    },
    "Checkout service started"
  );
});

process.on("SIGTERM", async () => {
  await sdk.shutdown();
  server.close();
  process.exit(0);
});
