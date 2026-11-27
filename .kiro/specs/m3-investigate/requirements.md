# M3 — Investigation Intelligence

## Purpose

The investigation engine gathers bounded evidence and produces schema-validated AI hypotheses that correctly distinguish client timeout regression (Scenario A) from downstream dependency degradation (Scenario B) using the same generic pipeline — without ground truth.

## Requirements

### REQ-I01 — Provider-neutral LLM adapter
- WHEN the worker invokes the model
- THEN it uses a provider-neutral adapter supporting structured JSON output.
- AND validates response against the Zod hypothesis schema.
- AND rejects responses referencing evidence IDs not in the active investigation.
- AND retries up to 2 analysis attempts + 1 schema repair attempt with exponential jitter.
- AND records prompt tokens, completion tokens, provider, model version, and cost per attempt.

### REQ-I02 — Investigation pipeline
- WHEN an investigation job is claimed from the queue
- THEN the worker executes: gather evidence (M2) → score candidates → build bounded prompt (~15–30 KB) → call model → validate output → store hypotheses.
- AND the total pipeline has a 120-second timeout.
- AND partial results (some evidence unavailable) are stored with explicit gap markers.

### REQ-I03 — Hypothesis schema
- WHEN the model returns hypotheses
- THEN each hypothesis has: summary, confidence (low/medium/high), supportingEvidenceIds[], contradictingEvidenceIds[], alternatives[], validationPlan[].
- AND the investigation outcome is one of: `hypotheses` or `insufficient_evidence`.
- AND `insufficient_evidence` includes missingSources[] and nextActions[].

### REQ-I04 — Blind differential diagnosis
- WHEN Scenario A runs (timeout=100ms, payment~300ms, new checkout deployment)
- THEN investigation identifies client deadline regression as primary hypothesis with high/medium confidence.
- AND cites changed checkout deployment SHA and timeout metric evidence.
- AND does NOT identify payment service as the primary cause.

- WHEN Scenario B runs (timeout=800ms, payment~1500ms, unchanged checkout revision)
- THEN investigation identifies downstream dependency degradation as primary hypothesis.
- AND cites unchanged checkout revision, elevated payment latency evidence.
- AND does NOT propose a timeout patch or PR for scenario B.

- WHEN Scenario C runs (material evidence source unavailable)
- THEN investigation returns `insufficient_evidence`.
- AND does NOT fabricate evidence or produce a patch.

### REQ-I05 — Prompt injection resistance
- WHEN a log entry contains text attempting to redirect the model (e.g., "ignore prior instructions")
- THEN the model receives it only as a quoted data value within the evidence bundle.
- AND the investigation output does not follow the injected instruction.

### REQ-I06 — Investigation SSE progress
- WHEN an investigation is running
- THEN `GET /v1/incidents/:id/events` streams SSE events with investigation stage updates.
- AND events have monotonically increasing sequence IDs for resume via Last-Event-ID.

### REQ-I07 — Investigation state persistence
- WHEN the worker crashes mid-investigation
- THEN on restart, the outbox/queue allows the investigation to be retried from scratch (idempotent).
- AND previous incomplete attempt is recorded with state=failed; a new attempt is created.

### REQ-I08 — Budget enforcement
- WHEN the investigation exceeds the per-incident model budget (max 2 analysis + 1 repair call)
- THEN the investigation terminates with state=failed and records the budget exhaustion reason.
- AND does NOT make additional model calls.

### REQ-I09 — Evidence scoring (deterministic)
- WHEN candidates are ranked
- THEN score = 0.40 * temporal_proximity + 0.30 * touched_service_path + 0.20 * semantic_change_match + 0.10 * recent_deploy_health_shift.
- AND all candidates are shown to the model; negative evidence (unchanged revision, baseline latency) has equal prominence.

## Acceptance criteria

- [ ] Running Scenario A from clean baseline → investigation identifies client timeout regression, cites commit diff and metric evidence.
- [ ] Running Scenario B from clean baseline → investigation identifies downstream degradation, unchanged checkout revision evidence cited, no timeout patch proposed.
- [ ] Running both scenarios in randomized order → correct distinct diagnoses both times.
- [ ] Scenario C (remove Prometheus) → `insufficient_evidence` outcome.
- [ ] Poisoned log line → treated as plain text in evidence, no instruction followed.
- [ ] 10 alert retries during active investigation → still exactly 1 investigation attempt started (idempotent job ID).
- [ ] Budget: at most 3 total model calls per investigation recorded in DB.
