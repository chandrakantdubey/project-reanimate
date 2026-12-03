"use client";
import { useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";

/** Only same-origin paths are allowed as a post-login destination (resolved the way the browser would) */
function safeNext(value: string | null): string {
  if (!value || !value.startsWith("/")) return "/incidents";
  try {
    const url = new URL(value, window.location.origin);
    if (url.origin !== window.location.origin) return "/incidents";
    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return "/incidents";
  }
}

export function LoginForm() {
  const router = useRouter();
  const params = useSearchParams();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/reanimate/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: form.get("email"), password: form.get("password") }),
      });
      if (res.ok) {
        router.replace(safeNext(params.get("next")));
        router.refresh();
        return;
      }
      const body = (await res.json().catch(() => ({}))) as { detail?: string };
      setError(body.detail ?? `Sign-in failed (${res.status})`);
    } catch {
      setError("Could not reach the server");
    } finally {
      setBusy(false);
    }
  }

  const field = "w-full rounded border px-3 py-2 text-sm";
  const fieldStyle = {
    background: "var(--color-surface-0)",
    borderColor: "var(--color-border)",
    color: "var(--color-text-primary)",
  };
  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-4" noValidate>
      <label className="flex flex-col gap-1.5 text-sm" style={{ color: "var(--color-text-secondary)" }}>
        Email
        <input name="email" type="email" autoComplete="username" required className={field} style={fieldStyle} />
      </label>
      <label className="flex flex-col gap-1.5 text-sm" style={{ color: "var(--color-text-secondary)" }}>
        Password
        <input name="password" type="password" autoComplete="current-password" required className={field} style={fieldStyle} />
      </label>
      {error && (
        <p role="alert" className="text-sm" style={{ color: "var(--color-firing)" }}>
          {error}
        </p>
      )}
      <button
        type="submit"
        disabled={busy}
        className="rounded px-3 py-2 text-sm font-medium text-white disabled:opacity-60"
        style={{ background: "var(--color-ai-solid)" }}
      >
        {busy ? "Signing in…" : "Sign in"}
      </button>
    </form>
  );
}
