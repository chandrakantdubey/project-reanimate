# M0 — Foundation Tasks

- [x] Task 1: Initialize pnpm monorepo with workspace packages (apps/api, apps/web, apps/worker, services/shop/*, packages/contracts, packages/core, packages/infra)
- [x] Task 2: Configure TypeScript strict mode across all packages with shared tsconfig base
- [x] Task 3: Create packages/contracts — all Zod schemas and TypeScript types (AlertmanagerPayload, Incident, Investigation, Evidence, Hypothesis, PatchProposal, Approval, LabRun, ReplayIncident, API request/response types, state enums)
- [x] Task 4: Create packages/core — PostgreSQL client (pg), all SQL migration files, outbox table and dispatcher stubs
- [x] Task 5: Create apps/api — Fastify server with /healthz, /readyz, bearer auth plugin, /internal/alerts stub, structured pino logging, Zod error handler
- [x] Task 6: Create packages/infra — docker-compose.yml with postgres, redis, prometheus, alertmanager, otel-collector, loki, tempo; prometheus rules file; alertmanager config; otel-collector config
- [x] Task 7: Create .env.example with all required variables documented; ensure .gitignore excludes .env
- [x] Task 8: Configure Vitest for unit tests across the monorepo; add first property-based test for incident episode key stability
- [x] Task 9: Verify: pnpm install + build + test:unit pass; docker compose up reaches healthy state
- [x] Task 10: ESLint flat config, CI workflow, migration CLI (`pnpm db:migrate`), `scripts/dev-up.sh` / `dev-down.sh`
