*Written for the Kiroween 2026 hackathon.*

# I used an AI with guardrails to build an AI with guardrails

My Kiroween project is called Reanimate. It's an AI that investigates production incidents, and its
defining feature is how little it's allowed to do. It reads the evidence, explains the cause and cites
every claim. It may propose exactly one kind of fix. Then it waits for a human.

I built it with Kiro, an AI coding agent. Halfway through I noticed I was solving the same problem
twice: how do you get useful work out of an AI without trusting it blindly? The answers turned out to
match.

https://youtu.be/kapCVUyWxAY

## 1. Rules it can't forget

**In Kiro: steering.** Four steering files carry the project's rules into every agent turn: product,
security, tech stack and testing. They aren't style preferences. They're prohibitions with reasons:
scenario names must never reach the model, policy is enforced by code and not by model judgment, and
test results are never invented.

**In Reanimate: blind investigation.** The demo can break the shop in two ways that look identical:
a bad config deploy, or a slow payment service. Only the first should be "fixed". The investigation
never learns which fault was injected. Kiro's first draft of the prompt quietly named both answers,
and because of the steering rule, the agent caught that in its own draft and rewrote it.

Same lesson both times: an AI keeps a rule it's reminded of every turn, and it can't keep one you only
said once.

## 2. Checks that run whether you like it or not

**In Kiro: hooks.** Saving a TypeScript file typechecks its package. Saving a test runs the suite. And
before every shell command the agent runs, a hook checks whether it's a `git commit` or `git push`
whose diff contains a secret from `.env`. If it is, the command is blocked. The agent commits by
itself, so this isn't paranoia.

**In Reanimate: citation checks.** The model must cite evidence that exists in this investigation, for
its diagnosis, its timeline and every cause it rules out. One invented citation and the whole answer is
rejected. With no metrics to reason from, it answers "insufficient evidence" without calling the model.

Both are boring code that runs every time. Nobody gets to argue with it.

## 3. A second opinion with a clean context

**In Kiro: custom agents.** I made two read-only agents: a security reviewer and a submission auditor.
On launch day the security reviewer read the changes with a fresh context and found a Critical issue:
my web framework version was affected by a published remote code execution bug. It also found a High
one: scripts that run as root lived where the app could edit them. The agent that wrote the code hadn't
seen either. Neither had I.

**In Reanimate: a sandbox and a human.** A proposed fix is tested in a sandbox with no credentials. The
old value must fail an independent test that the model didn't write, and the new value must pass. Then
a person approves the exact diff, base commit and policy version, and opens the draft pull request with
a separate click. Reanimate never merges or deploys.

An author grading its own work is a risk, whether the author is a coding agent or an incident bot.

## 4. Proof for the things that must never break

**In Kiro: property-based tests from the steering.** The testing steering file lists invariants that
must have tests. Kiro wrote them with fast-check, 16 properties in all. They cover duplicate alerts
mapping to one incident, the incident state machine, and the one I care about most: an approval
is refused if anything about the change differs from what was verified.

**In Reanimate: saying no.** When the slow-payment fault fires, Reanimate blames payment, notes that
nothing was deployed, and refuses to patch checkout. In a demo, an AI that declines looks less
impressive. But an investigator that can't say "not this" is one you have to double-check every time.

## What I took away

The model is the easy part, both for building software and for investigating incidents. The work is
everything around it: rules it can't forget, checks it can't skip, a reviewer with fresh eyes, and
tests for the things that must never break.

Kiro gave me those for the agent building the project. The project gives them to the agent running in
production. It's guardrails all the way down, which is very on-brand for a Frankenstein entry.

- Live demo (replays need no account): https://43-205-111-8.sslip.io
- Code, including the `.kiro/` folder: https://github.com/chandrakantdubey/project-reanimate
