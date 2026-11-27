# Product Vision and Direction

## What Reanimate is

Reanimate is an AI-powered incident investigation and verified remediation platform: from production alert to verified fix. It connects operational telemetry, deployment history, source code, AI reasoning and secure execution into one incident workflow:

Detect → Correlate → Investigate → Explain → Propose → Verify → Approve → Remediate.

It is NOT a monitoring dashboard, chatbot, canned demo, or thin LLM wrapper. Every displayed value comes from persisted data, a measured signal, or an explicitly labelled recording.

## Primary user journey

An operator uses Incident Lab to introduce a controlled fault into the isolated Reanimate Shop workload. Real telemetry fires a real alert. Reanimate creates a durable incident, gathers bounded evidence (metrics, logs, traces, deployments, source diffs), produces schema-validated AI hypotheses with evidence citations, and — only for evidence-supported configuration regressions — proposes a minimal patch that is verified in an isolated runner, explicitly approved by a human, and opened as a real GitHub draft PR.

## Non-negotiable product properties

1. **Blind investigation.** The investigation engine must never receive scenario names, fault IDs, ground truth, expected remediation values, or lab controller metadata. One generic alert rule and one pipeline serve all scenarios. Ground truth lives only in the lab controller / evaluation boundary.
2. **Human authorization.** Approval and PR creation are separate, authorized actions bound to exact diff hash + base SHA + policy version. No automatic merge, deploy, or rollback, ever.
3. **Honest uncertainty.** When decisive evidence is missing, the product returns `insufficient_evidence` — it never fabricates evidence or produces an unjustified remediation.
4. **Real telemetry, not synthetic telemetry.** Synthetic transactions produce real HTTP calls, real latency, real errors, real logs, traces and metrics.
5. **Deterministic evidence gathering, constrained AI interpretation.** Code gathers and scores evidence deterministically; the LLM interprets a bounded, redacted evidence bundle under schema validation.

## Scope discipline

- P0: two mandatory scenarios (client timeout regression, downstream dependency degradation), insufficient-evidence handling, one verified remediation capability, public replay of both recordings, polished UI, reproducible setup.
- P1 (only after P0 is reliable): hosted live lab, third app-code regression scenario, Kind, topology visualization, recovery verification.
- The Shop is a small reference workload, not a second product. No inventory, carts, auth, or extra microservices on the critical path.

## Competition context

Built for Kiroween 2026 (Frankenstein category), deadline December 4, 2026 2:00 PM PT. Competition administration lives in `docs/competition/`, separate from product docs. Preserve authentic development history; document Kiro's contribution truthfully.

Full product documentation: `docs/PRD.md`, `docs/INCIDENT_LAB.md`, `docs/ROADMAP.md`, `docs/ACCEPTANCE.md`.
