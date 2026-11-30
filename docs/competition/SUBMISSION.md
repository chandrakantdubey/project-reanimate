# Kiroween 2026 — Submission Checklist

**Category:** Frankenstein · **Deadline:** 4 Dec 2026, 2:00 PM PT (5 Dec 2026, 3:30 AM IST)

The official rules page (`kiroween.devpost.com/rules`) returned HTTP 403 to automated fetches, so
this list follows the requirements in the project brief. Check the live rules page before submitting.

| Requirement | Status |
|---|---|
| Working software | ✅ Runs locally end to end; observed results in [docs/evaluation](../evaluation/README.md) |
| Public GitHub repository | ✅ [chandrakantdubey/project-reanimate](https://github.com/chandrakantdubey/project-reanimate) (public) |
| Source code and assets | ✅ committed; workload repo [reanimate-shop-workload](https://github.com/chandrakantdubey/reanimate-shop-workload) |
| Reproducible setup | ✅ [README quick start](../../README.md#quick-start), [local development](../LOCAL_DEVELOPMENT.md) |
| Open-source license | ✅ MIT |
| `.kiro/` artifacts | ✅ steering, specs, hooks committed |
| Kiro usage write-up | ✅ [KIRO_USAGE.md](KIRO_USAGE.md) |
| Publicly accessible application URL | ❌ Not deployed. Smallest safe option: host the web app and API in replay-only mode (no lab, no LLM, no GitHub). Needs your hosting choice |
| Demo video, under 3 minutes, public on YouTube | ❌ Not recorded. Script below |
| Devpost form | ❌ Not submitted |

## Demo video script (≈ 2:50)

1. **0:00–0:20** Problem: an alert says something broke, not why. Reanimate goes from alert to verified fix without production access for the AI.
2. **0:20–0:45** `/lab`: readiness checks green, start "Client timeout regression". The lab commits a neutral change to the workload repo and deploys it. Show checkout 504s.
3. **0:45–1:15** Mission Control: the incident appears (~80 s, cut the wait). Incident Room: timeline with the deploy before the alert, evidence (payment server ~300 ms, checkout aborting at 100 ms), the AI hypothesis with citations.
4. **1:15–1:50** Request remediation → Remediation Review: the diff pinned to the deployed SHA, 7/7 policy checks, oracle failed on 100 and passed on 800. Approve the exact identity, then separately open the draft PR. Show the PR on GitHub.
5. **1:50–2:10** Merge the PR (human), reset from the lab: the merged revision deploys and the alert resolves.
6. **2:10–2:35** Same symptom, different cause: "Downstream dependency degradation". Diagnosis: payment latency 1.5 s, checkout unchanged. Remediation withheld, reason shown.
7. **2:35–2:50** Public replay, the Kiro specs/steering/hooks, close.

Cut only waiting time; do not reorder events or edit results.

## Before submitting

- [ ] Re-read the live rules page for any new requirement
- [ ] Decide on hosting and deploy replay-only mode
- [ ] Record and upload the video
- [ ] Fill in the Devpost form (description from the README)
- [ ] Confirm CI is green on `main`
