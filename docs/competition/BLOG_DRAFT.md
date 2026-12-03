# Blog draft (edit before publishing)

Rules for the Blog bonus: publish on a third-party platform (dev.to, Medium, Hashnode, your own
blog host) **before Fri 4 Dec 2026, 2:00 PM PT**, say it was written for the **Kiroween 2026
hackathon**, and paste the URL into Devpost. Rewrite anything below in your own voice; add your own
experience (the free-tier credit juggling, what surprised you, what you'd change).

---

## I asked an AI to fix production. Then I made it prove everything.

*Written for the Kiroween 2026 hackathon (Frankenstein category). Built with Kiro.*

At 3 a.m. an alert tells you that checkout is failing. It does not tell you why. The why is spread
over four tools: a dashboard, a log search, a trace viewer and `git log`. The obvious modern answer
is to hand all of it to an AI and let it fix things. I didn't want that. I wanted an AI that does
the reading and the reasoning, and has to show its work, while a person keeps the switch.

That's Reanimate: [one-line link to the live app and repo].

### The creature

The Frankenstein category asks you to stitch together parts that don't belong together. Reanimate
is built from:

- Prometheus and Alertmanager, which notice the pain,
- Loki, Tempo and OpenTelemetry, which remember what every service said and did,
- Git history and diffs, which know what changed,
- a language model, kept on a short leash by a strict JSON schema,
- a throwaway sandbox where a fix has to prove itself,
- and a human who approves the exact change before a draft pull request opens.

### Same symptoms, different causes

The demo has two faults that look identical from the outside: checkout returns 504s and the same
alert fires. In one, a deploy cut checkout's payment deadline from 800 ms to 100 ms. In the other,
the payment service itself got slow. The right action is completely different: restore the config
in the first case, do **not** touch checkout in the second. Reanimate gets both right without ever
being told which fault was injected, and in the second case it refuses to propose a patch.

[Screenshot: the incident page with "How the AI reached it"]

### How Kiro built it

[Your words. Points you can use:]

- **Specs**: eight milestones from foundation to hosted demo. The early ones I built
  conversationally; the last one task by task from its spec, ending with "verify on the real
  server". The second way caught real bugs before anyone else saw them.
- **Steering**: four files of rules with reasons. "Scenario names must never reach the model" made
  Kiro throw away its own first prompt, which had quietly named both answers.
- **Hooks**: a pre-shell hook that blocks any commit containing a value from `.env`, because the
  agent commits and pushes on its own.
- **Custom agents**: a read-only security reviewer that found a known remote-code-execution bug in
  my Next.js version and a path from the app user to root in my deploy scripts, the day before going
  public.
- **The honest bits**: what didn't work, what I'd do differently, the credit juggling.

### What I learned

The model was the easy part. The hard part was everything that makes its answer trustworthy:
collecting the evidence in code, rejecting citations that don't exist, answering "insufficient
evidence" instead of guessing, and making the approval bind to exactly what was tested.

[Close with the link to the video and the live demo.]

---

## Social Blitz notes (write the post yourself)

The post must **start with** `#KiroweenHackathon26`. It is judged on original thoughts versus AI
writing, so use your own words. Ideas worth sharing, pick one:

- The moment the security-reviewer agent found the RCE advisory the night before launch.
- Steering rules with reasons vs. preferences, and the prompt Kiro threw away.
- Building across several free-tier accounts until the credits arrived.

Attach a short screen clip or the incident-page screenshot. Post from the account whose name
matches your Devpost profile.
