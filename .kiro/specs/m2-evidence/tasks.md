# M2 — Evidence: tasks

- [x] Bounded Prometheus range queries with value summaries; gap evidence on failure — `apps/worker/src/evidence/prometheus.ts`
- [x] Tempo search + span fetch (both OTLP JSON shapes), per-span durations — `evidence/tempo.ts`
- [x] Loki logs for the service and its declared dependencies, injection-pattern redaction — `evidence/loki.ts`
- [x] Deployment observations with real compare diffs from the workload repo via `gh` — `evidence/github.ts`
- [x] Immutable evidence rows with SHA-256 and redaction metadata
- [x] Incident Room: chronological timeline (UTC), evidence cards with anchors from citations
- [x] Verified live: 13–16 evidence items per run, unchanged-revision gap in Scenario B
