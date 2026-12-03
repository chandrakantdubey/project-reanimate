"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { UserMenu } from "./UserMenu";

const NAV_ITEMS = [
  { href: "/incidents", label: "Mission Control" },
  { href: "/lab", label: "Incident Lab" },
  { href: "/shop", label: "Shop" },
  { href: "/replay", label: "Replay" },
];

export function Nav() {
  const pathname = usePathname();

  return (
    <nav
      className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 sm:px-6 py-2 min-h-14 border-b"
      style={{ background: "var(--color-surface-1)", borderColor: "var(--color-border)" }}
      aria-label="Main navigation"
    >
      {/* Logo */}
      <Link
        href="/"
        className="flex items-center gap-2.5 font-semibold text-sm"
        style={{ color: "var(--color-text-primary)" }}
        aria-label="Reanimate home"
      >
        <span
          className="w-7 h-7 rounded flex items-center justify-center text-white font-bold text-xs"
          style={{ background: "var(--color-ai-solid)" }}
          aria-hidden="true"
        >
          R
        </span>
        <span>Reanimate</span>
        <span
          className="hidden sm:inline text-xs font-normal px-1.5 py-0.5 rounded"
          style={{
            background: "var(--color-surface-3)",
            color: "var(--color-text-secondary)",
          }}
        >
          beta
        </span>
      </Link>

      {/* Navigation links */}
      <ul className="flex flex-wrap items-center gap-1" role="list">
        {NAV_ITEMS.map((item) => {
          const isActive =
            item.href === "/"
              ? pathname === "/"
              : pathname.startsWith(item.href);

          return (
            <li key={item.href}>
              <Link
                href={item.href}
                className="px-2 sm:px-3 py-1.5 rounded text-sm transition-colors"
                style={{
                  color: isActive
                    ? "var(--color-text-primary)"
                    : "var(--color-text-secondary)",
                  background: isActive ? "var(--color-surface-3)" : "transparent",
                }}
                aria-current={isActive ? "page" : undefined}
              >
                {item.label}
              </Link>
            </li>
          );
        })}
      </ul>

      {/* Live indicator + signed-in user */}
      <div className="flex items-center gap-3">
        <div className="hidden md:flex items-center gap-2 text-xs" style={{ color: "var(--color-text-muted)" }}>
          <span
            className="w-1.5 h-1.5 rounded-full"
            style={{ background: "var(--color-healthy)" }}
            aria-hidden="true"
          />
          Live mode
        </div>
        <UserMenu />
      </div>
    </nav>
  );
}
