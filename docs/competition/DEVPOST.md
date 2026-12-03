# Devpost submission text

Copy each block into the matching Devpost field. Fill the bracketed values yourself.
**Never put the judge password in this file or anywhere public.** It goes only in the private
"Testing instructions" field on Devpost.

## Project name

Reanimate

## Tagline (one line)

From production alert to verified fix: an AI that must cite its evidence, and a human who approves every change.

## Category and bonuses

- Category: **Frankenstein**
- Bonus: Blog post → https://dev.to/chandrakantdubey/i-built-an-ai-that-isnt-allowed-to-fix-production-kiro-built-it-with-me-jc7 · Social Blitz → https://www.linkedin.com/posts/chandra-kant-dubey_kiroweenhackathon26-share-7534319575480475648-_Kez/ · Best Demo is automatic
- Not entered: Startup, Student, Ghost of Kiroween Past, Kiro Crew

## Links

- Live app: https://43-205-111-8.sslip.io
- Code: https://github.com/chandrakantdubey/project-reanimate (MIT)
- Workload repo the AI opens PRs on: https://github.com/chandrakantdubey/reanimate-shop-workload
- Video: https://youtu.be/kapCVUyWxAY
- Blog: https://dev.to/chandrakantdubey/i-built-an-ai-that-isnt-allowed-to-fix-production-kiro-built-it-with-me-jc7 (also on [Hashnode](https://bluerabbit.hashnode.dev/the-smoke-detector-had-no-sensor-vibe-coding-vs-specs-in-kiro) and [Medium](https://medium.com/@919chandrakant/green-tests-broken-app-how-a-kiro-spec-caught-what-vibe-coding-missed-4b855ab2521b))
- Social: https://www.linkedin.com/posts/chandra-kant-dubey_kiroweenhackathon26-share-7534319575480475648-_Kez/ (also on [X](https://x.com/__chandrakant__/status/2128552887848673516))

## Inspiration

On-call engineers get woken by alerts that say *that* something broke, never *why*. The answer is
scattered across dashboards, logs, traces and Git history, and the tempting shortcut, letting an AI
"just fix production", is the one nobody should take. We wanted the AI to do the reading and the
reasoning while people keep the switch.

## What it does

Reanimate turns a real alert into a durable incident, gathers bounded evidence around it (metrics,
logs, traces, deployments and code diffs), and asks a language model to explain the cause. The model
must cite evidence IDs that exist in that investigation and return an evidence-cited timeline and a
list of causes it ruled out; any unknown citation is rejected. If the evidence is not enough, the
answer is "insufficient evidence", never a guess.

Only when the evidence shows a configuration regression does Reanimate propose a fix: one
allow-listed value, restored to what the previous deployed revision had. The fix is tested in a
credential-free sandbox against an independent regression test, a person approves the exact diff
hash, base commit and policy version, and a separate click opens a real draft pull request.
Reanimate never merges, deploys or rolls back.

The Incident Lab lets you break the demo shop on purpose. Two faults produce the same symptom
(checkout returns 504s, the same alert fires) and different causes:

- A deployed config change cuts checkout's payment deadline from 800 ms to 100 ms → Reanimate blames
  the change, verifies a one-line restore and opens a draft PR.
- The payment service slows to 1.5 s → Reanimate blames payment and **refuses** to patch checkout,
  because changing checkout would be wrong.

The investigation is blind: it never learns which fault was injected.

## How we built it

Built with Kiro, mostly in the Kiro IDE: eight milestone specs (`.kiro/specs`), four steering files
that carry the non-negotiable rules into every agent turn, four hooks (typecheck on save, tests on
save, task verification, and a pre-shell secret guard that blocks commits containing `.env`
values), and two custom agents: a security reviewer and a submission auditor, the latter also run
from Kiro CLI. The security-reviewer agent found the two worst problems before launch: a known
Next.js remote-code-execution advisory in our version and a root-escalation path in our deploy
scripts. Details: `docs/competition/KIRO_USAGE.md`.

Stack: TypeScript monorepo; Fastify + Zod API; BullMQ worker with a PostgreSQL transactional outbox;
Next.js UI; three plain Node services (storefront, checkout, payment) instrumented with
OpenTelemetry; Prometheus, Alertmanager, Loki and Tempo; GitHub through a fine-grained token;
any OpenAI-compatible model (gpt-6-luna, chosen by measuring the models our key could use).
Hosted on one EC2 instance behind Caddy with HTTPS, sign-in, roles, Origin checks and abuse limits.

## Challenges

- Bugs that every test missed and only a live run exposed: an alert rule on a metric nobody
  exported, traces with one span, logs that never reached Loki, a payment service that stopped
  working the moment the caller gave up.
- Keeping the investigation honestly blind: our first prompt named both scenarios; the steering
  rules made the agent throw it away.
- Making a public demo safe: sign-in, a CSRF Origin check, login throttling, daily run and token
  budgets, automatic closing of stale demo PRs, and a host where the app user cannot touch
  anything root runs.

## Accomplishments

- Both scenarios classified correctly on every completed gpt-6-luna run, including eight runs on
  3 Dec (six on the public host), each with one model call of 7.5–8.5k tokens once data excerpts
  were added. One earlier run failed on a truncated answer; it is in the records.
- Real draft PRs on a real repository, created only after a passing sandbox check and a human
  approval of the exact diff.
- 118 unit, property and API tests and 24 browser tests with accessibility checks; CI with a secret
  scan.

## What we learned

The model was the easy part. The hard part was everything that makes its answer trustworthy:
collecting evidence deterministically, rejecting citations that do not exist, saying "I don't
know" when the data is missing, and binding the human approval to exactly what was tested.
Spec-driven work with a live check as the last task caught bugs that "tests pass" did not.

## What's next

More fault types and services, container isolation for the verifier, OIDC sign-in, and connecting
real customer telemetry instead of the reference shop.

---

## Testing instructions (private field; paste and add the password)

```
Live app: https://43-205-111-8.sslip.io
Sign in: judge@reanimate.demo / [password from /root/reanimate-accounts.txt on the server]

No account needed: open Replay (A and B) to see two recorded investigations.

Live run (about 4 minutes):
1. Sign in, open "Incident Lab".
2. Click "Start this fault" on "Client timeout regression".
   Real traffic flows; after ~90 s a real Prometheus alert fires and a green
   "Open the incident" button appears.
3. In the incident, the progress strip shows each step and what to do next.
   Read the diagnosis and "How the AI reached it" (every step cites evidence).
4. Click "Request a verified fix", then "Open the proposed fix".
   Check the sandbox result, click "Approve exact diff", then "Create draft PR".
   The PR appears on github.com/chandrakantdubey/reanimate-shop-workload.
5. Back in Incident Lab, click "Reset". The alert clears within ~90 s.
6. Try "Downstream dependency degradation": same symptoms, and Reanimate
   correctly refuses to patch checkout.

Limits on the shared account: one run at a time, 12 runs per day, a daily model
token budget. Demo PRs that nobody merges are closed automatically after 24 h.
Nothing is ever merged or deployed by Reanimate.
```
