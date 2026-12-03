import { Suspense } from "react";
import Link from "next/link";
import { LoginForm } from "./LoginForm";

export const metadata = { title: "Sign in · Reanimate" };

export default function LoginPage() {
  return (
    <main
      id="main-content"
      className="min-h-screen flex items-center justify-center px-4"
      style={{ background: "var(--color-surface-0)" }}
    >
      <div
        className="w-full max-w-sm rounded-lg border p-6"
        style={{ background: "var(--color-surface-1)", borderColor: "var(--color-border)" }}
      >
        <h1 className="text-lg font-semibold" style={{ color: "var(--color-text-primary)" }}>
          Sign in to Reanimate
        </h1>
        <p className="text-sm mt-1 mb-5" style={{ color: "var(--color-text-secondary)" }}>
          The live lab needs an account. Recorded incidents are public in{" "}
          <Link href="/replay" className="underline" style={{ color: "var(--color-text-primary)" }}>
            Replay
          </Link>
          .
        </p>
        <Suspense fallback={null}>
          <LoginForm />
        </Suspense>
      </div>
    </main>
  );
}
