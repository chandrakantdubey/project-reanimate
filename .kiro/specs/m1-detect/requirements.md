# M1 — Incident Detection and Lifecycle

## Purpose

A real fault in the Shop workload fires a real Alertmanager alert, which creates exactly one durable, deduplicated incident viewable in the product UI.

## Requirements

### REQ-D01 — Shop services
- WHEN the Shop stack starts
- THEN the storefront (port 3010) renders product catalog; checkout (port 3011) accepts POST /checkout; payment (port 3012) accepts POST /process.
- AND checkout calls payment over real HTTP with a configurable deadline (PAYMENT_TIMEOUT_MS, default 800).
- AND payment processes requests with configurable artificial latency (PAYMENT_LATENCY_MS, default 300).

### REQ-D02 — Shop instrumentation
- WHEN checkout processes requests
- THEN it emits Prometheus metrics: `checkout_requests_total{status}`, `checkout_duration_seconds{status}`.
- AND it emits OTLP traces to the OTel collector with trace context propagated to payment.
- WHEN payment processes requests
- THEN it emits `payment_requests_total{status}`, `payment_duration_seconds`.
- AND emits server-side spans even when the checkout caller has timed out.

### REQ-D03 — Traffic generator
- WHEN the lab controller starts a run
- THEN a bounded traffic generator sends synthetic checkouts at a configurable RPS (default 10, max 20).
- AND each request has a unique synthetic order ID (no PII, no real payment credentials).
- AND the generator stops on run reset or expiry.

### REQ-D04 — Alert rule
- WHEN checkout 5xx ratio exceeds 20% over a 1-minute window with at least 5 requests
- THEN Prometheus fires a `CheckoutHigh5xx` alert with labels `service=checkout, environment=demo, severity=critical`.
- AND the alert uses a generic name that does not identify the fault scenario.

### REQ-D05 — Alertmanager webhook
- WHEN Prometheus alert fires
- THEN Alertmanager sends an authenticated POST to `/internal/alerts` with standard payload.
- AND retries up to 3 times on non-2xx responses.

### REQ-D06 — Webhook ingestion
- WHEN a valid authenticated webhook arrives at `/internal/alerts`
- THEN the API responds 202.
- AND within one SQL transaction: creates/updates the incident, appends an alert_event, appends an outbox row.
- AND if the database is unavailable, responds 503 (Alertmanager will retry).

### REQ-D07 — Incident deduplication
- WHEN the same alert episode fires multiple times (same fingerprint + startsAt)
- THEN exactly one incident record exists after all deliveries.
- AND each delivery creates one alert_event with a unique event_key (no duplicates).
- Property test: 10 identical webhook deliveries → exactly 1 incident, 10 alert_events (or 1 idempotent).

### REQ-D08 — Outbox dispatch
- WHEN an outbox row exists
- THEN the dispatcher claims it with SELECT FOR UPDATE SKIP LOCKED, enqueues a BullMQ job with a stable ID, and marks the row published.
- AND if the dispatcher crashes before marking, the row remains and is retried.

### REQ-D09 — Incident lifecycle
- WHEN a `resolved` alert arrives for an active incident
- THEN the incident transitions to `resolved` and is preserved in history.
- WHEN a `resolved` alert arrives before `firing` (out-of-order)
- THEN the incident state is NOT corrupted.
- State transitions are validated: firing→acknowledged→resolved; firing→resolved.

### REQ-D10 — Incident list/detail API
- WHEN `GET /v1/incidents` is called (authenticated)
- THEN it returns a cursor-paginated list of incidents with status, service, environment, severity, onset.
- WHEN `GET /v1/incidents/:id` is called
- THEN it returns full incident detail including alert metadata.

### REQ-D11 — Lab run management
- WHEN `POST /v1/lab/runs` is called with an allowlisted scenario selector
- THEN a lab run is created in the `preparing` state with a unique run ID and TTL (5 min default).
- IF a conflicting active run exists for the same environment, respond 409.
- WHEN `POST /v1/lab/runs/:id/reset` is called
- THEN traffic stops, the checkout revision and payment latency are restored to baseline, and the run transitions to `resetting` → `idle`.
- Lab controller stores scenario ground truth in a private field inaccessible to investigator endpoints.

### REQ-D12 — UI: Incident list
- WHEN a user visits /incidents in the web app
- THEN they see a list of real persisted incidents with correct severity, service, environment, and onset time.
- AND the UI shows integration health (whether Prometheus, Loki, Tempo are reachable).

## Acceptance criteria

- [ ] Healthy Shop traffic at 10 RPS shows <1% errors in Prometheus.
- [ ] Changing PAYMENT_TIMEOUT_MS to 100 against 300ms payment produces measured 5xx failures within 30s.
- [ ] Prometheus alert fires; Alertmanager delivers webhook to /internal/alerts.
- [ ] After 10 webhook retries: exactly 1 incident in Postgres.
- [ ] GET /v1/incidents returns the incident; web UI shows it.
- [ ] Reverting timeout to 800 resolves the alert and transitions incident to resolved.
- [ ] Lab reset stops traffic and restores baseline.
- [ ] Property test: 10 identical deliveries → 1 incident.
