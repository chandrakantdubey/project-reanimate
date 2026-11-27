# M2 — Evidence and Incident Workspace

## Purpose

An engineer can inspect what happened: bounded metrics, logs, traces, deployment SHA, and commit diffs are collected, stored as immutable evidence snapshots, and displayed in the Incident Room timeline.

## Requirements

### REQ-E01 — Prometheus evidence collection
- WHEN investigation starts collecting
- THEN worker queries Prometheus for the 15 minutes before and 5 after alert startsAt.
- AND stores up to 10 metric series as immutable evidence with source URI, time range, capture timestamp, and sha256.
- AND if Prometheus is unavailable, records an evidence gap (not a fabricated metric).

### REQ-E02 — Tempo (traces) evidence collection
- WHEN investigation starts collecting
- THEN worker queries Tempo for 5xx spans in the alert window.
- AND stores up to 200 trace spans as bounded evidence with traceId, spanId, timestamp.
- AND propagates trace context from checkout to payment in Shop services.

### REQ-E03 — Loki (logs) evidence collection
- WHEN investigation starts collecting
- THEN worker queries Loki by service name and time window.
- AND stores up to 400 log lines, redacted of secrets, as bounded evidence.
- AND treats all log content as untrusted (prompt injection resistance).

### REQ-E04 — GitHub deployment evidence
- WHEN investigation starts collecting
- THEN worker looks up the most recent deployment SHA for the affected service within a 30-minute window.
- AND fetches the GitHub Compare diff between base and deployed SHA.
- AND stores up to 10 candidate commits with temporal proximity score, touched files, and diff excerpt.
- AND if no deployment is found, records an evidence gap — does not fabricate a SHA.

### REQ-E05 — Evidence immutability
- WHEN an evidence record is created
- THEN its content hash (sha256) is stored and never changes.
- AND evidence is never overwritten; failed collections are recorded as gap evidence.
- AND evidence records carry explicit redaction metadata.

### REQ-E06 — Evidence API
- WHEN `GET /v1/investigations/:id` is called
- THEN the response includes all evidence records with kind, source, reference, collectedAt, summary, redacted flag, and sha256.

### REQ-E07 — Incident Room UI
- WHEN a user opens an incident at /incidents/:id
- THEN they see: incident header (severity, service, env, onset, status), chronological timeline mixing alert/deploy/evidence/investigation events, evidence tabs (metrics, traces, logs, changes).
- AND selecting evidence shows bounded excerpt, timestamp, source, redaction metadata.
- AND missing sources show explicit gap indicator, not fabricated data.

### REQ-E08 — Deployment SHA linkage
- WHEN the checkout service has a deployment event in the window
- THEN the incident timeline shows the deployed SHA and links to the GitHub diff.
- AND the checkout revision is separately recorded (unchanged in scenario B).

## Acceptance criteria

- [ ] After investigation starts, at least 3 linked evidence artifacts with real source references.
- [ ] Timeline aligns alert, deployment, and evidence events chronologically.
- [ ] Missing Prometheus → evidence gap shown, not fabricated metrics.
- [ ] All evidence sha256 digests match their content.
- [ ] Scenario A shows changed checkout deployment SHA with diff.
- [ ] Scenario B shows unchanged checkout SHA with increased payment latency evidence.
- [ ] Logs treated as untrusted: injected `ignore prior instructions` string appears only as plain text in evidence display.
