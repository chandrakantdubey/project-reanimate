# System Architecture

## Product system boundaries

**Control plane:** Next.js (browser/UI) -> Fastify (authenticated API) -> PostgreSQL (source of truth) + Redis/BullMQ (transient scheduling) -> worker (evidence and AI). External adapters: Alertmanager, Prometheus/Loki/Tempo, GitHub App, model provider, isolated patch runner.

**Data plane:** Reanimate Shop storefront calls checkout, which calls payment over real HTTP. Both services export traces via OTLP to OTel collector and metrics to Prometheus. Prometheus alerts through Alertmanager. Reanimate **does not** sit on the checkout request path.

## Incident Lab boundary

A protected lab controller owns bounded traffic, fixed test-service deployment/latency actions, run leases and cleanup. It is separate from the investigator and may never target production. Store scenario ground truth in a private evaluation/control store inaccessible to the worker, provider prompts and evidence retrieval. A generic alert path and neutral environment identifiers serve both scenarios. Real deployed revision receipts and independently measured client/server metrics are permitted evidence; lab fault metadata is not.

The dedicated monitored workload repository is seeded from source included in this project. Evidence retrieval is pinned to actual deployed workload revisions, not this product's scenario docs or test oracle. No arbitrary Git ref or command input from the browser. See [Incident Lab](INCIDENT_LAB.md).

### Alert-to-investigation sequence

```mermaid
sequenceDiagram
  participant Checkout
  participant Prom as Prometheus
  participant AM as Alertmanager
  participant API as Fastify
  participant DB as PostgreSQL
  participant D as Outbox dispatcher
  participant Q as BullMQ
  participant W as Worker
  participant UI as Next.js
  Prom->>Checkout: scrape /metrics
  Prom->>AM: high 5xx ratio alert
  AM->>API: authenticated webhook (retries allowed)
  API->>DB: commit incident + dedupe event + outbox
  DB-->>API: durable commit
  API-->>AM: 202 Accepted
  D->>DB: claim pending outbox
  D->>Q: enqueue stable job ID
  D->>DB: record publication
  W->>Q: claim job
  W->>Prom: bounded query_range
  W->>DB: store evidence + event
  UI->>API: GET /v1/incidents
  API-->>UI: persisted incident & state
```

**Reliability requirement:** Implement a transactional outbox in PostgreSQL and a polling dispatcher. A DB-to-queue dual write risks lost scheduling across crashes; see [ADR 0002](adr/0002-outbox.md).

## Correlation strategy

1. Receive authoritative alert fingerprint, `startsAt`, service/environment labels and generator URL.
2. Use source time not webhook arrival time as event time. Normalize all stored timestamps to UTC.
3. Query Prometheus for 15 minutes before and 5 after the alert, with strict time/result budgets.
4. Query Tempo by trace/service/time; resolve selected traces with 5xx spans and downstream timeout statuses.
5. Query Loki by service and trace ID, with max bytes and line count; keep redacted bounded excerpts.
6. Look up latest deployment SHA and GitHub Compare API; score candidate changes with temporal proximity + touched service files + diff content.
7. Compare client deadline and server processing latency with a pre-failure baseline; preserve evidence of an unchanged checkout revision and missing sources. Create a dependency graph: signals, traces, deploys, commits, hypotheses with source-specific confidence.
8. Ask LLM for hypotheses using **only** a JSON bundle of hashed evidence references and permitted code context.
9. Require concrete supporting and contradicting IDs; fail closed when evidence is missing.

**Do not claim causation from correlation alone.** A suspect commit must be checked against the affected code path and tests.

## Workflow and state boundaries

The following diagram is a product journey, not a single database enum. Persist incident, investigation and proposal states independently.

```mermaid
stateDiagram-v2
  [*] --> DETECTED
  DETECTED --> COLLECTING
  COLLECTING --> FAILED
  ANALYZING --> FAILED
  COLLECTING --> ANALYZING
  ANALYZING --> INSUFFICIENT_EVIDENCE
  ANALYZING --> HYPOTHESIS_READY
  HYPOTHESIS_READY --> PATCH_PROPOSED
  PATCH_PROPOSED --> VERIFYING
  VERIFYING --> VALIDATION_FAILED
  VERIFYING --> AWAITING_APPROVAL
  AWAITING_APPROVAL --> REJECTED
  AWAITING_APPROVAL --> APPROVED
  APPROVED --> PR_PENDING
  PR_PENDING --> PR_OPENED
  PR_PENDING --> PR_FAILED
  PR_FAILED --> PR_PENDING
  PR_OPENED --> [*]
  INSUFFICIENT_EVIDENCE --> [*]
  VALIDATION_FAILED --> PATCH_PROPOSED
  REJECTED --> PATCH_PROPOSED
```

Canonical states (lowercase on the wire):

