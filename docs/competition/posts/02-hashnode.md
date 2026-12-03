*Written for the Kiroween 2026 hackathon.*

For the Kiroween hackathon I built [Reanimate](https://github.com/chandrakantdubey/project-reanimate)
with Kiro. It's an incident investigator: a real alert comes in, the AI explains the cause with cited
evidence, and a human approves any fix. I built it in eight milestones, and by accident I ran a fair
experiment. Six milestones were vibe-coded. One was built strictly from a Kiro spec.

%[https://youtu.be/kapCVUyWxAY]

Here's what each approach got right, and what it let through.

## The vibe-coded milestones

Milestones 1 to 6 each had a spec in `.kiro/specs/`, with requirements and a task list. But I built
them conversationally: describe what I want, let the agent write it, look at it, steer, repeat. The
specs were a reference, not a script.

It was fast. In a few sessions there was a monorepo, an API, a worker, three demo services, a UI and a
telemetry stack, all with green tests.

Then I broke the demo shop on purpose and waited for an alert. Nothing came.

- The alert rule queried a metric that no service exported. The rule was valid, and it would never
  fire.
- Every trace had one span. Checkout sent the wrong trace context, and payment never read it.
- No logs reached Loki, so the investigation had no logs to read.
- The payment service stopped working the moment the caller gave up. Its "latency" measured when
  checkout hung up, not how long the work took. That's the one number that separates "client too
  impatient" from "server too slow", and it was wrong.

Every one of these passed typecheck, lint and unit tests. Each was found by running the system for real.
The specs had drifted behind the code too.

## The spec-driven milestone

Milestone 7 put the whole thing on the internet for judges. That raised the stakes: sign-in, roles,
abuse limits, a firewall, a real server. So this time I let the spec drive.

**Requirements** came first, as acceptance criteria an agent can check:

> WHEN a user submits a valid email and password THE SYSTEM SHALL create a session and set an
> HttpOnly, Secure, SameSite=Lax cookie containing a random token of at least 256 bits.

**Design** came next: the cookie and session model, the role table, the network layout.

**Tasks** came last: eleven of them, from the database migration to "deploy to EC2 and verify the
acceptance checks on the live host". Kiro worked through them one at a time. A `PostTaskExec` hook made
it check each task against its acceptance criteria before moving on, with one blunt line in the prompt:

> Do not mark tasks complete based solely on file creation - verify real behavior.

Two tasks changed the outcome.

**Task 10 was a security review**, run by a separate read-only custom agent with a fresh context. It
found that my Next.js version had a known unauthenticated remote code execution bug (CVE-2025-66478).
It also found that scripts run by root lived in a directory the app's user could write. Both were fixed
before task 11. Because the review was a task in the spec, it couldn't be skipped when I got impatient.

**Task 11 was "verify on the live host"**, with the checks written in the requirements: only ports
22, 80 and 443 reachable, internal paths returning 404, 401 for anonymous calls, 403 for cross-origin
writes, 429 on the login throttle. Running the public browser tests against the real server found a
bug no local test could. Behind the proxy, the sign-in redirect sent judges to `https://localhost:3000`.

The milestone also ended with an honest task list. One part of a task, hiding controls a user's role
can't use, was not done, and the task says so in a note instead of pretending.

## The scorecard

| | Vibe-coded (M1-M6) | Spec-driven (M7) |
|---|---|---|
| Speed to first working version | Fast | Slower to start |
| Bugs found by the tests | Few | Few |
| Bugs found only by running it | 4+ (above) | Found *by the spec's own final task* |
| Security review | None | A task; ran before launch |
| Spec matches code at the end | Drifted | Yes, with gaps noted |

## What I'd do differently

The lesson isn't "always write specs". Vibe coding was the right call for getting six milestones of
plumbing to exist. The lesson is about the **last task**. A spec that ends with "tests pass" checks your
assumptions. A spec that ends with "deploy it and verify these exact behaviours" checks reality.

My Kiro specs now always end with three tasks:

1. a review by a separate agent with a clean context,
2. a deploy to a real environment,
3. the acceptance checks run against that environment, not against localhost.

The vibe-coded bugs taught me that rule. The spec-driven milestone showed it works.

- Demo: https://youtu.be/kapCVUyWxAY
- Live (replays need no account): https://43-205-111-8.sslip.io
- Code and `.kiro/`: https://github.com/chandrakantdubey/project-reanimate
