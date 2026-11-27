"use client";

import { useState } from "react";

const PRODUCTS = [
  { id: "prod-001", name: "Artisan Coffee Blend", price: 1499, currency: "USD" },
  { id: "prod-002", name: "Mechanical Keyboard Kit", price: 12999, currency: "USD" },
  { id: "prod-003", name: "Notebook Set", price: 2499, currency: "USD" },
  { id: "prod-004", name: "Desk Plant Trio", price: 3999, currency: "USD" },
  { id: "prod-005", name: "Cable Management Kit", price: 1799, currency: "USD" },
];

function formatPrice(cents: number): string {
  return `$${(cents / 100).toFixed(2)}`;
}

interface CheckoutResult {
  order_id: string;
  status: string;
  error?: string;
  deadline_ms?: number;
  duration_ms?: number;
}

export default function ShopPage() {
  const [selected, setSelected] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<CheckoutResult | null>(null);

  async function handleCheckout() {
    if (!selected) return;
    const product = PRODUCTS.find((p) => p.id === selected);
    if (!product) return;

    setLoading(true);
    setResult(null);

    try {
      const checkoutUrl =
        process.env["NEXT_PUBLIC_CHECKOUT_URL"] ?? "http://localhost:3011/checkout";

      const res = await fetch(checkoutUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          product_id: product.id,
          amount: product.price,
          currency: "USD",
        }),
        signal: AbortSignal.timeout(15000),
      });

      const data = (await res.json()) as CheckoutResult;
      setResult(data);
    } catch (err) {
      setResult({
        order_id: "unknown",
        status: "failed",
        error: err instanceof Error ? err.message : "Network error",
      });
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="max-w-2xl mx-auto px-6 py-6">
      {/* Header */}
      <div className="mb-6">
        <h1
          className="text-lg font-semibold mb-1"
          style={{ color: "var(--color-text-primary)" }}
        >
          Reanimate Shop
        </h1>
        <p className="text-sm" style={{ color: "var(--color-text-muted)" }}>
          Synthetic reference workload. No real payments, no PII, no inventory.
        </p>
      </div>

      {/* No real payments banner */}
      <div
        className="rounded-lg border px-4 py-3 mb-6 text-sm"
        style={{
          background: "var(--color-surface-2)",
          borderColor: "var(--color-border)",
          color: "var(--color-text-muted)",
        }}
        role="note"
      >
        🛒 Synthetic orders only — no real cards, payments, or personal data.
        Orders exercise real HTTP calls between checkout and payment services.
      </div>

      {/* Product list */}
      <section aria-label="Products">
        <div className="space-y-2 mb-6">
          {PRODUCTS.map((p) => (
            <label
              key={p.id}
              className="flex items-center justify-between rounded-lg border px-4 py-3 cursor-pointer transition-colors"
              style={{
                background:
                  selected === p.id
                    ? "var(--color-surface-3)"
                    : "var(--color-surface-1)",
                borderColor:
                  selected === p.id
                    ? "var(--color-ai-border)"
                    : "var(--color-border)",
              }}
            >
              <div className="flex items-center gap-3">
                <input
                  type="radio"
                  name="product"
                  value={p.id}
                  checked={selected === p.id}
                  onChange={() => setSelected(p.id)}
                  className="accent-purple-500"
                  aria-label={`Select ${p.name}`}
                />
                <span
                  className="text-sm font-medium"
                  style={{ color: "var(--color-text-primary)" }}
                >
                  {p.name}
                </span>
              </div>
              <span className="text-sm font-mono" style={{ color: "var(--color-text-secondary)" }}>
                {formatPrice(p.price)}
              </span>
            </label>
          ))}
        </div>
      </section>

      {/* Checkout button */}
      <button
        onClick={handleCheckout}
        disabled={!selected || loading}
        className="w-full px-5 py-3 rounded font-medium text-sm transition-opacity disabled:opacity-40"
        style={{
          background: "var(--color-ai)",
          color: "white",
          cursor: !selected || loading ? "not-allowed" : "pointer",
        }}
        aria-busy={loading}
      >
        {loading ? "Processing…" : "Checkout"}
      </button>

      {/* Result */}
      {result && (
        <div
          className="mt-5 rounded-lg border p-4"
          style={{
            background:
              result.status === "completed"
                ? "var(--color-healthy-bg)"
                : "var(--color-firing-bg)",
            borderColor:
              result.status === "completed"
                ? "var(--color-healthy-border)"
                : "var(--color-firing-border)",
          }}
          role="status"
          aria-live="polite"
        >
          <div className="flex items-center gap-2 mb-2">
            <span
              className="w-2 h-2 rounded-full"
              style={{
                background:
                  result.status === "completed"
                    ? "var(--color-healthy)"
                    : "var(--color-firing)",
              }}
              aria-hidden="true"
            />
            <span
              className="font-medium text-sm"
              style={{
                color:
                  result.status === "completed"
                    ? "var(--color-healthy)"
                    : "var(--color-firing)",
              }}
            >
              {result.status === "completed" ? "Order completed" : "Order failed"}
            </span>
          </div>

          <dl className="text-xs space-y-1" style={{ color: "var(--color-text-muted)" }}>
            <div>
              <dt className="inline">Order ID: </dt>
              <dd className="inline font-mono">{result.order_id}</dd>
            </div>
            {result.error && (
              <div>
                <dt className="inline">Error: </dt>
                <dd className="inline" style={{ color: "var(--color-firing)" }}>
                  {result.error}
                </dd>
              </div>
            )}
            {result.deadline_ms && (
              <div>
                <dt className="inline">Client deadline: </dt>
                <dd className="inline">{result.deadline_ms} ms</dd>
              </div>
            )}
            {result.duration_ms && (
              <div>
                <dt className="inline">Duration: </dt>
                <dd className="inline">{result.duration_ms} ms</dd>
              </div>
            )}
          </dl>
        </div>
      )}
    </div>
  );
}
