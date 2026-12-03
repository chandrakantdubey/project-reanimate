import { createServer } from "http";
import pino from "pino";

const PORT = Number(process.env["STOREFRONT_PORT"] ?? 3010);
const CHECKOUT_URL =
  process.env["CHECKOUT_URL"] ?? "http://localhost:3011/checkout";

const logger = pino({ name: "storefront" });

/** Synthetic product catalog — no real inventory, PII, or pricing API */
const PRODUCTS = [
  { id: "prod-001", name: "Artisan Coffee Blend", price: 1499, currency: "USD" },
  { id: "prod-002", name: "Mechanical Keyboard Kit", price: 12999, currency: "USD" },
  { id: "prod-003", name: "Notebook Set", price: 2499, currency: "USD" },
  { id: "prod-004", name: "Desk Plant Trio", price: 3999, currency: "USD" },
  { id: "prod-005", name: "Cable Management Kit", price: 1799, currency: "USD" },
];

const server = createServer(async (req, res) => {
  if (req.url === "/healthz") {
    res.writeHead(200);
    res.end(JSON.stringify({ status: "ok" }));
    return;
  }

  if (req.url === "/products" && req.method === "GET") {
    res.writeHead(200, {
      "Content-Type": "application/json",
      "X-Reanimate-Service": "storefront",
    });
    res.end(JSON.stringify({ products: PRODUCTS }));
    return;
  }

  if (req.url === "/checkout" && req.method === "POST") {
    const body = await readBody(req);
    let productId: string;
    let quantity: number;

    try {
      const parsed = JSON.parse(body || "{}");
      productId = String(parsed["product_id"] ?? "");
      quantity = Number(parsed["quantity"] ?? 1);
      if (!productId || !Number.isFinite(quantity) || quantity < 1) {
        throw new Error("invalid");
      }
    } catch {
      res.writeHead(400, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: "invalid_request", detail: "product_id and quantity required" }));
      return;
    }

    const product = PRODUCTS.find((p) => p.id === productId);
    if (!product) {
      res.writeHead(404, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: "product_not_found" }));
      return;
    }

    // Forward to checkout service
    const amount = product.price * quantity;
    const orderId = crypto.randomUUID();

    try {
      const checkoutRes = await fetch(CHECKOUT_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ order_id: orderId, product_id: productId, amount, currency: "USD" }),
        signal: AbortSignal.timeout(10000),
      });

      const checkoutData = await checkoutRes.json() as unknown;
      res.writeHead(checkoutRes.status, { "Content-Type": "application/json" });
      res.end(JSON.stringify(checkoutData));
    } catch (err) {
      logger.error({ err, order_id: orderId }, "Checkout call failed");
      res.writeHead(502, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: "checkout_unavailable" }));
    }
    return;
  }

  res.writeHead(404);
  res.end(JSON.stringify({ error: "not_found" }));
});

function readBody(req: import("http").IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    let body = "";
    req.on("data", (chunk) => { body += chunk; });
    req.on("end", () => resolve(body));
    req.on("error", reject);
  });
}

server.listen(PORT, process.env["HOST"] ?? "0.0.0.0", () => {
  logger.info({ port: PORT, checkout_url: CHECKOUT_URL }, "Storefront started");
});
