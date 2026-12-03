<!--
Medium: paste the rendered text, not raw markdown (open this file in GitHub's preview or any
markdown viewer, select the body, copy, paste into the Medium editor). Headings and links survive.
  Title:     The best feature of my AI incident investigator is that it says no
  Subtitle:  Notes from the Kiroween 2026 hackathon on evidence, uncertainty and keeping humans on the switch
  Tags:      Artificial Intelligence, Site Reliability Engineering, DevOps, Software Engineering, Kiro
  Video:     paste https://youtu.be/kapCVUyWxAY on its own line; Medium turns it into an embed
  Canonical: Settings → Advanced → "This story was originally published elsewhere" → the dev.to URL
Delete this comment block before publishing.
-->

*Written for the Kiroween 2026 hackathon. Built with Kiro.*

There is a particular kind of confidence that only software has. A human engineer at 3 a.m. will say
"I think it's the deploy, but I'm not sure". A dashboard will never say "I'm not sure". And an AI
agent, given a pager and a shell, will tell you with great poise that it has fixed production, right
up until the incident review.

I spent the Kiroween hackathon building an incident investigator called Reanimate, and the feature I'm
proudest of is the one that does nothing.

https://youtu.be/kapCVUyWxAY

## Two outages wearing the same costume

The demo has a tiny shop: storefront, checkout, payment. I can break it in two ways.

In the first, someone deploys a config change that cuts checkout's payment deadline from 800 ms to
100 ms. Payment still answers in about 300 ms. Checkout gives up first and returns 504s.

In the second, nobody touches checkout. The payment service itself slows to about 1.5 seconds.
Checkout, with its perfectly reasonable 800 ms deadline, gives up first and returns 504s.

Same alert. Same error code. Same angry graph. The "obvious" fix for both is to raise checkout's
timeout, and for the second one that obvious fix is wrong: it hides a sick dependency behind a more
patient client, and now every request takes 1.5 seconds and nobody gets paged.

Reanimate never learns which fault I injected. For the first, it blames the deploy, proposes a one-line
restore, tests it, and opens a draft pull request after I approve it. For the second, it blames
payment, points out that nothing was deployed in the last 30 minutes, and **refuses to propose a
patch**. The incident page says so in plain words: the cause is outside this service's configuration,
so no patch is proposed, by design.

## Three ways to say no

The refusal isn't a personality trait of the model. It's built in three layers, and only one of them
involves the model at all.

**No evidence, no answer.** Code, not the AI, collects the evidence: bounded metrics, logs, traces and
deployment diffs around the alert time. If there are no metrics to compare, the investigation returns
"insufficient evidence" without calling the model. Paying for a confident guess is still paying.

**No citation, no claim.** The model has to cite evidence IDs that exist in this investigation, for its
hypothesis, its timeline and every alternative it rules out. One made-up citation and the entire answer
is rejected. When I compared models on the same stored evidence, one of them blamed an unrelated
deploy that happened to be in the window - the deploy that had *fixed* the previous incident. Exactly
the mistake a tired human makes. Citations make that kind of mistake visible instead of persuasive.

**No proof, no patch.** Even a correct diagnosis only gets a fix if it's a configuration regression,
and the fix can only restore the value from the previous deployed revision. It runs in a sandbox with
no credentials, where the old value must fail an independent test and the new one must pass. Then a
person approves the exact diff hash, base commit and policy version, and opening the pull request is a
second, separate click. Change anything in between and the approval is void. Reanimate never merges,
deploys or rolls back.

## Why "no" is the feature

Every one of those layers makes the system less impressive in a demo. It would look slicker if the AI
just fixed things. But an investigator you can't trust to say "I don't know" is one you have to
double-check every time, at which point it's an expensive way to read logs.

What makes the "yes" worth something is how often the system is allowed to say "no". When Reanimate
proposes a patch, it has cited the evidence, ruled out the alternatives with numbers, passed a test it
didn't write, and waited for a human. When it doesn't, it tells you why.

## How it was built

I built it with Kiro over the hackathon. The most useful thing I did wasn't a clever prompt. It was
writing the rules down: steering files that say, for example, that scenario names must never reach the
model, that policy is enforced by code and not by model judgment, and that test results are never
invented. With those in place, the agent threw away its own first prompt draft because it had quietly
named both answers.

The second most useful thing was a separate, read-only security-reviewer agent that looked at the code
the day before it went public and found a remote-code-execution advisory in my web framework version.
Turns out "says no" is a good trait in reviewers too.

- Live demo (the replays need no account): https://43-205-111-8.sslip.io
- Code: https://github.com/chandrakantdubey/project-reanimate
