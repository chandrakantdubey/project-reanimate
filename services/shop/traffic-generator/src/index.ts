/**
 * Bounded synthetic traffic generator for the Reanimate Shop.
 *
 * Sends real HTTP checkout requests at a configurable RPS.
 * Each request uses a unique synthetic order ID — no PII, no real payments.
 *
 * Usage:
 *   RPS=10 TARGET_URL=http://localhost:3011/checkout node dist/index.js
 *
 * Stops when: SIGTERM, SIGINT, or MAX_REQUESTS is reached.
 */

import pino from "pino";

const TARGET_URL = process.env["TARGET_URL"] ?? "http://localhost:3011/checkout";
const RPS = Math.min(Number(process.env["RPS"] ?? 10), 20);
const MAX_REQUESTS = Number(process.env["MAX_REQUESTS"] ?? 10_000);
const DURATION_MS = Number(process.env["DURATION_MS"] ?? 0); // 0 = unlimited

const PRODUCTS = [
  { id: "prod-001", price: 1499 },
  { id: "prod-002", price: 12999 },
  { id: "prod-003", price: 2499 },
];

const logger = pino({ name: "traffic-gen" });

let running = true;
let requestCount = 0;
let successCount = 0;
let failureCount = 0;

const intervalMs = 1000 / RPS;

async function sendCheckout() {
  const product = PRODUCTS[Math.floor(Math.random() * PRODUCTS.length)];
  if (!product) return;

  const orderId = crypto.randomUUID();

  try {
    const res = await fetch(TARGET_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        order_id: orderId,
        product_id: product.id,
        amount: product.price,
        currency: "USD",
      }),
      signal: AbortSignal.timeout(10_000),
    });

    requestCount++;
    if (res.ok) {
      successCount++;
    } else {
      failureCount++;
      logger.debug({ status: res.status, order_id: orderId }, "checkout failed");
    }
  } catch (err) {
    requestCount++;
    failureCount++;
    logger.debug(
      { error: err instanceof Error ? err.message : String(err), order_id: orderId },
      "checkout error"
    );
  }
}

async function main() {
  logger.info({ rps: RPS, target: TARGET_URL, max_requests: MAX_REQUESTS }, "Traffic generator started");

  const stopAt = DURATION_MS > 0 ? Date.now() + DURATION_MS : Infinity;

  const interval = setInterval(async () => {
    if (!running || requestCount >= MAX_REQUESTS || Date.now() > stopAt) {
      clearInterval(interval);
      await shutdown();
      return;
    }
    sendCheckout().catch(() => {});
  }, intervalMs);

  // Status log every 10s
  const statusInterval = setInterval(() => {
    if (!running) return;
    logger.info(
      { sent: requestCount, ok: successCount, errors: failureCount, error_rate: (failureCount / Math.max(requestCount, 1) * 100).toFixed(1) + "%" },
      "traffic summary"
    );
  }, 10_000);

  const cleanup = () => {
    running = false;
    clearInterval(interval);
    clearInterval(statusInterval);
    shutdown().then(() => process.exit(0));
  };

  process.on("SIGTERM", cleanup);
  process.on("SIGINT", cleanup);
}

async function shutdown() {
  logger.info(
    {
      sent: requestCount,
      ok: successCount,
      errors: failureCount,
      error_rate: (failureCount / Math.max(requestCount, 1) * 100).toFixed(1) + "%",
    },
    "Traffic generator stopping"
  );
}

main().catch((err) => {
  logger.error(err, "Traffic generator failed");
  process.exit(1);
});
