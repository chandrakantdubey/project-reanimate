# M4 — Verified Remediation

## Purpose

For Scenario A only: a structured, allowlisted configuration patch is deterministically created, independently tested in isolation, explicitly approved, and opened as a real GitHub draft PR.

## Requirements

### REQ-R01 — Remediation eligibility
- WHEN an investigation completes with hypothesis_ready state AND the hypothesis cites a checkout timeout configuration change AND evidence includes a matching deployed diff
- THEN the worker materializes a structured `update_config` action proposal.
- WHEN no such evidence exists (Scenario B, Scenario C, or missing deployment evidence)
- THEN no patch is proposed; the investigation terminates at hypothesis_ready.

### REQ-R02 — Allowlist policy
- WHEN a patch proposal is created
- THEN the deterministic policy engine verifies: changed file is in the allowlist (checkout timeout config only), change type is a single value substitution, expected current value matches actual deployed value, proposed value is evidence-derived (not hardcoded in investigator).
- AND if any policy check fails, the proposal is rejected with reason.

### REQ-R03 — Immutable proposal identity
- WHEN a proposal passes policy
- THEN it receives an immutable diff_hash = sha256(canonical(diff)) and is pinned to base_sha and policy_version.
- AND any change to the diff, base SHA, or policy version creates a new proposal; the old one becomes `stale`.
- Property test: same inputs always produce same diff_hash.

### REQ-R04 — Isolated verification
- WHEN a proposal is in `verifying` state
- THEN the sandbox runner executes in an isolated container: no network, no credentials, no host mounts, capped CPU (1 core) and memory (1 GiB), 120s timeout.
- AND runs the independent regression test suite against the original revision (must FAIL the targeted test).
- AND runs the same suite against the patched revision (must PASS the targeted test + all mandatory tests).
- AND captures test artifacts (output, exit codes, timing).
- AND if original passes or patched fails, transitions to `validation_failed`.

### REQ-R05 — Proposal API
- WHEN `GET /v1/proposals/:id` is called
- THEN the response includes: repository, target branch, base SHA, diff_hash, diff content, affected files, policy checks, verification status, test artifacts.
- AND the diff content is the actual unified diff.

### REQ-R06 — Approval
- WHEN `POST /v1/proposals/:id/approve` is called
- THEN the API verifies: proposal state is `awaiting_approval`, proposal_version matches, diff_hash matches, base_sha matches, policy_version matches, actor has approval role.
- AND if all pass, transitions to `approved` and creates an audit record.
- AND if any check fails, responds 409.
- Property test: approval with wrong diff_hash → 409; approval with stale proposal_version → 409.

### REQ-R07 — Draft PR creation
- WHEN `POST /v1/proposals/:id/pull-request` is called
- THEN the API verifies: proposal is `approved`, verification passed, all identity checks pass, target branch freshness.
- AND creates a real GitHub draft PR in the dedicated workload repository.
- AND the PR includes: summary, evidence references, verification results, Reanimate attribution.
- AND stores the PR number, URL, and head ref.
- AND if the PR already exists (idempotent retry), returns the existing PR — no duplicate.
- AND if GitHub returns an uncertain result, reconciles using branch+head identity before retry.

### REQ-R08 — Remediation Review UI
- WHEN a user opens /incidents/:id/proposals/:proposalId
- THEN they see: repository, target branch, base SHA, diff_hash, unified diff, affected files, policy checks (pass/fail), verification status, test output excerpts, approval state, PR URL (once confirmed).
- AND approval and PR creation buttons are only active for authorized users in the correct state.
- AND a validated patch does NOT show a "service recovered" message.

### REQ-R09 — Rejection
- WHEN `POST /v1/proposals/:id/reject` is called with a reason
- THEN the proposal transitions to `rejected`; an audit record is created; no PR is opened.

## Acceptance criteria

- [ ] Scenario A: proposal created with correct timeout value derived from evidence (not hardcoded).
- [ ] Proposal diff is a real unified diff pinned to actual workload SHA.
- [ ] Original revision fails targeted regression test; patched revision passes.
- [ ] diff_hash is stable and matches content.
- [ ] Approval with wrong hash → 409.
- [ ] Stale approval (proposal already approved/rejected) → 409.
- [ ] Duplicate PR request → same PR URL returned.
- [ ] Sandbox: network call attempt blocked.
- [ ] Scenario B: no proposal created.
- [ ] Real GitHub draft PR URL visible in UI after approval + PR creation.
- [ ] PR appears in GitHub repository.