- Incident: `firing`, `acknowledged`, `resolved`.
- Investigation attempt: `queued`, `collecting`, `analyzing`, `hypothesis_ready`, `insufficient_evidence`, `failed`. Retries create new attempts.
- Proposal: `patch_proposed`, `verifying`, `validation_failed`, `awaiting_approval`, `rejected`, `approved`, `pr_pending`, `pr_failed`, `pr_opened`, `stale`. A revised patch creates a new immutable proposal; stale proposals cannot be submitted.

A resolved incident may still have an open investigation or pending PR. Recovery verification is a separate observation, not a PR state.

## Deployment topology

- **Local:** PostgreSQL, Redis, Prometheus, Alertmanager, OTel collector, Loki, Tempo and instrumented checkout/payment services via Docker Compose; Node processes via pnpm for hot reload. Kind is optional for Kubernetes event correlation.
- **Public replay:** frontend and read-only API backed by a curated incident replay, without service credentials or arbitrary execution access. Serve only sanitized recorded data through dedicated replay endpoints.
- **After MVP:** separate private control API, worker with network isolation, managed Postgres/Redis, restricted GitHub App installation and model gateway. Cloud deploy is explicit opt-in.

## Remediation execution boundary

The worker requests structured, allowlisted configuration actions supported by evidence; the deterministic patch engine checks current value and pinned base and materializes the diff. The worker creates proposals but cannot use GitHub write credentials during reasoning or verification. A separate execution boundary consumes an immutable, policy-checked patch and pinned dependency image, with no network or credentials. The privileged PR operation rechecks authorization, verification receipt, patch/base/policy identity and branch freshness before obtaining scoped GitHub write access. An uncertain GitHub result is reconciled by deterministic branch and PR identity before retry.

## Failure and resilience patterns

| Failure | Behavior |
| --- | --- |
| Repeated/out-of-order alert webhooks | unique dedupe event key and state transition guard |
| DB down | 503; Alertmanager retries, do not acknowledge delivery |
| Redis down | outbox remains pending; dispatcher retries with jitter |
| Metrics backend down | record gap, partial evidence, mark hypothesis uncertain |
| LLM 429/timeout | bounded retries with jitter + request budget, no fabricated RCA |
| GitHub rate limiting | respect Retry-After; retain pending approval job |
| Duplicate PR trigger | unique proposal key and GitHub branch name; look up existing PR before create |
| Worker crash mid-operation | idempotent jobs, leases and reconciliation |
| Client disconnect | server state in Postgres; replayable events on reconnect |
| Unexpected model output | Zod schema validation; reject unreferenced evidence IDs |

## Scale and capacity assumptions

MVP: 1–5 services; local baseline 5–20 RPS, optional load testing at 100–1000 RPS, 1 alert episode/minute, 1–5 concurrent investigations. Each incident collects at most 200 trace spans, 400 log lines and 10 metrics series into bounded evidence snapshots. A typical investigation should stay below 100 KB curated textual context; raw telemetry lives in its backend, not the Postgres incident row.

At 1000 incidents/day with 200 KB evidence metadata/snapshots each: roughly 200 MB/day logical data before indexes/replication (illustrative). Retention: evidence snapshots 14 days by default, audit trail 90 days, summaries 90 days; configurable with privacy requirements. Redis is not authoritative.

For 10x scale: separate alert ingestion from investigation, shard queues by tenant/project, use per-provider token buckets, batch telemetry lookups and cache immutable GitHub commit diffs. Postgres unique indexes enforce idempotency. Multi-region architecture is deferred; if introduced, choose one home region for each project to avoid split-brain writes; cross-region read-only replicas and backups provide recovery.

## UI data delivery

REST for durable CRUD, cursor-paginated incident lists. SSE for per-incident progress (`Last-Event-ID` and monotonically increasing event sequence), with polling fallback. Webhooks and worker events must never be the only data source for the UI.

## As built (30 Nov 2026)

Differences from the design above, and why:

- **GitHub:** the authenticated `gh` CLI on the worker host instead of a GitHub App ([ADR 0004](adr/0004-gh-cli.md)).
- **Logs:** checkout and payment push pino JSON lines straight to Loki (bounded buffer, 1 s flush)
  instead of the OTel logs pipeline. Traces still go through the OTel Collector to Tempo.
- **Lab traffic:** generated inside the worker process for the active run (bounded rate, stops on
  reset or TTL). A worker restart resumes it from the reconciler.
- **"Deployment":** the lab commits to the workload repo, then applies the committed value to the
  running checkout through a lab-only `/internal/config` endpoint and records a deployment
  observation (deployed SHA, previous SHA, compare URL). Merged PRs are deployed the same way by a
  lab reset. There is no container image build.
- **SSE:** the stream polls `incident_events` every 2 s and resumes from `Last-Event-ID`; the UI
  refreshes on each event.
- **Investigation scheduling:** one alert-driven investigation per incident (fixed job key);
  further attempts are explicit operator actions.
- **Not built:** Redis caching, Kubernetes/Kind, a reconciler for published-but-incomplete queue jobs.
