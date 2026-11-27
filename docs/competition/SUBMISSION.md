# Kiroween 2026 — Submission Checklist

**Category:** Frankenstein
**Deadline:** December 4, 2026, 2:00 PM PT (December 5, 2026, 3:30 AM IST)

## Submission requirements

| Requirement | Status | Notes |
|---|---|---|
| Functional software application | ✓ In progress | End-to-end pipeline working |
| Public GitHub repository | ☐ Pending | Make repository public before submission |
| Publicly accessible application URL | ☐ Pending | Requires deployment or Replay-only public URL |
| Required source code and assets | ✓ Committed | All source under MIT license |
| Reproducible setup instructions | ✓ Drafted | docs/LOCAL_DEVELOPMENT.md |
| Recognized open-source license | ✓ Done | MIT (LICENSE file) |
| Genuine root .kiro/ artifacts | ✓ Done | specs, steering, hooks all committed |
| Accurate product description | ✓ Done | README.md |
| Evidence-based Kiro usage write-up | ☐ Pending | See KIRO_USAGE.md |
| Public YouTube demo video (< 3 min) | ☐ Pending | Script drafted below |

## Competition rules summary

- Submission period: October 31, 2026 – December 4, 2026
- Must use Kiro as a core part of development (specs, agents, hooks, steering)
- Judged on: potential value, Kiro implementation, creativity
- Prizes: total $100K across categories

## Demo video script (~3 minutes)

**Opening (0:00–0:20):** "Reanimate turns production alerts into verified fixes.
Let me show you a real incident — same symptoms, two different root causes."

**Healthy baseline (0:20–0:40):** Show Mission Control. Shop checkout completing at ~400ms.
Metrics show 0% error rate.

**Inject Scenario A (0:40–1:10):** Click "Client Timeout Regression" in Incident Lab.
Show checkout timeout changing to 100ms. Watch 504 errors appear in Prometheus.
Alertmanager fires. Incident Room shows new incident.

**Investigation (1:10–1:50):** Open Incident Room. Timeline shows alert, evidence collection,
AI analysis. Hypothesis card: "Payment timeout configured shorter than payment latency."
Evidence: deployed diff showing 800ms → 100ms, metric showing deadline exceeded count.

**Remediation (1:50–2:20):** Show Proposal Review. Real unified diff. Policy checks passed.
Original revision failed timeout test. Patched passed. Human clicks Approve.
Separate click creates draft PR. GitHub URL appears.

**Scenario B (2:20–2:50):** Reset lab. Start dependency degradation. Same alert fires.
Investigation returns: "Payment latency increased, checkout revision unchanged."
No patch proposed. Different diagnosis from same alert type.

**Close (2:50–3:00):** "Two incidents, same symptoms, different root causes. Real evidence,
real verification, real PR — no autonomous production writes."

## Kiro usage write-up outline (KIRO_USAGE.md)

Key contributions to document:
1. **Specs** — M0-M6 milestone specs with EARS requirements drove implementation order
2. **Steering** — 4 steering documents (tech-stack, product, security, testing) provided
   consistent context across all implementation sessions
3. **Hooks** — TypeScript check on save, unit test on test save, task completion verification
4. **Property-based test discovery** — Kiro caught the `new Date(NaN)` edge case that the
   property test found, exposing a real validity gap in the date arbitraries
5. **Architecture review** — Kiro evaluated all implementation decisions against docs/ARCHITECTURE.md
6. **Idiomatic TypeScript** — strict mode, exactOptionalPropertyTypes enforced throughout
7. **End-to-end implementation** — 83+ files in first commit, all compiling and tested

## Pre-submission checklist

- [ ] All CI gates green (`pnpm typecheck && pnpm test:unit && pnpm build`)
- [ ] Scenario A: checkout failure → investigation → proposal → PR verified live
- [ ] Scenario B: same alert → different diagnosis → no proposal
- [ ] Public replay working without credentials
- [ ] No secrets committed (`git log --all -p | grep -i "sk-\|api_key"`)
- [ ] README updated with live URLs
- [ ] Demo video uploaded to YouTube (unlisted or public)
- [ ] Devpost submission form completed

## Notes

- P0 complete before any P1 work
- Known limitation: verification sandbox is stubbed (full isolation = M6)
- Accurate Kiro attribution: Kiro provided specs, steering, hooks, and implementation assistance
  across the full project lifecycle — documented truthfully, not inflated
