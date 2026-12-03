# How Kiro was used

Reanimate was built by the Kiro agent, mostly in the **Kiro IDE**, with the project owner setting
direction, making the decisions and holding the credentials. This page answers each question in
the Kiroween rules from the artefacts in this repository. Where something was not used, it says so.

- [Disclosure: what existed before Kiro](#disclosure-what-existed-before-kiro)
- [Kiro IDE and Kiro CLI](#kiro-ide-and-kiro-cli)
- [Custom agents](#custom-agents)
- [Agent hooks](#agent-hooks)
- [Spec-driven development, and how it compared with vibe coding](#spec-driven-development-and-how-it-compared-with-vibe-coding)
- [Steering](#steering)
- [MCP](#mcp)
- [Property-based testing](#property-based-testing)
- [Powers, Kiro Web, Kiro Crew](#powers-kiro-web-kiro-crew)
- [What running it for real caught](#what-running-it-for-real-caught)

## Disclosure: what existed before Kiro

- The product documents in `docs/` (PRD, architecture, security, incident lab) were first drafted
  with ChatGPT before any code existed. Kiro planned from them and wrote everything else.
- On 19 Nov 2026 an initial scaffold was committed (`7155b3d`). On 21 Nov it was handed over and
  removed (`0a14c2c`, "hand off implementation ownership to Kiro; keep direction only"). The code in
  the repository today was written by the Kiro agent after that.
- The git history is the original history; nothing was squashed.

## Kiro IDE and Kiro CLI

| Surface | Used for |
|---|---|
| **Kiro IDE** (agent chat, specs, hooks, steering) | All implementation: 8 milestone specs, the monorepo, tests, infrastructure, docs, the live runs and the EC2 deployment |
| **Kiro CLI** (`kiro-cli` 3.8.1) | Running the submission auditor headless from a terminal (`kiro-cli chat --agent submission-auditor-cli --no-interactive`). Output: [`audits/cli-submission-audit-2026-12-03.md`](audits/cli-submission-audit-2026-12-03.md). Limitation we hit: in non-interactive mode the CLI refused the agent's shell commands despite its `allowedCommands` list, so that run audited with file reads and search only |

The agent did not stop at green builds. It started the stack, injected both faults through the lab,
waited for the real alerts, read the investigations, approved proposals and opened real draft PRs,
then deployed the same thing to a public host and repeated the runs there.

## Custom agents

Two custom agents live in `.kiro/agents/`. Both are read-only (tools: read and shell, with
instructions that forbid edits), and both were used on this build, not just defined.

| Agent | What it does | What it actually changed |
|---|---|---|
| `security-reviewer` | Reviews a diff before it is exposed on the public host: auth, sessions, roles, network exposure, secrets, lab abuse limits. Reports by severity with file:line, the attack and the smallest fix | Findings and outcomes: [`audits/security-review-2026-12-03.md`](audits/security-review-2026-12-03.md). Its review of the hosted-demo work (M7) found a **Critical**: Next.js 15.3.3 was in the range of CVE-2025-66478, an unauthenticated remote-code-execution bug. We confirmed it against the Next.js advisory and upgraded to 15.5.29. It also found a **High**: root-run backup and compose scripts lived in a directory the app user could write, a path from app compromise to root. The deploy tree is now root-owned. Its Medium findings (an open redirect bypass with `/%09/`, a check-then-act race in the login throttle, the shop receiving the whole `.env`) were fixed; one (a per-account lockout) was declined on purpose and the reason recorded in `docs/SECURITY.md` |
| `submission-auditor` (+ `submission-auditor-cli`) | Checks the repo and submission against the Kiroween rules and judging criteria, item by item, PASS / FAIL / CANNOT VERIFY with evidence | Its first run (2 Dec, IDE; output not saved) flagged that `.kiro/agents` was untracked (fixed in `9f60258`), that this page claimed "no custom agents", that the README quoted a test count with no saved run behind it, and that the disclosure was missing. Its CLI run on 3 Dec ([saved](audits/cli-submission-audit-2026-12-03.md)) flagged unpushed commits, claims in this page with no file behind them, a token range that differed between two documents, and an unrecorded "resolved 60 s after merge"; each was fixed or backed with a source. The `-cli` twin reuses the same instructions file (`prompt: file://./submission-auditor.md`) |

Why custom agents: both jobs need a clean context. A reviewer that has just written the code tends
to agree with it; a fresh read-only agent with its own checklist found the two worst problems in the
hosted demo.

## Agent hooks

| Hook (`.kiro/hooks/`) | Trigger | What it automates |
|---|---|---|
| `typecheck-on-ts-save` | file save, `*.ts(x)` | `scripts/kiro-hooks/typecheck-changed.mjs` typechecks only the package that owns the saved file, so a type error shows up seconds after the edit instead of at the next full build |
| `unit-tests-on-test-save` | file save, `*.test.ts` | runs the unit and property suites and prints the summary |
| `verify-task-completion` | after a spec task runs | asks the agent to check the task against its acceptance criteria before moving on |
| `secret-guard-pre-shell` | before every agent shell command | `scripts/kiro-hooks/secret-guard.mjs` exits 2 (blocks the command) if a staged diff or an unpushed commit contains any value from `.env` |

How they changed the work: the secret guard matters because the agent itself commits and pushes.
Test with a staged secret: blocked with exit 2, naming only the variable
([`audits/secret-guard-test-2026-12-03.txt`](audits/secret-guard-test-2026-12-03.txt)). The first
version of the typecheck hook checked nothing because it read fields that do not exist; it was
replaced (compare the hook's history in git).

## Spec-driven development, and how it compared with vibe coding

`.kiro/specs/` holds eight milestone specs, M0 foundation to M7 hosted demo, each with requirements
(EARS-style acceptance criteria) and a task list; M0 and M7 also have a design.

The project used both styles, which made the comparison concrete:

- **M1–M6 were built conversationally** ("vibe coding" against the specs as reference). It was fast
  to get something running, but the specs drifted behind the code and several defects survived until
  a live run exposed them (see the table at the end): the alert rule queried a metric nobody
  exported, traces had one span, logs never reached Loki.
- **M7 (hosted demo) was executed task by task from its spec**: 11 tasks from migration to
  deployment, each closed only with evidence, with the open item (role-aware hiding of controls)
  left visibly open. The spec's acceptance checks became the live verification script: only ports
  22/80/443 reachable, `/internal` 404 through the proxy, 401 anonymous, 403 cross-origin, 429 on
  the throttle. Because the security review was a task in the spec (task 10) rather than an
  afterthought, it ran before anything was public.

What we would do again: write the acceptance checks first and make the last task "verify on the
real environment". The specs that ended with a live check caught real bugs; the ones that ended with
"tests pass" did not.

## Steering

Four always-included files in `.kiro/steering/` carry the project rules into every agent turn:

| File | What it pins down |
|---|---|
| `product.md` | blind investigation, human authorization, honest uncertainty, real telemetry, scope |
| `security.md` | trust boundaries, ground-truth isolation, prohibited actions, remediation policy |
| `tech-stack.md` | stack, repo layout, canonical state machines |
| `testing.md` | test layers, mandatory property tests, CI gates, "never fabricate results" |

The strategy that made the biggest difference was writing **prohibitions with reasons** rather than
preferences. "Scenario IDs must never enter model prompts" made the agent reject its own first
prompt draft, which named both scenarios and the discriminating signal. "Policy enforcement is
deterministic code, not LLM judgment" kept remediation to one allow-listed key checked in code.
"Never fabricate test results" is why the evaluation records include the failed and truncated runs.

## MCP

The AWS MCP server (`aws-mcp`, via `mcp-proxy-for-aws-cli`) was configured in the owner's Kiro user
settings for the deployment work. In practice the agent did the AWS steps (opening port 80 on the
security group, checking the instance, the credit balance and the hourly price) with the plain AWS
CLI, not through MCP, so we do not claim MCP contributed to the build. The product's own integrations
(the `gh` CLI for GitHub, an OpenAI-compatible model endpoint) are product code, not Kiro
extensions.

## Property-based testing

`.kiro/steering/testing.md` lists six invariants that must have tests. They are written with
fast-check (`@fast-check/vitest`) and run in `pnpm test:unit`; 16 properties in total:

| Invariant | Where | How |
|---|---|---|
| N identical alert deliveries give one incident | `packages/core/src/__tests__/deduplication.test.ts` | property: N identical deliveries yield one episode key and equal delivery keys; plus an API integration test that posts 10 deliveries and counts one incident |
| Episode key stable under re-encoding | `packages/contracts/src/__tests__/incident-key.test.ts` | properties: deterministic, always 64-char hex, different projects never collide |
| Out-of-order `resolved` before `firing` | `packages/core/src/__tests__/transitions.test.ts` | property over every status (total transition table) plus example tests for the out-of-order case and an API test that a resolved delivery creates no incident |
| Proposal identity immutable | `packages/core/src/__tests__/proposal-identity.test.ts`, `apps/worker/src/__tests__/config-edit.test.ts` | properties: diff hash and PR idempotency key are deterministic for the same identity |
| Approval only against `awaiting_approval` + matching triple | `apps/api/src/__tests__/approval.test.ts` | properties against the real API and Postgres: any change to version, diff hash, base SHA or policy version is refused with 409 and leaves the state alone; the exact identity is refused in every other state |
| At most one active lab run per environment | `apps/api/src/__tests__/approval.test.ts` | property: any pair of active statuses in one environment is rejected by the database (unique violation 23505) |

Role ordering for the hosted demo (viewer < operator < approver) is also property-tested
(`packages/core/src/__tests__/auth.test.ts`: reflexive, total, antisymmetric, transitive).

The last two rows were added late: the submission review found the invariants were enforced in code
and in a database index but had no test. We did not use the Kiro IDE's built-in property-based
testing feature; these are ordinary fast-check tests the agent wrote. Latest saved run:
`docs/evaluation/test-run-2026-12-03.txt`.

## Powers, Kiro Web, Kiro Crew

Not used. No Kiro Powers were installed and Kiro Web was not used. We did not build a Kiro Crew app
(it needs a separate app repository), so the Crew bonus is not entered.

## What running it for real caught

Each of these passed typecheck and unit tests and was found by a live run, a log, a screenshot or
the security reviewer:

| Defect | How it showed up |
|---|---|
| Prompt named the two scenarios and the discriminator | review against `security.md` |
| Alert rule queried a metric no service exported | alert never fired |
| Checkout injected the wrong trace context; payment never extracted it | traces had one span |
| Payment stopped processing when the caller aborted | server latency looked like the client deadline |
| No logs reached Loki | Loki evidence always empty |
| Repeated Alertmanager notifications started new investigations | duplicate investigations in the DB |
| PR head branch from the diff hash alone | second run collided with a merged PR; one orphan PR closed with an explanation |
| Model output truncated at the token cap | scenario B investigation `failed` with a correct but cut-off answer |
| Mission Control and Incident Room crashed | HTTP 500 in the first Playwright run |
| Tailwind never ran; an unlayered reset removed all spacing | screenshot review |
| Login redirect pointed at `https://localhost:3000` behind the proxy | the public-surface E2E run against the live host |
| Lab sometimes deployed the previous revision: right after its own commit, GitHub still returned the old branch head | recording the demo video: a fault run with 0% errors |
| Next.js 15.3.3 remote-code-execution advisory | `security-reviewer` agent |
| App user could edit scripts that root runs | `security-reviewer` agent |
