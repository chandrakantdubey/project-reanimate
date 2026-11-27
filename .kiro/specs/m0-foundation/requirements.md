# M0 — Platform Foundation

## Purpose

Establish a reproducible, correctly typed, testable monorepo that all other milestones build on. M0 is complete when a fresh checkout runs `pnpm install && pnpm build && pnpm test:unit` and the full Docker Compose stack boots to healthy, with the API returning 200 on /healthz.

## Requirements

### REQ-F01 — Monorepo workspace
- WHEN a developer clones the repository and runs `pnpm install --frozen-lockfile`
- THEN all workspace packages resolve without errors and the lockfile is unchanged.

### REQ-F02 — TypeScript compilation
- WHEN `pnpm -r build` runs in CI
- THEN all packages compile with `strict: true` and zero type errors.

### REQ-F03 — Shared Zod contracts
- WHEN any package imports a schema from `packages/contracts`
- THEN the schema covers: AlertmanagerPayload, Incident, Investigation, Evidence, Hypothesis, PatchProposal, Approval, LabRun, ReplayIncident, and all API request/response types.

### REQ-F04 — Database migrations
- WHEN `pnpm db:migrate` runs against a fresh PostgreSQL instance
- THEN all tables (projects, services, incidents, alert_events, investigations, evidence, hypotheses, patch_proposals, verification_runs, approvals, pull_requests, audit_events, outbox, lab_runs, deployments) are created with correct columns, indexes and constraints.

### REQ-F05 — Health endpoints
- WHEN `GET /healthz` is called
- THEN the API responds 200 with `{"status":"ok"}` even if the database is unreachable.
- WHEN `GET /readyz` is called and the database is reachable
- THEN the API responds 200.
- WHEN `GET /readyz` is called and the database is unreachable
- THEN the API responds 503.

### REQ-F06 — Docker Compose stack
- WHEN `docker compose up` runs from the `packages/infra` directory
- THEN PostgreSQL, Redis, Prometheus, Alertmanager, OTel collector, Loki, and Tempo start and pass health checks within 60 seconds.

### REQ-F07 — Configuration validation
- WHEN any application starts with a missing required environment variable
- THEN the process exits with a clear error message identifying the missing variable.

### REQ-F08 — Environment example
- WHEN a developer copies `.env.example` to `.env`
- THEN all required variables have documented safe default values or instructions; no real secrets are present in the committed file.

### REQ-F09 — Authentication (MVP)
- WHEN a request to any private endpoint is made without a valid bearer token
- THEN the API responds 401.
- WHEN a request to any private endpoint is made with the configured token
- THEN the API processes the request.
- NOTE: MVP uses a static shared secret; OIDC is a P1 requirement.

### REQ-F10 — Project/environment scoping
- WHEN any incident or lab API endpoint is called
- THEN it operates within the authorized project and environment scope; unguessable IDs alone do not constitute authorization.

## Acceptance criteria

- [ ] `git clone && pnpm install --frozen-lockfile && pnpm -r build` succeeds from a clean checkout.
- [ ] `pnpm test:unit` passes with zero failures.
- [ ] `docker compose up` reaches healthy state; `GET /healthz` and `GET /readyz` both return 200.
- [ ] `pnpm db:migrate` on fresh Postgres creates all required tables.
- [ ] No `.env` file is committed; `.env.example` exists and contains no real secrets.
- [ ] Request without auth token → 401; with token → continues to handler.
