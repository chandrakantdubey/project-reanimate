# Kiroween 2026 — Submission Checklist

**Category:** Frankenstein · **Deadline:** Fri 4 Dec 2026, 2:00 PM PT (Sat 5 Dec, 3:30 AM IST)
Rules: https://kiroween.devpost.com/rules (read on 3 Dec 2026). Devpost text: [DEVPOST.md](DEVPOST.md).

| Requirement (official rules) | Status |
|---|---|
| Built with Kiro, fits the category | ✅ [KIRO_USAGE.md](KIRO_USAGE.md); Frankenstein rationale in the [README](../../README.md#why-frankenstein) |
| Text description of features | ✅ [DEVPOST.md](DEVPOST.md) |
| Functional app URL, free for judges until 29 Jan 2027 | ✅ https://43-205-111-8.sslip.io (EC2, credits cover the period) |
| Login credentials and instructions in the private Devpost field | ⬜ Paste the block from [DEVPOST.md](DEVPOST.md#testing-instructions-private-field-paste-and-add-the-password) with the judge password |
| Public GitHub repo with the code, assets and instructions | ✅ [project-reanimate](https://github.com/chandrakantdubey/project-reanimate) |
| Open-source licence detectable in the About section | ✅ MIT, About website and topics set |
| `/.kiro` at the root, not ignored | ✅ steering, specs m0–m7, hooks, agents |
| Video under 3 min, public on YouTube, shows the project working, no unlicensed music or trademarks | ✅ https://youtu.be/kapCVUyWxAY (2:31, public, no music, synthetic narration credited in the description) |
| How Kiro was used (IDE/CLI, agents, hooks, specs vs vibe coding, steering, MCP, PBT, powers) | ✅ [KIRO_USAGE.md](KIRO_USAGE.md) |
| Pre-existing work disclosed | ✅ [KIRO_USAGE.md#disclosure](KIRO_USAGE.md#disclosure-what-existed-before-kiro) |
| Blog bonus: third-party platform, mentions "Kiroween 2026 hackathon", published before the deadline | ✅ [dev.to](https://dev.to/chandrakantdubey/i-built-an-ai-that-isnt-allowed-to-fix-production-kiro-built-it-with-me-jc7), [Hashnode](https://bluerabbit.hashnode.dev/the-smoke-detector-had-no-sensor-vibe-coding-vs-specs-in-kiro), [Medium](https://medium.com/@919chandrakant/green-tests-broken-app-how-a-kiro-spec-caught-what-vibe-coding-missed-4b855ab2521b) |
| Social Blitz: post starts with `#KiroweenHackathon26` | ✅ [LinkedIn](https://www.linkedin.com/posts/chandra-kant-dubey_kiroweenhackathon26-share-7534319575480475648-_Kez/), [X](https://x.com/__chandrakant__/status/2128552887848673516) |
| No repository edits after the deadline | ⬜ Final commit before 4 Dec 2:00 PM PT |

## Demo video script (target 2:45)

Record against the live host. Cut only waiting time; do not reorder events or edit results.

1. **0:00–0:15 Problem.** "An alert says checkout is failing. It doesn't say why." Landing page.
2. **0:15–0:35 Break it.** Incident Lab: the three-step guide, start "Client timeout regression".
   Run phases tick through; cut the wait until "A real alert fired".
3. **0:35–1:20 Diagnose.** Incident page: the progress strip, the diagnosis with "Backed by" chips,
   "How the AI reached it" (timeline and other causes it checked), click a chip to jump to the
   evidence. Mention: one model call, ~7.5k tokens, every citation checked.
4. **1:20–1:55 Fix, with a human.** "Request a verified fix" → proposal page: the one-line diff,
   sandbox result (old value fails, new value passes), "Approve exact diff", then "Create draft PR".
   Show the PR on GitHub. "Nothing merges or deploys by itself."
5. **1:55–2:15 Same symptoms, different cause.** Replay B: payment slowed, Reanimate refuses to patch
   checkout.
6. **2:15–2:40 Built with Kiro.** `.kiro/` tree (specs, steering, hooks, agents), the security
   reviewer's Critical finding, the CLI auditor run in a terminal.
7. **2:40–2:45 Close.** Live URL and "From production alert to verified fix."

## Before submitting

- [ ] Re-read the rules page for changes
- [x] Upload the video (public) and paste the link into Devpost and the README
- [x] Publish the blog and social posts, paste both URLs
- [ ] Paste the testing instructions with the judge password into the private field
- [ ] Confirm CI is green on `main`
