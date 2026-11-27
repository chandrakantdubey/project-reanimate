# M5 — Product Experience and Public Replay

## Purpose

Deliver the complete, polished product UI: landing page, Mission Control, Incident Room, Incident Lab, Remediation Review, and authentic public replay for both recorded scenarios.

## Requirements

### REQ-X01 — Product landing page (/)
- WHEN an anonymous user visits /
- THEN they see: product identity (Reanimate), workflow overview (Detect → Remediate), clear entry points to Replay, Lab, Shop, and sign-in.
- AND the page loads and is accessible without credentials.

### REQ-X02 — Mission Control (/incidents)
- WHEN an authenticated user visits /incidents
- THEN they see: incident list with severity, service, environment, onset, investigation progress; filters for status/service/severity/environment; integration health indicators (Prometheus, Loki, Tempo, GitHub).
- AND the list reflects actual persisted incidents (never fabricated).

### REQ-X03 — Incident Room (/incidents/:id)
- WHEN a user opens an incident
- THEN the layout shows: header (severity, service, env, onset, status, investigation progress), chronological timeline, evidence tabs (metrics, traces, logs, changes), hypothesis cards, investigation action controls.
- AND hypothesis cards clearly label AI interpretation vs. observed facts.
- AND evidence items open source-linked excerpts with timestamps.
- AND loading/error/empty states are designed (not broken layouts).

### REQ-X04 — Incident Lab (/lab)
- WHEN an authorized lab operator opens /lab
- THEN they see: environment readiness status, current run status, traffic metrics, start/reset controls for allowlisted scenarios.
- AND scenario names and ground truth are NOT shown to replay viewers or investigator-role users.
- AND conflicting run start → shows 409 inline, not broken.

### REQ-X05 — Remediation Review (/incidents/:id/proposals/:proposalId)
- Covered by REQ-R08; this spec adds: the page is only reachable when a proposal exists; 404 otherwise.

### REQ-X06 — Visual identity
- WHEN any page loads
- THEN it uses the Reanimate visual system: near-black graphite surfaces, green (healthy), amber (warning), crimson (firing/error), violet (AI interpretation).
- AND typography: 14-16px body, 12px minimum secondary, monospace for SHAs/code.
- AND the product logo and name are present on every page.

### REQ-X07 — Accessibility
- WHEN any core page is tested with axe-core in Playwright
- THEN there are zero critical WCAG AA violations.
- AND all interactive elements are keyboard-reachable.
- AND the layout renders usably at 360px viewport width.

### REQ-X08 — Public Replay (/replay/:slug)
- WHEN an anonymous user visits /replay/scenario-a or /replay/scenario-b
- THEN they see a persistent read-only replay banner ("Recorded investigation — not live").
- AND they can explore: timeline, evidence tabs, hypothesis cards, verification results, PR receipt.
- AND no write action (approve, start run, create PR) is available.
- AND no live credentials, model calls, or sandbox execution are invoked.
- AND the replay data comes from a sanitized static fixture (not a live DB query with credentials).

### REQ-X09 — Replay coverage
- WHEN both P0 scenarios have been run end-to-end (live)
- THEN authentic sanitized recordings are captured and committed to the replay fixture store.
- AND each recording includes: incident, timeline events, evidence (redacted), hypotheses, verification results (Scenario A only), PR receipt (Scenario A only).

### REQ-X10 — SSE live progress
- WHEN a user has the Incident Room open during an active investigation
- THEN investigation stage updates arrive via SSE within 2 seconds of worker state changes.
- AND on reconnect, the client resumes from Last-Event-ID without missing events.

## Acceptance criteria

- [ ] Landing page loads without auth; clearly explains product and links to replay.
- [ ] /replay/scenario-a and /replay/scenario-b load without credentials.
- [ ] Replay banner is visible; no mutation controls are active.
- [ ] axe-core scan of Incident Room and Mission Control: zero critical violations.
- [ ] 360px layout: Incident Room readable with single-column ordering.
- [ ] Keyboard-only: can navigate incident list, open incident, view evidence, all without mouse.
- [ ] All displayed metrics/timestamps match persisted data (no fabricated values).
- [ ] Live investigation progress updates in <2s.
