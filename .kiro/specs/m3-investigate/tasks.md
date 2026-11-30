# M3 — Investigate: tasks

- [x] OpenAI-compatible adapter (`LLM_BASE_URL/LLM_API_KEY/LLM_MODEL`), `llm:check`
- [x] Generic prompt without scenario-specific guidance; evidence wrapped as untrusted data
- [x] Zod validation + evidence-ID validation; schema repair on retry; truncation detection; ≤ 3 calls
- [x] Deterministic `insufficient_evidence` without metrics (no model call)
- [x] Exact prompt and validated output stored per investigation (migration 003)
- [x] SSE progress stream with resume
- [x] Blind randomized runs: A and B diagnosed correctly with gpt-6-luna; C abstains; poisoned log ignored
- [x] Model comparison over stored prompts — `apps/worker/src/llm/eval.ts`, docs/evaluation
- [ ] Currency-based spend cap (call and token limits are enforced; USD cap is not)
