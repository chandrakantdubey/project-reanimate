# Project Reanimate

**From production alert to verified fix.**

Reanimate investigates production incidents and proposes verified fixes without handing production
control to an AI. A real alert becomes a durable incident. Reanimate gathers bounded evidence
(metrics, logs, traces, deployments, source diffs), asks a model for evidence-cited hypotheses,
and only for an evidence-supported configuration regression proposes a minimal patch. That patch is
verified in isolation, approved by a human against its exact identity, and opened as a draft PR.

Built for Kiroween 2026 (Frankenstein category): it stitches together OpenTelemetry, Prometheus,
Alertmanager, Loki, Tempo, Git history, an LLM and a sandboxed verifier into one workflow.

![Incident Room](docs/assets/incident-room.png)

## What it does, measured

Two faults with the same symptom (checkout returns 504s, the same generic alert fires) and
different causes, run blind and in random order through the same pipeline
([full results](docs/evaluation/README.md)):

| Fault injected by the lab | Reanimate's diagnosis (gpt-6-luna) | Action | Outcome |
|---|---|---|---|
| A checkout deploy lowers the payment timeout 800 → 100 ms; payment still ~300 ms | "Checkout's payment timeout was reduced from 800 ms to 100 ms in the deployment shortly before the alert; payment processing takes about 300 ms, so checkout aborts first" | Restoration to the value at the previous deployed revision, verified, approved, [draft PR](https://github.com/chandrakantdubey/reanimate-shop-workload/pull/8) | Merged by a human; alert resolved 60 s after deploy |
| Payment slows to ~1500 ms; checkout unchanged | "Payment processing reached 1500 ms … p95 rose from 0.344 s to 1.96 s, while checkout calls aborted at 800–803 ms" | Remediation withheld: no deployment supports a config change | Alert resolved after the dependency recovered |
| Metrics and traces unavailable to the investigator | `insufficient_evidence` | No model call, no patch | Gaps shown per source |

Detection took 80–85 s from fault to incident; investigation took 15 s with one model call (~3.5k tokens).
This is a small controlled evaluation on one reference workload, not a claim of general accuracy.

## How it works

```mermaid
flowchart LR
  subgraph Shop[Reanimate Shop]
    SF[storefront] --> CO[checkout] -->|HTTP, deadline| PA[payment]
  end
  CO & PA -->|OTLP traces| OT[OTel Collector] --> TE[Tempo]
  CO & PA -->|logs| LO[Loki]
  PR[Prometheus] -->|scrape| CO & PA
  PR -->|CheckoutHigh5xx| AM[Alertmanager] -->|bearer webhook| API
  API[Fastify API] --> DB[(PostgreSQL + outbox)] --> W[Worker]
  W -->|bounded queries| PR & TE & LO
  W -->|deployed SHAs, compare| GH[(workload repo via gh)]
  W -->|redacted evidence bundle| LLM[OpenAI-compatible model]
  W -->|policy + oracle| SB[credential-free verifier]
  UI[Next.js] --> API
  Human((operator)) -->|approve exact diff, then request PR| UI
  W -->|draft PR, after approval| GH
```

- **Deterministic gathering, constrained interpretation.** Code collects bounded evidence and
  hashes every item. The model only interprets it, must return schema-valid JSON, and may cite
  only evidence IDs that exist. No metrics means `insufficient_evidence` without asking a model.
- **Blind investigation.** One generic alert rule and one prompt for every case. The scenario
  choice lives only in the lab controller; commits, deploy records and labels are neutral.
- **Evidence-derived remediation.** The proposed value is read from the config file at the
  previous deployed SHA, never from a constant. Deterministic policy: one allowlisted file and
  key, restoration only, diff touches nothing else.
- **Verified before approval.** An independent oracle (not model-written) must fail on the
  current value and pass on the proposed one.
- **Human authorization, twice.** Approval binds to diff hash + base SHA + policy version. Opening
  the PR is a separate request that rechecks every gate and branch freshness. Reanimate never
  merges, deploys or rolls back.
- **Durable and idempotent.** Transactional outbox, one investigation per alert episode, PR identity
  from repo + base + SHA + diff, retries reconcile with GitHub instead of duplicating.

## Quick start

Prerequisites: Node 22, pnpm 10, Docker with Compose v2, and `gh auth login` (for the lab and PRs).

```bash
pnpm install --frozen-lockfile
cp .env.example .env        # set REANIMATE_API_SECRET, ALERTMANAGER_WEBHOOK_SECRET; LLM_* optional
./scripts/dev-up.sh         # infra + build + API, worker, Shop, web; prints health
open http://localhost:3000
```

Run a scenario end to end from the terminal (same calls as the Lab page):

```bash
node scripts/scenario.mjs a --remediate --no-reset   # then review and merge the PR, reset from /lab
node scripts/scenario.mjs b --remediate
./scripts/dev-down.sh
```

Without `LLM_*` settings the worker uses a rule-based mock and labels its output as such.
Details: [local development](docs/LOCAL_DEVELOPMENT.md) and [lab runbook](docs/runbooks/DEMO.md).

## Product surfaces

| Route | Screen |
|---|---|
| `/` | Product entry and workflow |
| `/incidents` | Mission Control: incidents, filters, integration health |
| `/incidents/:id` | Incident Room: timeline, evidence, hypotheses, actions, live updates |
| `/incidents/:id/proposals/:id` | Remediation Review: diff, identity, policy checks, oracle results, approval, PR |
| `/lab` | Incident Lab: readiness, fault controls, traffic, linked incident, reset |
| `/shop` | Reanimate Shop: synthetic checkout through the real services |
| `/replay/scenario-a`, `/replay/scenario-b` | Public read-only recordings of the two real investigations |

## Quality

| Check | Result |
|---|---|
| Unit, property-based and API integration tests (Vitest, fast-check) | 78 passing |
| Browser E2E with axe WCAG A/AA, desktop and 360 px (Playwright) | 18 passing |
| ESLint, strict TypeScript | clean |
| Secret scan (gitleaks, full history) | no leaks |
| CI | [`.github/workflows/ci.yml`](.github/workflows/ci.yml): lint, typecheck, tests with Postgres, public-replay E2E, gitleaks |

## Known limitations

- The verifier is a credential-free child process with a timeout and output cap. Network
  egress denial and CPU/memory limits need a container runner and are not enforced yet.
- Live mode uses a single shared bearer secret; the web app proxy has no user login. Keep the
  live stack on localhost. Public exposure needs OIDC first.
- Remediation is limited to one allowlisted configuration key, by design.
- Evaluation covers two fault types on one workload; see [evaluation](docs/evaluation/README.md).
- Model choice was limited to the models this API key can access (6 of 63 listed).

## Documentation

| Area | Document |
|---|---|
| Product | [Requirements](docs/PRD.md), [Interface](docs/design/INTERFACE.md), [Incident Lab](docs/INCIDENT_LAB.md) |
| Engineering | [Architecture](docs/ARCHITECTURE.md), [Data model](docs/DATA_MODEL.md), [API](docs/API.md) |
| Intelligence | [Investigation engine](docs/AI_ENGINE.md), [Evaluation results](docs/evaluation/README.md) |
| Trust | [Security](docs/SECURITY.md), [Capacity and operations](docs/CAPACITY_AND_OPERATIONS.md) |
| Delivery | [Local development](docs/LOCAL_DEVELOPMENT.md), [Roadmap](docs/ROADMAP.md), [Acceptance](docs/ACCEPTANCE.md), [Runbook](docs/runbooks/DEMO.md) |
| Kiro | [How Kiro was used](docs/competition/KIRO_USAGE.md), [`.kiro/`](.kiro/) specs, steering and hooks |

Architecture decisions: [control plane](docs/adr/0001-control-plane.md) ·
[durable scheduling](docs/adr/0002-outbox.md) · [human approval](docs/adr/0003-human-approval.md) ·
[gh CLI instead of a GitHub App](docs/adr/0004-gh-cli.md).

## License

[MIT](LICENSE)
