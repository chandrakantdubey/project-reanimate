<!--
Hashnode fields (set in the editor, not part of the body):
  Title:     Fourteen bugs that passed every test
  Subtitle:  A post-mortem from building an AI incident investigator for the Kiroween 2026 hackathon
  Tags:      kiro, ai, debugging, observability, devops
  Cover:     https://raw.githubusercontent.com/chandrakantdubey/project-reanimate/main/docs/assets/incident-room.png
  Canonical: leave empty if this is your first copy; otherwise the dev.to URL
Delete this comment block before publishing.
-->

*Written for the Kiroween 2026 hackathon. Built with Kiro.*

I built [Reanimate](https://github.com/chandrakantdubey/project-reanimate), a system that takes a
real production alert, gathers metrics, logs, traces and deployment diffs, asks an LLM to explain the
cause with citations, and only then proposes a fix that a human approves. Two-minute tour:

%[https://youtu.be/kapCVUyWxAY]

It has 118 unit, property and API tests, 24 browser tests with accessibility checks, strict
TypeScript and a linter that complains about everything. All green. And here are fourteen bugs that
sailed straight through all of it.

None of these were caught by a test. They were caught by running the thing for real and looking at it.

## 1. The alert that could never fire

**Symptom:** I broke the shop. Checkout returned 504s. Nothing happened.
**Cause:** the Prometheus alert rule queried a metric name that no service exported. A rule over an
empty series is a perfectly valid rule. It is just permanently calm.
**Lesson:** an alert rule needs a test that makes it fire.

## 2. Traces with one span

**Symptom:** every trace in Tempo was a lonely single span.
**Cause:** checkout injected the wrong trace context header, and payment never extracted one anyway.
Two services, two halves of a story, no shared plot.
**Lesson:** "tracing is enabled" and "traces connect" are different claims.

## 3. The evidence that lied

**Symptom:** in the timeout scenario, payment's own latency looked like the client deadline.
**Cause:** payment stopped processing the moment checkout gave up and closed the connection. So its
server-side latency measured *when the caller left*, not how long the work took. The one number that
separates "client too impatient" from "server too slow" was contaminated.
**Fix:** payment finishes the work and logs "completed after caller disconnected". That log line ended
up being some of the most useful evidence the model gets.

## 4. Logs into the void

**Symptom:** Loki evidence was always empty.
**Cause:** no logs reached Loki. At all. The investigation had been politely reasoning without one of
its senses.

## 5. Alertmanager keeps reminding you

**Symptom:** duplicate investigations for one incident.
**Cause:** Alertmanager re-sends firing alerts on its repeat interval, and each delivery started a new
investigation. The dedup of *incidents* worked; the dedup of *work* didn't. There's now an integration
test that a repeated delivery after the investigation started queues nothing.

## 6. The pull request that collided with its own past

**Symptom:** the second run of the same fix failed to open its PR.
**Cause:** the PR head branch was derived from the diff hash alone. The same one-line fix on a new base
commit produced the same branch name as an already-merged PR. One orphan PR, closed with an apology.
**Fix:** the branch includes the base commit. There's a regression test with the exact case.

## 7. A correct answer, cut off mid-sentence

**Symptom:** scenario B's investigation `failed`.
**Cause:** the model's answer was right and the JSON was truncated at a 1,500-token output cap on all
three attempts. Schema validation, doing its job, rejected a correct diagnosis.
**Fix:** detect `finish_reason: length`, send a repair message that asks for a shorter answer, raise
the cap, and put length limits in the prompt.

## 8. Citing the list number

**Symptom:** some models cited `13` as an evidence ID.
**Cause:** the prompt numbered evidence items (`[13] ID: …`), which invited exactly that. The validator
rejected it every time, which is the validator working. The prompt was the bug.

## 9. HTTP 500 on the two most important pages

**Symptom:** Mission Control and the Incident Room crashed.
**Found by:** the very first Playwright run. Unit tests don't render pages.

## 10. Tailwind that never ran

**Symptom:** the UI looked like a ransom note.
**Cause:** Tailwind wasn't processing anything, and an unlayered CSS reset removed all spacing.
**Found by:** looking at a screenshot. Typecheck has no opinion about margins.

## 11. Redirecting judges to my laptop

**Symptom:** after deploying behind Caddy, the sign-in redirect pointed at `https://localhost:3000`.
**Cause:** Next.js middleware builds URLs from its own listen address. Locally that's correct, which is
why every local test passed.
**Found by:** running the public browser tests against the live host.

## 12. The fault that didn't fault

**Symptom:** while recording the demo video, a fault run showed 0% errors.
**Cause:** the lab commits the bad config to GitHub and immediately reads the branch head to deploy it.
Right after a commit, GitHub can still report the previous head for a moment. So the lab happily
deployed the *old* revision. Earlier runs simply won the race.
**Fix:** deploy the exact commit we just created.

```ts
// Right after our own commit, GitHub can still report the previous branch head for a moment;
// deploy the exact commit we just created instead of re-reading the branch.
const head = sha ?? (await getBranchHead(repo, config.GITHUB_BASE_BRANCH));
```

## 13. Live updates that weren't

**Symptom:** on the hosted site the incident page said "Live updates on" and never updated.
**Cause:** gzip. Both Caddy and Next.js compressed the server-sent event stream, and compression buffers
small writes. Events arrived. Eventually. Locally there was no Caddy.
**Fix:**

```
# Never compress the live event stream: gzip buffers small events and the page stops updating
@compressible not path /api/reanimate/incidents/*/events
encode @compressible zstd gzip
```

plus `compress: false` in Next (Caddy already compresses) and a polling fallback while work is in
progress.

## 14. The two I didn't find myself

Before the demo went public, a read-only **security-reviewer** custom agent in Kiro reviewed the
hosted-demo diff with a fresh context. It found that my Next.js 15.3.3 was in range of
CVE-2025-66478, an unauthenticated remote-code-execution bug, and that root-run backup and compose
scripts lived in a directory the app user could write. App compromise → root, a classic. Both fixed
before launch: Next.js 15.5.29, and a deploy tree that is root-owned and read-only to the service user.

## The pattern

Every one of these passed typecheck, lint and the unit suite. What caught them:

| Caught by | Bugs |
|---|---|
| Breaking the system on purpose and waiting for the real alert | 1, 2, 3, 4, 5 |
| Running the same scenario twice | 6 |
| Reading the model's actual output | 7, 8 |
| A browser test or a screenshot | 9, 10 |
| Testing against the deployed host, not localhost | 11, 13 |
| Recording a demo video | 12 |
| A reviewer agent with a clean context | 14 |

The project was built with Kiro, and the most useful process change was in the specs. The early
milestones ended with "tests pass". The last one ended with "verify on the real server", with
explicit checks: only ports 22/80/443 reachable, internal paths 404 through the proxy, 401 anonymous,
403 cross-origin, 429 on the login throttle. That milestone caught its bugs before a user did.

So now every spec I write ends with a task that touches reality. Green tests are a mood. Production
is the review.

- Demo: https://youtu.be/kapCVUyWxAY
- Live (replays need no account): https://43-205-111-8.sslip.io
- Code: https://github.com/chandrakantdubey/project-reanimate
