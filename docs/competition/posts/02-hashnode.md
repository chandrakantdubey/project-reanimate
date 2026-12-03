*Written for the Kiroween 2026 hackathon.*

I have a confession. For most of my Kiroween project I vibe-coded. I'd describe what I wanted, Kiro would write it, I'd squint at it, we'd move on. It was fast and it felt amazing, the way driving with your eyes closed probably feels amazing for the first few seconds.

The project is [Reanimate](https://github.com/chandrakantdubey/project-reanimate): an AI that investigates production incidents, has to cite its evidence, and may only propose a fix that a human approves. By the end I'd built one big chunk of it with a proper Kiro spec, and the difference was hard to ignore.

%[https://youtu.be/kapCVUyWxAY]

## Vibes: fast, green and quietly broken

In a handful of sessions Kiro and I had a monorepo, an API, a worker, three demo services, a UI and a whole telemetry stack. Tests: green. Typecheck: green. Me: smug.

Then I broke the demo shop on purpose and waited for the alert. And waited.

It turned out the alert rule was watching a metric that no service actually exported. A perfectly valid rule, permanently calm. Like a smoke detector with no smoke sensor.

Then the traces. Every trace had exactly one span, because checkout sent the wrong trace context and payment ignored it anyway. Two services, two halves of a story, no plot.

Then the logs, which were going nowhere. My AI investigator had been reasoning about incidents without being able to read a single log line, and to its credit, it never complained.

None of this showed up in a test. All of it showed up the moment the thing had to do its actual job.

## Specs: slower to start, annoyingly right

For the last milestone, putting Reanimate on the internet for judges, I let a Kiro spec drive. Sign-in, roles, abuse limits and a firewall felt like the wrong place to wing it.

The spec came in three layers. **Requirements** were plain statements an agent can actually check:

> WHEN a user submits a valid email and password THE SYSTEM SHALL create a session and set an HttpOnly, Secure, SameSite=Lax cookie containing a random token of at least 256 bits.

**Design** covered sessions, roles and the network layout. **Tasks** ran in order, eleven of them, and Kiro worked through them one by one. A `PostTaskExec` hook made it check each task against its acceptance criteria before moving on, with a line I'd like printed on a mug:

> Do not mark tasks complete based solely on file creation - verify real behavior.

Two tasks earned their place.

**The security review task.** A separate, read-only custom agent with a fresh context reviewed the changes. It found that my Next.js version had a known remote-code-execution bug, and that scripts run by root lived somewhere the web app could edit. If the review had been "something I'll do later", later would have been after launch.

**The "verify it for real" task.** The last task was to deploy and check specific behaviour on the live server: only three ports open, internal paths hidden, 401 for strangers, 403 for cross-site writes, 429 for login spammers. Running the browser tests against the real host showed the sign-in page redirecting judges to `https://localhost:3000`. Locally, of course, that's perfect. Locally everything is perfect.

## My favourite thing about Kiro

Specs, but specifically the part nobody talks about: the task list is a contract the agent actually works through, one task at a time, and a hook makes it check its own homework before it moves on.

How it changed the way I build: I used to plan in my head and test on my laptop. Now the plan lives in the repo, every requirement is something a machine can check, and the last task always drags the work out into the real world. I write less "it works on my machine" and more "here's the proof it works on the server". My laptop is a little offended.

## So, vibes or specs?

Honestly, both. Vibe coding got six milestones of plumbing to exist faster than I could have planned them. Specs made the part that faces strangers on the internet behave.

The real difference wasn't the spec itself. It was **how the spec ended**. "Tests pass" checks my assumptions. "Deploy it and prove these exact things" checks reality, and reality is a much harsher reviewer than Vitest.

So now every Kiro spec I write ends the same way: a review by an agent that didn't write the code, a real deployment, and the acceptance checks run against that deployment. Not localhost. Never localhost.

- Demo: https://youtu.be/kapCVUyWxAY
- Live (replays need no login): https://43-205-111-8.sslip.io
- Code and the `.kiro/` folder: https://github.com/chandrakantdubey/project-reanimate
