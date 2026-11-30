# M1 — Detect: tasks

- [x] Shop services (storefront, checkout, payment) with real HTTP, configurable deadline and latency — `services/shop/*`
- [x] Prometheus metrics, OTLP traces with propagation across checkout → payment, Loki logs
- [x] Lab-managed bounded traffic (5 req/s default, ≤ 20) with unique synthetic order IDs — `apps/worker/src/jobs/lab.ts`
- [x] Generic alert rule on `checkout_requests_total` with a minimum request rate — `packages/infra/alert-rules.yml`
- [x] Alertmanager webhook with mounted bearer secret
- [x] Transactional ingest: incident upsert, alert event, timeline event, outbox — `packages/core/src/incident/repository.ts`
- [x] Deduplication: 10 identical deliveries → 1 incident; repeats after investigation start → no new investigation (tests)
- [x] Lab run lifecycle: baseline check, guarded transitions, one active run, TTL reset, incident linking
- [x] Incident list/detail API and Mission Control UI (E2E)
- [x] Verified live: fault → alert → incident in 80–85 s (docs/evaluation)
