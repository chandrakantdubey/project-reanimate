# M0 — Foundation Design

## Monorepo structure

```
project-reanimate/
├── apps/
│   ├── api/          Fastify API (port 3001)
│   ├── web/          Next.js frontend (port 3000)
│   └── worker/       BullMQ worker
├── services/
│   └── shop/
│       ├── storefront/   Static product catalog + checkout form (port 3010)
│       ├── checkout/     Checkout HTTP service (port 3011)
│       └── payment/      Payment HTTP service (port 3012)
├── packages/
│   ├── contracts/    Zod schemas + TypeScript types (no runtime deps beyond zod)
│   ├── core/         PostgreSQL client, migrations, outbox, incident logic
│   └── infra/        Docker Compose + Prometheus/Alertmanager/OTel/Loki/Tempo configs
└── .kiro/            Kiro steering, specs, hooks
```

## Package dependency graph

```
contracts  ← core ← api
                  ← worker
contracts  ← web (API client types only)
```

`contracts` has zero runtime deps except zod. `core` owns the database schema and all PostgreSQL interactions. `apps/api` and `apps/worker` import `core`; they never duplicate persistence logic.

## Database schema highlights

Key invariants the schema enforces:
- `incidents`: UNIQUE on `(project_id, environment, fingerprint, starts_at_utc)` — prevents duplicate episodes.
- `alert_events`: UNIQUE on `event_key` — idempotent delivery.
- `outbox`: polled with `SELECT ... FOR UPDATE SKIP LOCKED`; `published_at` set only after BullMQ confirms.
- `patch_proposals`: immutable after `verifying` state; state changes tracked with `version` for optimistic locking.
- `approvals`: references `diff_hash + base_sha + policy_version` — rejects stale proposals.
- `lab_runs`: UNIQUE partial index on `(environment, status IN ('preparing','healthy','injecting','observing','resetting'))` — one active run per env.

## API surface (M0 scope)

- `GET /healthz` — public
- `GET /readyz` — internal
- `POST /internal/alerts` — shared secret bearer, size-limited

All other routes return 501 until their milestone is implemented.

## Configuration

Environment variables are grouped by concern and validated at startup using Zod `z.object({...}).parse(process.env)`:
- `DATABASE_URL` — Postgres connection string
- `REDIS_URL` — Redis connection string
- `REANIMATE_API_SECRET` — shared bearer secret for private endpoints
- `ALERTMANAGER_WEBHOOK_SECRET` — secret for internal/alerts

Each app validates only the variables it needs; shared validation lives in `packages/core` where appropriate.

## Docker Compose services (infra)

```
postgres:5432   postgres:16
redis:6379      redis:7-alpine
prometheus:9090
alertmanager:9093
otel-collector:4317,4318,55679
loki:3100
tempo:3200
```

Apps (api, worker, web, shop services) run outside Docker for local dev hot-reload.

## Auth strategy (MVP)

Fastify plugin checks `Authorization: Bearer <REANIMATE_API_SECRET>` on all routes under `/v1/` and `/internal/`. Public routes (`/healthz`, `/readyz`, `/replay/*`) are excluded from the plugin.
