# Security and Threat Model

## Trust boundaries

1. **Anonymous/public replay viewer:** only vetted static recordings and read-only APIs; no GitHub/model/cluster credentials.
2. **Live user UI:** authenticated, CSRF-protected mutations; RBAC determines investigate/approve.
3. **Alertmanager ingest:** separately protected ingress; authenticated webhook payload still untrusted.
4. **Telemetry backends:** queries must be bounded, data may contain secrets, PII and adversarial text.
5. **Repository contents:** source, issues, commit messages and README files are untrusted model input.
6. **Model output:** treated as *suggestions*, not authority; typed schema & evidence validator required.
7. **Patch runner:** disposable, unprivileged isolated environment; no network, credentials, host sockets or kubeconfig.
8. **GitHub App:** separately scoped installation token with Contents RW and Pull Requests RW only during the authorized PR phase; metadata read and minimal extra permissions as justified.

## Incident Lab security

The lab controller is an isolated privileged component with only predeclared workload actions, separate authorization, private ground truth storage, serialized run ownership, TTL, traffic quotas and cleanup. The investigator, replay, model and sandbox have no lab control credentials or evaluator access. Never expose host/container orchestration sockets to web or model processes. Prevent arbitrary command, target, revision or image input. Public live lab is not a P0 requirement; enable only with per-session isolation or explicitly serialized access, resource caps and abuse controls. Public replay has no mutations.

## Threat table

| Threat | Controls | Test |
| --- | --- | --- |
| Lab escape / abuse | fixed environment and allowlisted actions, one active run, TTL and rate limits, separate roles | unauthorized target/start rejected; expired run stops traffic |
| Ground truth leakage | private lab control records; neutral alert labels; bounded deployed source retrieval | input audit confirms no scenario names, oracle or control events |
| Forged alerts / incident DoS | bearer verification, private routing, 128 KB body limit, rate limiting, per-project mapping | unauthorized webhook 401; oversized 413 |
| Duplicate or replayed alert | unique event and episode key, deterministic job IDs, state guard | 10 identical deliveries => 1 incident |
| Prompt injection in log or commit | label all retrieved data as untrusted, schema-only model output, no tools for arbitrary commands, reject source-external evidence | malicious string attempts to bypass approval -> rejected |
| Secret leakage to LLM | scrub credentials and identifiers, redact telemetry excerpts, encrypt integration secrets, do not send full env/repo | synthetic secret in log absent from LLM request |
| Malicious patch exfiltration | allowlist paths, diff size cap, sandbox without egress, no docker socket, no ambient secrets | patch attempts network call -> blocked |
| Unauthorized approval | authenticated subject, RBAC, diff-hash and optimistic version binding, audit | stale/anonymous approval rejected |
| Wrong branch PR or duplicate PR | pin repository & base SHA, deterministic head branch, read-before-create | repeated retries => same PR |
| SSRF via telemetry or GitHub URLs | fixed provider hostnames/config, no user-provided arbitrary URL fetch, deny cloud metadata IPs | blocked host test |
| Dependency/supply chain attack | lockfile, provenance where available, minimal container privileges, image digests, Dependabot/CI scan | CI scan gates |

## Remediation policy (MVP)

- Allowed files: targeted checkout timeout configuration and associated tests **only**.
- Never run generative shell commands; enforce a predefined test command mapping per repository.
- Before verification, show exact diff, base SHA, changed-file list, policy checks and diff hash.
- Verification runner: nonroot, read-only root filesystem where possible, cap CPU/memory/time, isolated filesystem, egress off, no cloud credentials, no Kubernetes privileges.
- Any change to diff, base commit or policy version invalidates previous verification and approval. Recheck target-branch freshness immediately before PR creation.
- Human clicks approve and opens PR separately; no direct merge or deploy.

## Execution and authorization controls

- Treat the verification runner as hostile-code execution, not an ordinary application container. Use a dedicated isolated execution environment with enforced egress denial, no host mounts/sockets, dropped capabilities, resource limits and a pinned dependency image. Do not expose an arbitrary public execution endpoint.
- Validate canonical paths, symlinks, file types, rename/delete operations and patch size before application. Reject edits to mandatory test harnesses, dependency manifests, build scripts, workflows and runner configuration.
- Run mandatory independent regression tests, not solely tests supplied by the model.
- Check project scope, role, proposal state and verification identity server-side at every mutation. Record approval/rejection separately from PR creation.
- Public replay is exported through a redaction and secret-scanning gate and served separately from live integration credentials.

## Auth strategy
Public replay uses an **isolated read-only replay** without authentication.

**Accepted deviation (hosted demo, M7):** the original plan required OIDC or an established provider before public exposure. For the Kiroween hosted demo we instead use a small built-in scheme, because it needs no third-party account and the user set is a handful of invited accounts created from the server shell (no sign-up endpoint):

