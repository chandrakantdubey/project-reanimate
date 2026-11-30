# M4 — Remediate: tasks

- [x] Eligibility: top hypothesis must cite a deployment that lowered the allowlisted key
- [x] Value derived from the config at the previous deployed SHA (no constants)
- [x] Deterministic policy: exact file, exact key, restoration, diff touches only that file, equals observed baseline
- [x] Deterministic edit + unified diff + hash shared by proposal, verification and PR — `remediation/config-edit.ts`
- [x] Independent oracle: original must fail, patched must pass — `verification/sandbox.ts`
- [x] Approval bound to diff hash + base SHA + policy version (409 on mismatch)
- [x] PR job rechecks gates, freshness and recomputed diff; head branch from repo + base + SHA + diff; tracking issue closed by the PR
- [x] Verified live: draft PRs #2, #4, #8 on the workload repo; merged by a human; alert resolved after deploy
- [ ] Container isolation for the verifier (no network, CPU/memory caps, non-root)
