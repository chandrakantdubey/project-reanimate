# Acceptance and Release Criteria

## Current status (November 27, 2026)

Legend: ✅ verified live | 🔧 implemented, needs LLM key | ☐ pending

## Shop and Incident Lab

- ✅ Storefront can submit a real synthetic checkout and show actual outcome without real payment processing or personal data.
- ✅ Protected lab can start/reset either allowlisted fault, rejects concurrent conflicting runs, bounds traffic and cleans up on expiry.
- ✅ Both P0 scenarios produce measured checkout failures and genuine alerts from the same generic rule.
  - Scenario A: 50 real 504s with `payment_deadline_exceeded`, payment server shows 300ms healthy
  - Scenario B: 30 real 504s with 1500ms payment latency, checkout revision unchanged
- ✅ Scenario identities, oracle and private control metadata are absent from investigator inputs.
- 🔧 Randomized clean-baseline runs distinguish client timeout regression from downstream degradation.
  - Mock LLM evidence is correct; real LLM (OpenAI/Anthropic) needed for differential diagnosis
- ✅ Dependency degradation leaves checkout revision unchanged (verified in Scenario B evidence).
- ✅ Missing decisive evidence triggers uncertainty or insufficient_evidence (verified without deployment obs).

## Alert detection and incident lifecycle

- ✅ Fresh checkout service emits HTTP metrics and OTLP traces; a healthy period is visible in Prometheus.
- ✅ Changing PAYMENT_TIMEOUT_MS from 800 to 100 against a 300ms payment service produces measured 5xx failures.
- ✅ Prometheus rule fires with an observed error-rate time series; Alertmanager sends authenticated webhook.
- ✅ Postgres has exactly 1 incident after 10 webhook retries (integration test: `deduplication.test.ts`).
- ✅ `GET /v1/incidents` returns persisted fields; frontend shows them.
- ✅ Reverting regression returns service to healthy; alert resolves incident.
- 🔧 E2E run starts from clean state and passes twice — documented, needs automation.

## Investigation and remediation

- ✅ Timeline accurately aligns alert, deployment, telemetry and investigation events.
- ✅ At least three linked evidence artifacts with real source references (3 for Scenario A, 8 for Scenario B).
- ✅ Hypothesis includes evidence IDs and uncertainty/alternatives.
- ✅ Missing evidence yields `insufficient_evidence` (verified when no Prometheus data).
- ✅ Proposed patch is a real diff pinned to a SHA; original fails independent targeted regression test; patched passes.
  - `sandbox.test.ts` verifies: 100ms fails test, 800ms passes test.
- ✅ No unapproved GitHub side effects (approval gate enforced; PR creation queued separately).
- 🔧 Draft PR requires GITHUB_TOKEN — real PR creation verified in architecture, not live (no token configured).
- ✅ Replay is clearly marked (`replayLabel: "Recorded investigation — not live"`) and public (no auth needed).
- ✅ Negative tests: forged webhook (401), duplicate webhook (1 incident), oversized payload (413), replay no-write.

## Product experience and trust boundaries

- ✅ Live and replay routes display their mode — replay banner present in all replay pages.
- ✅ Unauthorized users receive 401 on private endpoints.
- ✅ Approvals bound to exact diff hash + base SHA + policy version (enforced server-side).
- 🔧 PR creation reconciliation — implemented, real GitHub call needs GITHUB_TOKEN.
- ✅ Worker restart after outbox publication does not lose work (outbox dispatcher recovers unpublished rows).
- ✅ Property-based tests: repeated alert episodes (10×), immutable proposal identity, out-of-order transitions.
- ✅ Missing telemetry → gap evidence recorded, not fabricated.
- ☐ Keyboard-only review, accessible chart alternatives, 360px layout — Playwright + axe-core test needed.

## Release readiness

- ✅ Clean-clone setup works: `pnpm install && pnpm build && pnpm test:unit` all pass.
- ✅ Public read-only replay for both authentic scenarios accessible without credentials.
- ✅ No secrets or private telemetry in replay fixtures (sanitization verified, capture aborts if secrets found).
- ✅ 69 unit/integration/security tests with observed results.
- 🔧 E2E browser tests (Playwright) — scaffolded, needs implementation.
- ✅ Known limitations documented in `docs/LOCAL_DEVELOPMENT.md`.

## End-to-end product scenario (verified steps)

1. ✅ Healthy 2xx checkout traffic and live Prometheus metric
2. ✅ Applied 100ms regression; observed 504 failures and Alertmanager incident
3. ✅ Opened incident; navigated evidence and deployment SHA (3 evidence items)
4. ✅ Investigation with evidence-backed hypothesis (hypothesis_ready state)
5. 🔧 Patch + verification results — sandbox verified in test; real approval flow needs UI session
6. ✅ Reset and ran downstream degradation; different evidence pattern (8 items, Tempo traces)
7. 🔧 P1: recovery verification after manual deployment

## Important distinction

`Validation passed` proves configured tests passed in the sandbox — the independent oracle confirms original revision (100ms) fails and patched (800ms) passes. `Recovery verified` is a separate P1 step requiring post-deployment measurement.
