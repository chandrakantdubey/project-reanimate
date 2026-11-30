# How Kiro was used

Reanimate was built inside the Kiro IDE with the Kiro agent doing the implementation, under the
direction of the project owner, who set the product direction (the `docs/` specifications), made the
decisions (which repo to target, which LLM endpoint, when to merge) and supplied credentials.
This page lists what was used and what it did, from the artifacts in this repository.

## Steering (`.kiro/steering/`)

Four always-included documents carried the project context into every agent turn:

| File | What it pinned down |
|---|---|
| `product.md` | blind investigation, human authorization, honest uncertainty, real telemetry, scope |
| `tech-stack.md` | stack, repo layout, canonical state machines |
| `security.md` | trust boundaries, ground-truth isolation, prohibited actions, remediation policy |
| `testing.md` | test layers, mandatory property tests, CI gates, "never fabricate results" |

Concrete effects: the agent rejected its own first prompt draft because it spelled out the two
scenarios (ground-truth leakage, `security.md`), kept remediation to one allowlisted key, and wrote
the evaluation as observed results with failures included (`testing.md`).

## Specs (`.kiro/specs/`)

Seven capability specs (M0 foundation through M6 release) with EARS-style requirements and
acceptance criteria. M0 has a design and task list; each later milestone has a task list that
records what was built and links the evidence, with open items left unchecked (verifier container
isolation, USD spend cap, hosted URL, video).

## Hooks (`.kiro/hooks/`)

| Hook | Trigger | Action |
|---|---|---|
| TypeScript Check on Save | PostFileSave `*.ts(x)` | `scripts/kiro-hooks/typecheck-changed.mjs`: typecheck only the package owning the file |
| Run Unit Tests on Test File Save | PostFileSave `*.test.ts` | run the unit/property suites, print the summary |
| Verify Task Completion | PostTaskExec | agent prompt: check the task against its acceptance criteria before moving on |
| Block commits that contain .env secret values | PreToolUse on shell | `scripts/kiro-hooks/secret-guard.mjs`: exit 2 if a staged diff or unpushed commit contains a `.env` secret value |

Honest note: the first version of the typecheck hook referenced a variable and a `package.json`
field that do not exist, so it never typechecked anything. It was replaced; both hook scripts were
tested with sample events (the secret guard blocked a staged LLM key with exit code 2).

## What the agent did

- Wrote the monorepo: contracts, persistence and outbox, Fastify API, BullMQ worker, three Shop
  services, Next.js UI, Docker Compose telemetry stack, tests, CI and scripts.
- Ran the system for real rather than stopping at green builds: started the stack, injected both
  faults through the lab, waited for real alerts, read the investigations, approved proposals and
  opened draft PRs through `gh`.
- Selected the model by measurement: probed which of the 63 listed models the key could use (6),
  replayed the stored evidence bundles against each, kept `gpt-6-luna`.

## Defects found by running it

Each was invisible to typecheck and unit tests and was found from a live run, a log or a screenshot:

| Defect | How it showed up |
|---|---|
| Prompt named the two scenarios and the discriminator | review against `security.md` |
| Alert rule queried a metric no service exported | alert never fired |
| Checkout injected the wrong trace context; payment never extracted it | traces had one span |
| Payment stopped processing when the caller aborted | server latency looked like the client deadline |
| No logs reached Loki | Loki evidence always empty |
| Repeated Alertmanager notifications started new investigations | duplicate investigations in the DB |
| PR head branch from the diff hash alone | second run collided with a merged PR; one orphan PR (closed with an explanation) |
| Model output truncated at the token cap | Scenario B investigation `failed` with a correct but cut-off answer |
| Mission Control and Incident Room crashed | HTTP 500 found by the first Playwright run |
| Tailwind never ran; unlayered reset removed all spacing | screenshot review |
| Two worker processes after a restart | traffic counters flickering |

## Not used

No MCP servers, Powers, custom agents or sub-agents were used for this build. The `gh` CLI and the
KodeKloud model endpoint are product integrations, not Kiro integrations.
