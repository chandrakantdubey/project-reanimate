# M6 — Release Readiness and Submission

## Purpose

Validate the complete application end-to-end, verify reproducible setup, security boundaries, and prepare the Kiroween 2026 submission.

## Requirements

### REQ-S01 — Clean-clone reproducibility
- WHEN a fresh clone runs the documented setup (README quick start)
- THEN the full stack starts and the application is functional without manual DB edits.
- Verified by running E2E twice from clean state.

### REQ-S02 — E2E scenario automation
- WHEN `pnpm test:e2e` runs
- THEN the full journey is automated: healthy traffic → fault injection (A) → alert → incident → investigation → proposal → approve → PR (real or recorded receipt).
- AND scenario B is verified to produce a distinct diagnosis without a patch.

### REQ-S03 — Security validation
- WHEN the negative test suite runs
- THEN: forged webhook 401; duplicate webhook no-op; poisoned log treated as data; dangerous patch rejected; unapproved PR blocked; sandbox network blocked; replay no writes.

### REQ-S04 — Public deployment (optional, requires authorization)
- WHEN (and only if) the user authorizes provisioning
- THEN the app is deployed publicly with read-only replay accessible.
- Live endpoints (lab controls, GitHub, model) remain protected.

### REQ-S05 — Competition submission package
- WHEN submission materials are prepared (in docs/competition/)
- THEN they include: accurate product description, evidence-based Kiro usage write-up, demo video script/outline (under 3 minutes), public GitHub repo link, recognized open-source license.
- AND no claims of eligibility or completion are made without verification.

### REQ-S06 — Documentation
- WHEN a new developer reads README.md and docs/LOCAL_DEVELOPMENT.md
- THEN they can set up, run, test, and troubleshoot the complete system.
- AND known limitations are documented honestly.

### REQ-S07 — Kiro usage artifact
- WHEN the development history is reviewed
- THEN .kiro/ contains genuine steering, specs, and hooks used throughout development.
- AND the Kiro usage write-up reflects actual usage, not fabricated.

## Acceptance criteria

- [ ] E2E passes twice from clean state.
- [ ] Negative/security suite green.
- [ ] README quick start works from clean clone.
- [ ] Submission checklist (docs/competition/SUBMISSION.md) completed.
- [ ] Demo video recorded (script validated).
- [ ] Known limitations documented.
