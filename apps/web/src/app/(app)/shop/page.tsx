"use client";

import { useEffect, useState } from "react";

interface Product {
  id: string;
  name: string;
  price: number;
  currency: string;
}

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
  const [products, setProducts] = useState<Product[] | null>(null);
  const [catalogError, setCatalogError] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/shop/products")
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then((d: { products: Product[] }) => setProducts(d.products))
      .catch((e: Error) => setCatalogError(`Storefront unavailable (${e.message})`));
  }, []);
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<CheckoutResult | null>(null);

  async function handleCheckout() {
    if (!selected) return;
    const product = products?.find((p) => p.id === selected);
    if (!product) return;

    setLoading(true);
    setResult(null);

    try {
      const res = await fetch("/api/shop/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ product_id: product.id, quantity: 1 }),
        signal: AbortSignal.timeout(20000),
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
          {catalogError && (
            <p role="alert" className="text-sm" style={{ color: "var(--color-firing)" }}>{catalogError}</p>
          )}
          {!products && !catalogError && (
            <p className="text-sm" style={{ color: "var(--color-text-muted)" }}>Loading catalog…</p>
          )}
          {(products ?? []).map((p) => (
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
          background: "var(--color-ai-solid)",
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
