# Testing Strategy and Quality Gates

## Testing layers

| Layer | Tool | Scope |
|---|---|---|
| Unit | Vitest | Pure logic, state machines, evidence scoring, deduplication |
| Property-based | fast-check (via Vitest) | Alert dedup, incident episode keys, out-of-order events, proposal identity immutability, approval validity |
| Contract | Zod + schema assertions | API ↔ worker ↔ web shared types; model output schema |
| Integration | Vitest + testcontainers | PostgreSQL outbox, Redis/BullMQ, evidence store writes |
| Provider | Mock adapters | Prometheus, Loki, Tempo, GitHub, LLM failure modes |
| E2E (browser) | Playwright | Core user journeys: healthy traffic → fault → alert → incident → evidence → hypothesis → approve → PR |
| Security/negative | Vitest + Playwright | Forged webhook (401), oversized payload (413), duplicate webhook (1 incident), poisoned log treated as data, stale approval rejected, duplicate PR request → same PR |
| Accessibility | Playwright + axe-core | WCAG AA contrast, keyboard nav, 360 px layout |

## Critical property tests (must exist for P0)

- Repeated identical alert deliveries (10x) produce exactly one incident.
- Out-of-order `resolved` before `firing` does not corrupt incident state.
- Incident episode key is stable under re-encoding.
- Proposal identity (diff_hash + base_sha + policy_version) is immutable after verification.
- Approval only succeeds against `awaiting_approval` + matching version/hash triple.
- Lab run allows at most one active run per environment.

## CI gates (must all be green before merging)

1. `pnpm typecheck` — strict TypeScript, zero errors.
2. `pnpm lint` — ESLint zero warnings on critical rules.
3. `pnpm test:unit` — all unit + property tests pass.
4. `pnpm test:integration` — requires Postgres + Redis (via Docker).
5. `pnpm test:e2e` — requires full stack.
6. Dependency/secret scan.

## Never

- Mark a task complete because files were generated.
- Fabricate passing tests or test results.
- Use model-generated tests as the sole regression oracle.
- Skip negative/security tests.