- scrypt password hashes (random 16-byte salt, constant-time compare, a dummy hash for unknown emails, one error message for both cases); passwords are generated (~144 bits) by `apps/api/src/cli/user.ts` and printed once;
- sessions are 32 random bytes in an HttpOnly, SameSite=Lax, Secure cookie; only the SHA-256 is stored; 7-day expiry; logout deletes the row; a password or role change ends the user's sessions;
- roles viewer < operator < approver, enforced server-side by one policy table; unlisted `/v1` routes fail closed (GET needs viewer, anything else needs approver);
- every browser mutation, including login and logout, must carry `Origin: PUBLIC_ORIGIN`; the API refuses to start in production without `PUBLIC_ORIGIN`;
- sign-in throttling: 10 attempts per 15 minutes per IPv4 address or IPv6 /64, recorded before the password is checked; at most 2 scrypt hashes run at once. There is deliberately no per-account lockout, so a stranger cannot lock the judge account out.

Revisit with OIDC before any use beyond the demo.

## Audit and privacy

Append-only audit records: actor ID, action, target ID, correlation ID, timestamp, outcome and sanitized metadata. Restrict retention and access. Don't log tokens, bearer authorization or prompt bodies containing user data. Enable TLS and encryption at rest when deployed.

## Explicit prohibited MVP actions

Autonomous deployment/rollback; `kubectl apply/delete`; GitHub merge to protected branch; updating unrelated repository paths; executing remote commands from LLM output; sending private repo/cluster secrets to a model; displaying unredacted operational logs in public replay.

## Implementation status (3 Dec 2026)

| Control | Status |
|---|---|
| Webhook bearer secret, 128 KB limit, schema validation | Implemented; tests for 401, 413, 422 |
| Service bearer secret (scripts, tests) | Implemented; treated as approver; the web app no longer holds it, E2E check on served HTML/JS |
| Per-user auth, CSRF, RBAC | Implemented as described under Auth strategy; API tests for 401, 403 (role and cross-origin), 429, malformed cookies; E2E sign-in, redirect and sign-out. **Not implemented:** project isolation (one project) and role-aware hiding of controls (a lower role sees the API's 403 message) |
| Hosted-demo abuse limits | 12 lab runs per rolling 24 h for signed-in users (429); 300k model tokens per 24 h (investigation fails before calling the model); unmerged Reanimate PRs closed after 24 h, never merged |
| Network exposure (hosted demo) | Caddy on 80/443 forwards only to the web app on 127.0.0.1:3000 and returns 404 for `/internal/*`, `/metrics`, `/healthz`, `/readyz`; Docker ports bound to 127.0.0.1; API, checkout and payment listen on all interfaces for the Docker telemetry stack, ufw admits only the compose subnet 172.30.0.0/24, and the EC2 security group allows only 22 (one address), 80 and 443 |
| Host privilege separation | Code and `.env` root-owned (`.env` root:reanimate 0640); services run as the unprivileged `reanimate` user with systemd sandboxing and may write only to `/var/lib/reanimate`; the shop services get no `.env` at all |
| Dependencies | Next.js 15.5.29 / React 19.1.10 (patched for CVE-2025-66478 and later advisories). Remaining `pnpm audit --prod` items are build-time or not reachable: PostCSS (build only), sharp (image optimiser disabled), Playwright (optional peer, tests only), cross-spawn (Windows only), zod 3 memory use (bodies capped at 1 MB by Caddy, 4 KB on login) |
| Ground-truth isolation | Scenario selector stays in `lab_run_ground_truth` and the lab module; neutral commits, release IDs and labels; generic prompt |
| Telemetry and repo content as untrusted data | Evidence wrapped in markers in the prompt; pattern-based redaction of injection text in logs; [poisoned-log run](evaluation/README.md#prompt-injection-through-logs) |
| Model output validation | Zod schema; every cited evidence ID must belong to the investigation; bounded repair retries |
| Deterministic remediation policy | One file (`src/config/checkout.ts`), one key, restoration only, diff touches nothing else, value must equal the previous deployed revision |
| Verifier isolation | Child process with an empty environment (PATH only), private temp dir, 30 s timeout, 1 MB output cap. **Not yet:** network egress denial, CPU/memory caps, non-root container. Needed before running anything but the fixed oracle |
| Approval binding and PR gates | Diff hash + base SHA + policy version; PR job rechecks approval, verification, branch freshness and recomputed diff hash |
| GitHub credentials | `gh` CLI ([ADR 0004](adr/0004-gh-cli.md)). Locally: the developer's `gh` login. Hosted demo: a fine-grained `GH_TOKEN` limited to the workload repository with Contents, Pull requests and Issues read/write (Issues because each PR closes a tracking issue) |
| Secrets in repo/history | gitleaks in CI; full-history scan clean |
| Lab controls | Fixed actions only (one config key, one latency value); no arbitrary targets, refs or commands; one active run; TTL reset |
