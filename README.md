# Project Reanimate

**From production alert to verified fix.**

Reanimate investigates production incidents and proposes verified fixes without handing production
control to an AI. A real alert becomes a durable incident. Reanimate gathers bounded evidence
(metrics, logs, traces, deployments, source diffs), asks a model for evidence-cited hypotheses,
and only for an evidence-supported configuration regression proposes a minimal patch. That patch is
verified in isolation, approved by a human against its exact identity, and opened as a draft PR.

![Incident Room](docs/assets/incident-room.png)

## Try it

| | |
|---|---|
| **Demo video** | **https://youtu.be/kapCVUyWxAY** (2:31) |
| **Write-ups** | [dev.to](https://dev.to/chandrakantdubey/i-built-an-ai-that-isnt-allowed-to-fix-production-kiro-built-it-with-me-jc7) · [Hashnode](https://bluerabbit.hashnode.dev/the-smoke-detector-had-no-sensor-vibe-coding-vs-specs-in-kiro) · [Medium](https://medium.com/@919chandrakant/green-tests-broken-app-how-a-kiro-spec-caught-what-vibe-coding-missed-4b855ab2521b) |
| **Live app** | **https://43-205-111-8.sslip.io** (hosted on AWS EC2 until the end of judging) |
| **No account needed** | [Replay A](https://43-205-111-8.sslip.io/replay/scenario-a) and [Replay B](https://43-205-111-8.sslip.io/replay/scenario-b): two real investigations recorded on the hosted demo |
| **Live lab** | Sign in with the judge account from the Devpost testing instructions, open **Incident Lab**, start a fault, and follow the incident: about 90 s to the alert, about 30 s for the diagnosis, then request, approve and open a real draft PR on [the workload repo](https://github.com/chandrakantdubey/reanimate-shop-workload/pulls) |
| **Limits** | One run at a time, 12 runs per day, a daily model token budget; unmerged demo PRs close after 24 h |

## Why Frankenstein

Monitoring, version control, language models and sandboxes normally belong to different tools and
different teams: dashboards say *that* something broke, Git says *what changed*, and an AI on its
own will happily guess. Reanimate stitches those parts into one body. Prometheus and Alertmanager
are the nerves, Loki, Tempo and OpenTelemetry the memory, Git the past, a schema-bound LLM the
brain, a credential-free sandbox the test bench and a human with GitHub the hand on the switch.
The parts are ordinary; making them agree on one piece of cited evidence, with a fix that a person
approves before anything changes, is the unusual part.

## What it does, measured

Two faults with the same symptom (checkout returns 504s, the same generic alert fires) and
different causes, run blind and in random order through the same pipeline
([full results](docs/evaluation/README.md)):

| Fault injected by the lab | Reanimate's diagnosis (gpt-6-luna) | Action | Outcome |
|---|---|---|---|
| A checkout deploy lowers the payment timeout 800 → 100 ms; payment still ~300 ms | "Checkout's payment timeout was reduced from 800 ms to 100 ms in the deployment shortly before the alert; payment processing takes about 300 ms, so checkout aborts first" | Restoration to the value at the previous deployed revision, verified, approved, [draft PR #8](https://github.com/chandrakantdubey/reanimate-shop-workload/pull/8) (30 Nov); on the hosted demo [PR #12](https://github.com/chandrakantdubey/reanimate-shop-workload/pull/12) | #8 merged by a human; alert resolved 64 s after the merge ([source](docs/evaluation/README.md#runs-on-3-dec-2026-hosted-demo-and-richer-prompt)) |
| Payment slows to ~1500 ms; checkout unchanged | "Payment processing reached 1500 ms … p95 rose from 0.344 s to 1.96 s, while checkout calls aborted at 800–803 ms" | Remediation withheld: no deployment supports a config change | Alert resolved after the dependency recovered |
| Metrics and traces unavailable to the investigator | `insufficient_evidence` | No model call, no patch | Gaps shown per source |

On the hosted demo (3 Dec 2026, [records](docs/evaluation/runs/)): detection took 75–85 s from
fault to incident and the diagnosis 25–35 s more, with one model call of 7.5–8.5k tokens (2.8–3.3k
in, 4.3–5.3k out), because the model receives data excerpts and must return an evidence-cited
timeline and a list of ruled-out causes. Both scenarios were classified correctly on every run
([results](docs/evaluation/README.md#runs-on-3-dec-2026-hosted-demo-and-richer-prompt)).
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

Prerequisites: Node 22, pnpm 10, Docker with Compose v2, and GitHub access for the lab and PRs
(`gh auth login`, or a fine-grained `GH_TOKEN` in `.env` scoped to the workload repo).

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
| `/incidents/:id` | Incident Room: progress strip with the next step, diagnosis, the AI's cited timeline and ruled-out causes, grouped evidence, actions, live updates |
| `/incidents/:id/proposals/:id` | Remediation Review: diff, identity, policy checks, oracle results, approval, PR |
| `/lab` | Incident Lab: readiness, fault controls, traffic, linked incident, reset |
| `/shop` | Reanimate Shop: synthetic checkout through the real services |
| `/replay/scenario-a`, `/replay/scenario-b` | Public read-only recordings of the two real investigations |

## Quality

| Check | Result |
|---|---|
| Unit, property-based (16 fast-check properties) and API integration tests (Vitest) | 118 passing ([log](docs/evaluation/test-run-2026-12-03.txt)) |
| Browser E2E with axe WCAG A/AA, desktop and 360 px (Playwright) | 24 passing locally; the 12 public-surface tests also against the live host |
| ESLint, strict TypeScript | clean |
| Secret scan (gitleaks, full history) | no leaks |
| CI | [`.github/workflows/ci.yml`](.github/workflows/ci.yml): lint, typecheck, tests with Postgres, public-replay E2E, gitleaks |

## Known limitations

- The verifier is a credential-free child process with a timeout and output cap. Network
  egress denial and CPU/memory limits need a container runner and are not enforced yet.
- Sign-in is a small built-in scheme (scrypt, server-side sessions, three roles, Origin checks,
  throttling) chosen for the hosted demo instead of OIDC; see [security](docs/SECURITY.md#auth-strategy).
  Controls are not hidden by role yet; a lower role sees the API's 403 message.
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
| Delivery | [Local development](docs/LOCAL_DEVELOPMENT.md), [Hosting (`deploy/`)](deploy/), [Roadmap](docs/ROADMAP.md), [Acceptance](docs/ACCEPTANCE.md), [Runbook](docs/runbooks/DEMO.md) |
| Kiro | [How Kiro was used](docs/competition/KIRO_USAGE.md), [`.kiro/`](.kiro/) specs, steering and hooks |

Architecture decisions: [control plane](docs/adr/0001-control-plane.md) ·
[durable scheduling](docs/adr/0002-outbox.md) · [human approval](docs/adr/0003-human-approval.md) ·
[gh CLI instead of a GitHub App](docs/adr/0004-gh-cli.md).

## License

[MIT](LICENSE)
