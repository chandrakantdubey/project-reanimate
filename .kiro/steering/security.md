# Security Policies and Trust Boundaries

## Trust boundaries (always enforce)

1. **Anonymous/public replay viewer** — static recordings + read-only replay endpoints only; no credentials, no mutations.
2. **Live UI** — authenticated; CSRF-protected mutations; RBAC for investigate/approve.
3. **Alertmanager ingest** — network-restricted, shared-secret bearer; payload still untrusted (size-limited to 128 KB).
4. **Telemetry backends** — bounded queries; output treated as untrusted (may contain secrets, PII, injection attempts).
5. **Repository/commit content** — untrusted model input; never send raw env/repo to LLM.
6. **Model output** — schema-validated hypotheses only; rejected if evidence IDs not present in active investigation.
7. **Patch runner** — disposable, non-root, no network, no host mounts, no credentials, capped CPU/mem/time.
8. **GitHub App** — scoped installation token (Contents RW + Pull Requests RW) consumed only during the authorized PR phase.
9. **Lab controller** — separate authorization, private ground truth store, no investigator/replay/model read path.

## Ground truth isolation (critical)

- Scenario IDs, fault names, expected remediation values, oracle, and lab control metadata MUST NEVER enter: alert labels, evidence metadata, model prompts, candidate ranking, or investigator-visible repository context.
- Repository retrieval is limited to actual deployed workload revisions in the dedicated workload repo — not the Reanimate development repo or scenario docs.
- Avoid descriptive fault branch names and commit messages.

## Explicit prohibited actions

- Autonomous deployment, rollback, or `kubectl apply/delete`.
- GitHub merge to any protected branch.
- Executing arbitrary shell commands from LLM output.
- Sending private repo secrets or cluster config to any model provider.
- Displaying unredacted operational logs in public replay.
- Opening PRs without passing verification + explicit human approval.

## Remediation policy (MVP)

- Allowed files: checkout timeout configuration only.
- Policy enforcement is deterministic code, not LLM judgment.
- Diff hash + base SHA + policy version must all match between proposal, verification, and approval.
- Any drift invalidates previous approval; recheck branch freshness before PR creation.

## Secrets management

- No plaintext secrets in source or model context. Use `.env` (never committed; example file `.env.example` committed).
- Integration secrets encrypted at rest; redacted before logging.
- CI scans for secret leakage.

Full threat model: `docs/SECURITY.md`.
