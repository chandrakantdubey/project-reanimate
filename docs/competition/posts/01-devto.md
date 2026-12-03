---
title: I gave an AI the pager. Then I took away its root password.
published: false
description: Building Reanimate for the Kiroween 2026 hackathon - an incident investigator that has to cite its evidence, and a human who approves every change.
tags: kiro, ai, sre, devops
cover_image: https://raw.githubusercontent.com/chandrakantdubey/project-reanimate/main/docs/assets/incident-room.png
---

*Written for the Kiroween 2026 hackathon (Frankenstein category). Built with Kiro.*

Every on-call engineer knows the 3 a.m. alert. It is very confident that something is broken and
completely silent on why. The why lives in four browser tabs: a metrics dashboard, a log search, a
trace viewer and `git log`, which is where you go to find out who to be quietly disappointed in.

The fashionable fix is to hand all of it to an AI agent and let it "remediate". I have read enough
post-mortems to know how that story ends, so I built the opposite: an AI that does the reading and
the reasoning, has to show its work, and is allowed to touch exactly one configuration value after a
human says yes.

It's called **Reanimate**. Two-and-a-half-minute demo:

{% embed https://youtu.be/kapCVUyWxAY %}

Live demo: https://43-205-111-8.sslip.io (the replays need no account) ·
Code: https://github.com/chandrakantdubey/project-reanimate

## The creature

The Frankenstein category asks you to stitch together parts that have no business being in the same
body. Reanimate is:

- **Prometheus + Alertmanager** - the nerves. They notice the pain and scream.
- **Loki, Tempo, OpenTelemetry** - the memory. What every service said and did.
- **Git history and diffs** - the past. What changed, and when, and by whom.
- **An LLM under a strict JSON schema** - the brain, on a short leash.
- **A credential-free sandbox** - where a fix has to prove itself before anyone believes it.
- **A human with a GitHub button** - the hand on the switch.

None of these parts is exotic. Getting them to agree on one piece of cited evidence is the hard bit.

## Same symptoms, different causes

The demo shop is three tiny Node services: storefront → checkout → payment, with real HTTP calls,
real traces, real logs. The Incident Lab can break it in two ways that look identical from outside:
checkout returns 504s, and the same generic alert fires.

| | Fault | The right move |
|---|---|---|
| A | A deploy cuts checkout's payment deadline from 800 ms to 100 ms. Payment is fine at ~300 ms. | Restore the config. |
| B | Payment itself slows to ~1.5 s. Checkout is untouched. | Do **not** touch checkout. Go yell at payment. |

If your AI "fixes" B by raising checkout's timeout, congratulations: you have built an automated way
to hide an outage. The investigation never learns which fault was injected. One alert rule, one
prompt, one pipeline for both. The steering file for the project says it bluntly:

> Scenario IDs, fault names, expected remediation values, oracle, and lab control metadata MUST NEVER
> enter: alert labels, evidence metadata, model prompts, candidate ranking, or investigator-visible
> repository context.

The first prompt Kiro drafted named both scenarios and the signal that tells them apart. With that
rule in the steering, it threw its own draft away. That's the single most useful thing a steering
file did on this project.

## Code gathers, the model interprets

The model never queries anything. Code collects a bounded, redacted bundle around the alert time:
metric series, the most telling log lines, the slowest or failing trace spans, deployment diffs, and
**gaps** ("no deployment of checkout in the 30 minutes before" is evidence too). Every item gets an ID
and a SHA-256.

Then the model has to answer in a schema, and every citation is checked against the IDs that
actually exist in this investigation:

```ts
const cited: string[] = [
  ...(parsed.analysis?.timeline ?? []).flatMap((t) => t.evidenceIds),
  ...(parsed.analysis?.ruledOut ?? []).flatMap((r) => r.evidenceIds),
];
for (const id of cited) {
  if (!validEvidenceIds.has(id)) {
    throw new Error(`Model analysis cited non-existent evidence ID: ${id}. Cite only IDs shown after "ID:".`);
  }
}
```

Hallucinate a citation and your whole answer goes in the bin, with a repair message and a bounded
retry. No metrics at all? Then it answers `insufficient_evidence` without a model call, because
there's nothing to reason about and I'm not paying tokens for vibes.

On the hosted demo each investigation is one model call of 7.5-8.5k tokens (about 3k in, 4.3-5.3k
out), 25-35 seconds after the incident appears. The output isn't just a hypothesis: it's a timeline of
what changed, and a list of other causes it checked and ruled out, each with the numbers that decided
it. In the UI every citation is a chip that jumps to the evidence.

I picked the model by measurement, not by brand. Of 63 models the endpoint listed, my key could use 6.
I replayed the same stored evidence bundles against all of them:

- one cited a list index as an evidence ID (rejected, every attempt),
- one blamed an unrelated deploy in the window - the merge that had *raised* the timeout,
- three timed out or truncated,
- `gpt-6-luna` got both right in one call each.

The "blamed the benign deploy" failure is exactly the mistake a tired human makes at 3 a.m. Good to
know which models share it.

## A patch has to earn its way in

Only a configuration regression gets a fix, and the fix isn't creative: it restores the value from
the previous deployed revision. Deterministic policy, not model judgment: one allow-listed file, one
key, restoration only, the diff may touch nothing else.

The patch is then tested in a sandbox with an empty environment: the **old** value must fail an
independent regression test and the **new** one must pass. If the old value passes, the fix isn't
fixing anything and the proposal dies.

Approval binds to the exact identity of what was tested:

```ts
if (
  p.state !== "awaiting_approval" ||
  p.version !== proposalVersion ||
  p.diff_hash !== diffHash ||
  p.base_sha !== baseSha ||
  p.policy_version !== policyVersion
) {
  // 409: the thing you're approving is not the thing that was verified
}
```

Opening the pull request is a separate click, it rechecks every gate and branch freshness, and the PR
is a draft. Reanimate never merges, deploys or rolls back. The service comes back when a person says
so. When I merged PR #8 on the workload repo, the alert cleared 64 seconds later.

That approval check is property-tested with fast-check against the real API and Postgres: change any
one of version, diff hash, base SHA or policy version, or move the proposal out of
`awaiting_approval`, and the answer must be 409 with nothing changed.

```ts
const tampered = fc.oneof(
  fc.integer({ min: 2, max: 1000 }).map((v) => ({ ...identity, proposalVersion: v })),
  fc.stringMatching(/^[0-9a-f]{64}$/).filter((h) => h !== identity.diffHash).map((h) => ({ ...identity, diffHash: h })),
  fc.stringMatching(/^[0-9a-f]{40}$/).filter((s) => s !== identity.baseSha).map((s) => ({ ...identity, baseSha: s })),
  fc.constantFrom("v0", "v2", "v1-old", "V1").map((p) => ({ ...identity, policyVersion: p }))
);
```

## How Kiro built it

Kiro wrote the code. I wrote the rules, made the calls and held the credentials.

- **Specs.** Eight milestones, foundation to hosted demo. M1-M6 I built conversationally against the
  specs. M7 (the public demo) ran task by task from its spec, and the last task was "verify on the real
  server". The conversational milestones shipped bugs that only a live run exposed. The spec that ended
  in a live check caught its bugs before anyone else did.
- **Steering.** Four files: product, security, tech stack, testing. Rules with *reasons* beat
  preferences. "Never fabricate test results" is why the evaluation records include the runs that
  failed.
- **Hooks.** Typecheck the owning package on save, run tests when a test file changes, check a task
  against its acceptance criteria, and a pre-shell hook that blocks any `git commit` or `git push`
  whose diff contains a value from `.env`. The agent commits on its own, so this one is not optional.
  Tested with a staged secret: exit 2, and it prints only the variable name.
- **Custom agents.** A read-only security reviewer and a submission auditor, each with a fresh context.
  The security reviewer looked at the hosted-demo diff the day before launch and found that my
  Next.js 15.3.3 was in range of CVE-2025-66478, an unauthenticated RCE, and that root-run backup
  scripts lived in a directory the app user could write. Both fixed before anything was public. A
  reviewer that just wrote the code tends to agree with itself; one with a clean context did not.
- **Kiro CLI.** The auditor also runs headless from the terminal. Honest footnote: in non-interactive
  mode the CLI refused its shell commands despite the allow-list, so that run audited with file reads
  only.

## Making it safe to put on the internet

A hosted demo with a shared judge account is an invitation, so: scrypt passwords and server-side
sessions, three roles, an Origin check on every browser mutation (including login), login throttling
recorded *before* the password check, 12 lab runs a day, a daily model-token budget, unmerged demo PRs
closed after 24 hours, Docker ports on loopback, ufw admitting only the compose subnet, and a deploy
tree the app user can read but not edit. One EC2 instance, Caddy, HTTPS on an `sslip.io` name.

## What I learned

The model was the easy part. Everything that makes its answer trustworthy was the work: collecting
evidence in code, rejecting citations that don't exist, saying "I don't know" when the data is missing,
and binding the approval to exactly what was tested.

And green tests are a mood, not a proof. I'll write that one up separately, because the list of bugs
that passed every test is longer than I'd like.

- Demo video: https://youtu.be/kapCVUyWxAY
- Live demo: https://43-205-111-8.sslip.io
- Code: https://github.com/chandrakantdubey/project-reanimate
