"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { getMe, logout, type Me } from "@/lib/api";

export function UserMenu() {
  const router = useRouter();
  const [me, setMe] = useState<Me["user"] | undefined>(undefined);

  useEffect(() => {
    getMe()
      .then((r) => setMe(r.user))
      .catch(() => setMe(null));
  }, []);

  if (me === undefined) return <div className="text-xs" style={{ color: "var(--color-text-muted)" }} aria-hidden="true" />;
  if (me === null) {
    return (
      <Link href="/login" className="text-sm px-2 py-1 rounded" style={{ color: "var(--color-text-secondary)" }}>
        Sign in
      </Link>
    );
  }
  return (
    <div className="flex items-center gap-2 text-xs" style={{ color: "var(--color-text-secondary)" }}>
      <span className="hidden sm:inline truncate max-w-48" title={me.email}>
        {me.email}
      </span>
      <span
        className="px-1.5 py-0.5 rounded"
        style={{ background: "var(--color-surface-3)", color: "var(--color-text-primary)" }}
      >
        {me.role}
      </span>
      <button
        type="button"
        className="px-2 py-1 rounded border"
        style={{ borderColor: "var(--color-border)", color: "var(--color-text-secondary)" }}
        onClick={async () => {
          await logout().catch(() => {});
          router.replace("/login");
          router.refresh();
        }}
      >
        Sign out
      </button>
    </div>
  );
}
