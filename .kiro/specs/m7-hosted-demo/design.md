# M7 — Hosted demo: design

## Topology (one EC2 instance)

```
Internet ──443/80──► Caddy (TLS via Let's Encrypt, <ip>.sslip.io)
                       ├─ /*            → web  127.0.0.1:3000 (Next.js)
                       └─ blocked: /internal/*, /metrics, /api/reanimate/../internal
web (server side) ──► API 127.0.0.1:3001 ──► Postgres/Redis (docker, 127.0.0.1)
worker ──► Prometheus/Loki/Tempo (docker, 127.0.0.1), Shop 127.0.0.1:301x, gh (fine-grained token)
Alertmanager (docker) ──► API via host-gateway (bearer secret)
```

Everything except Caddy binds to loopback. Docker services publish as `127.0.0.1:<port>:<port>`.
The security group allows 80/443 from anywhere and 22 from the owner's IP only.

## Authentication

- New tables (migration 004): `users(id, email unique, password_hash, role, created_at)`,
  `sessions(id, token_hash unique, user_id, expires_at, created_at)`, `login_attempts(ip, at)`.
- Password hash: Node `crypto.scrypt` (N=16384, r=8, p=1, 64-byte key, 16-byte salt), stored as
  `scrypt$<salt b64>$<hash b64>`; verify with `timingSafeEqual`.
- Session token: 32 random bytes (base64url) in cookie `reanimate_session`; DB stores SHA-256 of it.
- API endpoints: `POST /v1/auth/login`, `POST /v1/auth/logout`, `GET /v1/auth/me`.
- Users are created by a CLI (`node dist/cli/user.js add <email> <role>`), which prints a generated
  password once. No public signup in this milestone.

## Request authentication in the API

The auth plugin resolves the caller as one of:
1. `service` (bearer `REANIMATE_API_SECRET`), used by scripts and tests, treated as `approver`;
2. a session user from the cookie; or
3. anonymous.

Route policy is a single table (path pattern + method → minimum role). Replay and auth routes are public.
CSRF: for cookie-authenticated mutations, `Origin` must equal `PUBLIC_ORIGIN` (when set).

## Web app

- `/login` page posts credentials to the same-origin proxy; the proxy forwards cookies both ways.
- Server components forward the incoming `cookie` header to the API instead of the service secret,
  so pages render with the user's real permissions. The service secret is no longer used by the web app.
- `middleware.ts` redirects unauthenticated users from private routes to `/login?next=...`.
- The nav shows the signed-in user, role and a sign-out button; controls the role cannot use are disabled
  with an explanation.

## Limits

- Lab start: count `lab_runs` created today (UTC) before insert; 429 when at the cap.
- Token budget: before each model call, sum `prompt_tokens + completion_tokens` for investigations
  created today; if at or above budget, fail the investigation with `daily LLM token budget reached`.
- Stale PR sweep: in the worker reconciler, every 10 minutes, close Reanimate PRs (label `reanimate`)
  older than 24 h that are still open, with a comment; mark the proposal `stale`.

## Deployment artefacts

- `deploy/Caddyfile`, `deploy/systemd/*.service`, `deploy/bootstrap.sh` (packages, Node, pnpm, Docker,
  Caddy), `deploy/install.sh` (build, migrate, create users, enable services), `deploy/backup.sh`.
- `packages/infra/docker-compose.yml`: all published ports prefixed with `127.0.0.1:`.
- Shop services and API/web: `HOST` env (default `127.0.0.1`).
