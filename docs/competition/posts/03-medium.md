*Written for the Kiroween 2026 hackathon.*

# I used an AI with guardrails to build an AI with guardrails

My Kiroween project is an AI whose best feature is how little it's allowed to do. It's called Reanimate. It investigates production incidents, explains the cause, cites every claim, may propose one small kind of fix, and then waits for a human like a well-trained dog waiting for dinner.

I built it with Kiro, which is also an AI. About halfway through I realised I was solving the same problem twice: how do you get real work out of an AI without just hoping for the best?

https://youtu.be/kapCVUyWxAY

## Rules it can't forget

Kiro has **steering**: files that ride along with every agent turn. I gave Kiro my product documents and it turned them into four of them: product, security, tech stack, testing. They aren't style tips. They're "never do this, and here's why".

Reanimate has the same idea in a different costume. The demo can break the shop in two ways that look identical: a bad config deploy, or a slow payment service. Only the first should be "fixed". The investigation is never told which one happened.

Kiro's first draft of the investigation prompt kindly explained both scenarios to the model, which is basically leaving the answer key in the exam room. The steering rule caught it, the agent rewrote its own draft, and I got to look like I'd planned it.

## Checks that run whether you like them or not

Kiro has **hooks**. Save a file and it typechecks. Save a test and the tests run. And before every shell command, a hook checks whether the agent is about to commit or push a secret from my `.env`. If so, it's blocked. The agent commits on its own, so this one isn't paranoia. It's just experience.

Reanimate has the same thing for its model. Every claim must cite evidence that really exists in that investigation. Invent one citation and the whole answer is rejected. No data to reason from? It says "insufficient evidence" and doesn't even call the model. I'm not paying tokens for vibes.

## A reviewer who didn't write it

Kiro has **custom agents**. I made a read-only security reviewer, gave it a fresh context, and pointed it at my code on launch day. It found that my web framework had a known remote-code-execution bug, and that scripts run as root lived where the web app could edit them. The agent that wrote the code was happy with it. So was I. That's exactly the problem.

Reanimate has its own outside reviewers: a sandbox with no credentials, where the old config value must fail a test the model didn't write and the new one must pass, and then a human who approves the exact change. A pull request opens as a draft. Nothing is merged or deployed by the AI. Ever.

## Proof for the scary parts

Kiro wrote **property-based tests** with fast-check for the things that must never break: 16 of them. One throws random tampering at an approval, like a different diff or an old commit, and every attempt must be refused. "Someone approved something" and "someone approved this" are very different sentences at 3 a.m.

## My favourite thing about Kiro

Custom agents. Specifically, being able to spin up a second agent with a fresh context and one job: be unimpressed.

How it changed the way I build: the author never reviews its own work any more. Not the AI, not me. Every risky change gets a reviewer that didn't write it and has no reason to like it. It's slightly humbling when that reviewer finds a remote-code-execution bug you were about to ship. It's much more humbling when someone else finds it after launch.

## Guardrails all the way down

When the slow-payment fault fires, Reanimate blames payment and refuses to patch checkout. In a demo, an AI that says no looks less impressive. In production, it's the only kind I'd let near the pager.

That's what Kiro taught me while building it. The model is the easy part. The good part is everything around it: rules it can't forget, checks it can't skip, a reviewer with fresh eyes, and tests for the things that must never break. I just happened to build that twice.

- Live demo (replays need no login): https://43-205-111-8.sslip.io
- Code, including the `.kiro/` folder: https://github.com/chandrakantdubey/project-reanimate
