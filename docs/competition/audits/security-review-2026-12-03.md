# security-reviewer agent: review of the hosted-demo changes (M7)

Run on 3 Dec 2026 in the Kiro IDE as a sub-agent with a fresh context, read-only, over
`git diff 9f60258..94d8d26`. Condensed from its report; fixes landed in `798f002` and `3726173`.

| Severity | Finding | Outcome |
|---|---|---|
| Critical | Next.js 15.3.3 / React 19.1.0 in the range of CVE-2025-66478 (React2Shell), unauthenticated RCE through the App Router | Confirmed against the Next.js advisory; upgraded to Next.js 15.5.29 and React 19.1.10 (`pnpm audit --prod` then showed no Next.js RCE) |
| High | Root-run `backup.sh`, the compose file and `install.sh` lived under `/opt/reanimate`, owned by the app user: app compromise → root | Deploy tree root-owned; services may write only to `/var/lib/reanimate`; `.env` root:reanimate 0640 |
| Medium | Open-redirect bypass in the login `next` parameter (`/%09/evil.com`) | Destination resolved with `new URL()` and checked for same origin |
| Medium | Login throttle per IP only, check-then-act race, unbounded scrypt concurrency | Attempt recorded before verification; IPv6 keyed by /64; at most 2 concurrent hashes, queue capped (503). Per-account lockout **declined**: it would let anyone lock out the shared judge account |
| Medium | Shop services received the whole `.env` (GitHub token, model key) | Shop units start with no env file; code defaults suffice |
| Low | Malformed cookie escape caused a 500 | `decodeURIComponent` guarded; test added |
| Low | Login/logout exempt from the Origin check (login CSRF) | Origin checked for every browser mutation; test added |
| Low | Origin check off when `PUBLIC_ORIGIN` unset | API refuses to start in production without it |
| Low | Middleware matcher skipped `*.txt` and image paths | Only `_next/` and the favicon skipped |
| Low | `GET /api/shop/products` relied on middleware only | Session re-checked in the handler |
| Low | ufw rule for 172.16.0.0/12 broader than Docker | Compose network pinned to 172.30.0.0/24; ufw admits only that |
| Low | CSP only `frame-ancestors` | Same-origin CSP in Caddy |
| Low | Token scope note listed Issues | Kept and justified: each PR closes a tracking issue |
| Low | `docs/SECURITY.md` still said auth was not implemented | Rewritten with the accepted deviation from OIDC |
| Low | Default Postgres password baked into compose | Read from `.env` (`POSTGRES_PASSWORD`) on the host |
