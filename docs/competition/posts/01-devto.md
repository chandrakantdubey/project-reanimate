---
title: How I got Kiro to build an AI I'd actually let near production
published: false
description: Steering, specs, hooks and two paranoid custom agents - how I built an AI incident investigator with Kiro for the Kiroween 2026 hackathon.
tags: kiro, ai, sre, devops
cover_image: https://raw.githubusercontent.com/chandrakantdubey/project-reanimate/main/docs/assets/incident-room.png
---

*Written for the Kiroween 2026 hackathon (Frankenstein category).*

I wanted to build an AI that investigates production incidents. I did not want to build an AI that
"fixes" production, because I have read post-mortems. So the project had an awkward requirement: an
AI coding agent had to build a system whose whole point is not trusting AI.

The result is **Reanimate**. It turns a real alert into a diagnosis that must cite evidence, and only
for a configuration regression does it propose a one-line fix. The fix is tested in a sandbox and
approved by a human, then opened as a draft pull request. Nothing merges or deploys by itself.

{% embed https://youtu.be/kapCVUyWxAY %}

Live demo: https://43-205-111-8.sslip.io (replays need no account) ·
Code and the full `.kiro/` folder: https://github.com/chandrakantdubey/project-reanimate

This post is about how Kiro built it, and which Kiro features did the heavy lifting.

## Steering: rules with reasons, in every turn

I started with product documents describing what Reanimate must and must not do. Kiro turned them into
four steering files: product, security, tech stack and testing. With no front matter they're included
in every agent turn, so the rules travel with every edit instead of living in my memory.

The rule that earned its keep:

> Scenario IDs, fault names, expected remediation values, oracle, and lab control metadata MUST NEVER
> enter: alert labels, evidence metadata, model prompts, candidate ranking, or investigator-visible
> repository context.

Reanimate's demo has two faults with identical symptoms. A bad config deploy needs a fix. A slow
downstream service must *not* be "fixed" by loosening the caller's timeout. If the investigation ever
learns which fault was injected, the whole evaluation is fake.

Kiro's first draft of the investigation prompt named both scenarios and the signal that separates
them. With that rule in the steering, the agent flagged its own draft and rewrote it as one generic
prompt for every incident. That is a bug I would not have caught by reading code. It looked like a
perfectly good prompt.

What I learned: write steering as **prohibitions with reasons**, not preferences. "Policy enforcement
is deterministic code, not LLM judgment" kept remediation to one allow-listed key checked in code.
"Never fabricate test results" is why the evaluation records include the runs that failed.

## Specs: I built it both ways

There are eight milestone specs in `.kiro/specs`, from foundation to the hosted demo, with
requirements written as WHEN … THE SYSTEM SHALL acceptance criteria and task lists: 68 tasks, 63 done,
and the 5 open ones left visibly open rather than quietly ticked.

The interesting part is that I used them two ways.

**Milestones 1-6** I built conversationally, with the specs as reference. It was fast. It also shipped
bugs that every test passed:

- The alert rule queried a metric no service exported. Valid rule, permanently calm.
- Traces had one span, because checkout injected the wrong context and payment never read it.
- No logs reached Loki, so the investigator had quietly been working with one sense missing.

All three surfaced only when I broke the system on purpose and waited for an alert that never came.

**Milestone 7** (putting it on the internet for judges) ran task by task from its spec: requirements,
design, then 11 tasks from database migration to deployment. The last task was "deploy and verify the
acceptance checks on the live host": only ports 22, 80 and 443 reachable, internal paths returning 404
through the proxy, 401 for anonymous calls, 403 cross-origin, 429 on the login throttle.

That last task found a bug no local test could: behind the reverse proxy, the sign-in redirect pointed
judges at `https://localhost:3000`. Fixed before any judge saw it.

My takeaway on spec-driven versus vibe coding: the spec matters less than **how it ends**. The specs
that ended in "tests pass" let bugs through. The one that ended in "verify on the real thing" caught them.

## Hooks: four small automations, one of them essential

| Hook | Trigger | What it does |
|---|---|---|
| TypeScript Check on Save | `PostFileSave` on `.ts/.tsx` | typechecks only the package that owns the file |
| Run Unit Tests on Test File Save | `PostFileSave` on `.test.ts` | runs the unit and property suites |
| Verify Task Completion | `PostTaskExec` | asks the agent to check the task against its acceptance criteria: *"Do not mark tasks complete based solely on file creation - verify real behavior."* |
| Block commits that contain .env secret values | `PreToolUse` on shell | blocks `git commit`/`git push` if the diff contains any value from `.env` |

The last one exists because the agent commits and pushes by itself:

```json
{
  "name": "Block commits that contain .env secret values",
  "trigger": "PreToolUse",
  "matcher": "execute_bash",
  "action": { "type": "command", "command": "node scripts/kiro-hooks/secret-guard.mjs", "timeout": 20 }
}
```

I tested it by staging a real secret. It blocked the commit with exit code 2 and printed only the
variable's name, never the value. Humbling confession: the first version of the typecheck hook read a
field that doesn't exist, so for a while it checked nothing very efficiently. Test your hooks with a
sample event.

## Custom agents: reviewers with a clean conscience (and context)

An agent that just wrote the code tends to agree with it. So I made two read-only custom agents in
`.kiro/agents/` and ran them with fresh context.

**`security-reviewer`** reviews a diff before anything goes public: auth, sessions, roles, network
exposure, secrets, abuse limits. I ran it on the hosted-demo changes on launch day. Its first finding
was **Critical**: my Next.js 15.3.3 was in the range of CVE-2025-66478, an unauthenticated remote code
execution bug. Its second was **High**: scripts that run as root lived in a directory the app's user
could write, a neat path from "web app compromised" to "root". Both were fixed before the demo was
public. I'm fairly sure I would have shipped both.

**`submission-auditor`** checks the repo against the hackathon rules and flags every claim in my docs
that no file backs up. It caught my own write-up claiming things it couldn't prove, and two documents
that disagreed about a token count. A twin config lets it run from **Kiro CLI** too. Honest caveat: in
non-interactive mode the CLI refused the agent's shell commands despite its allow-list, so that run
audited with file reads only.

## Property-based tests for the parts that must never break

The steering's testing file lists invariants that must have tests. Kiro wrote them with fast-check:
16 properties, including the one I care about most. Approval of a fix only succeeds if the proposal is
awaiting approval **and** the diff hash, base commit and policy version match what was verified:

```ts
const tampered = fc.oneof(
  fc.integer({ min: 2, max: 1000 }).map((v) => ({ ...identity, proposalVersion: v })),
  fc.stringMatching(/^[0-9a-f]{64}$/).filter((h) => h !== identity.diffHash).map((h) => ({ ...identity, diffHash: h })),
  fc.stringMatching(/^[0-9a-f]{40}$/).filter((s) => s !== identity.baseSha).map((s) => ({ ...identity, baseSha: s })),
  fc.constantFrom("v0", "v2", "v1-old", "V1").map((p) => ({ ...identity, policyVersion: p }))
);
```

Every variant must get a 409 from the real API and leave the database unchanged. This one was added
late: checking the write-up against the code showed the invariant was enforced but never tested.

## Did it work?

On the hosted demo, every run diagnosed both faults correctly. The fault reached an incident in
75-85 seconds and a cited diagnosis 25-35 seconds later, in one model call of 7.5-8.5k tokens. For the
config regression it opened a verified draft PR. For the slow dependency it refused to patch, which is
the correct answer. 118 unit and API tests and 24 browser tests pass, and the evaluation records
include the runs that failed.

## If you're starting a Kiro project tomorrow

1. **Write steering as rules with reasons.** The agent will hold itself to them, including against its
   own drafts.
2. **End every spec with a task that touches reality.** Deploy it, break it, watch it.
3. **Put a pre-shell secret guard in on day one** if your agent can commit.
4. **Review with a separate agent and a fresh context.** It found what the author agent and I both
   missed.

- Demo: https://youtu.be/kapCVUyWxAY
- Live: https://43-205-111-8.sslip.io
- Code: https://github.com/chandrakantdubey/project-reanimate
