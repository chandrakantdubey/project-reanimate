# Technology Stack and Conventions

## Stack (decided)

- **Monorepo:** pnpm workspaces, TypeScript strict mode throughout.
- **Frontend:** Next.js (App Router), React, Tailwind CSS for the product UI.
- **Backend:** Fastify + Zod for the control API.
- **Database:** PostgreSQL (source of truth), versioned SQL migrations.
- **Queue:** Redis + BullMQ, with PostgreSQL transactional outbox for durable scheduling (ADR-0002).
- **Telemetry:** OpenTelemetry (OTLP → collector), Prometheus + Alertmanager, Loki, Tempo.
- **Shop workload:** plain Node.js HTTP services (storefront, checkout, payment) with real inter-service HTTP calls.
- **GitHub:** GitHub App / token-scoped integration; draft PR creation only after approval.
- **LLM:** provider-neutral adapter with structured JSON output validated by Zod.
- **Local infrastructure:** Docker Compose. No Kubernetes for P0.
- **Testing:** Vitest (unit + property-based via fast-check), Playwright for browser E2E.

## Repository layout

```
apps/api        Fastify control plane (auth, incidents, lab, proposals, replay)
apps/web        Next.js product UI (Mission Control, Incident Room, Shop, Lab, Replay)
apps/worker     BullMQ worker (evidence gathering, investigation, remediation, reconciliation)
services/shop   Reanimate Shop workload (storefront, checkout, payment, traffic generator)
packages/contracts  Shared Zod schemas, API types, state machines
packages/core   Persistence (pg), outbox, incident logic, evidence store
packages/infra   Docker Compose, Prometheus/Alertmanager/Loki/Tempo configs
```

Exact layout may flex during implementation; boundaries stay explicit.

## Coding conventions

- TypeScript `strict: true`; no `any` at package boundaries; Zod-validated I/O at every trust boundary.
- All timestamps UTC ISO-8601; store `occurred_at` (source time) separately from `captured_at`.
- Errors: RFC-7807 problem+json from the API; structured JSON logs (pino) with correlation IDs.
- Node 22, pnpm frozen lockfile committed.
- Prefers boring, explicit code over clever abstractions. No unrequested refactors.

## State machines (canonical, lowercase on the wire)

- Incident: `firing`, `acknowledged`, `resolved`.
- Investigation attempt: `queued`, `collecting`, `analyzing`, `hypothesis_ready`, `insufficient_evidence`, `failed`.
- Proposal: `patch_proposed`, `verifying`, `validation_failed`, `awaiting_approval`, `rejected`, `approved`, `pr_pending`, `pr_failed`, `pr_opened`, `stale`.
- Lab run: `idle`, `preparing`, `healthy`, `injecting`, `observing`, `completed`, `resetting`, `failed`.

See `docs/ARCHITECTURE.md` for the full workflow and `docs/DATA_MODEL.md` for table invariants.
