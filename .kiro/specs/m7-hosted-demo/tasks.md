# M7 — Hosted demo: tasks

- [x] 1. Migration 004: users, sessions, login_attempts
- [x] 2. Auth core in packages/core: scrypt hashing, session create/verify/delete, attempt limiter (unit + property tests)
- [x] 3. API auth: login/logout/me routes, caller resolution, route-role policy table, CSRF origin check, approvals record the user
- [x] 4. Limits: daily lab-run cap (429), daily LLM token budget, stale Reanimate PR sweep
- [x] 5. User CLI (add/list/set-role/reset-password)
- [x] 6. Web: /login page, middleware redirect, cookie forwarding in server components and proxy, user menu, role-aware controls
  - Role-aware hiding not done: a lower role sees the API 403 message. Judge account is approver.
- [x] 7. Network lockdown: compose ports on 127.0.0.1, HOST binding for all Node services
  - API, checkout and payment bind 0.0.0.0 for the Docker telemetry stack; ufw admits only 172.30.0.0/24.
- [x] 8. Deploy artefacts: Caddyfile (headers, blocked paths), systemd units, bootstrap/install/backup scripts
- [x] 9. Tests: auth/role/CSRF/limit API tests; E2E login flow; existing suites green
- [x] 10. Security review with the `security-reviewer` agent; fix every Critical/High finding
- [x] 11. Deploy to EC2; verify acceptance checks from requirements.md on the live host

## Outcome (3 Dec 2026)
- Security review (security-reviewer agent): 1 Critical (Next.js 15.3.3, CVE-2025-66478 RCE; upgraded to 15.5.29), 1 High (root-run scripts in an app-writable tree; tree now root-owned), Mediums and Lows fixed or recorded in docs/SECURITY.md. Per-account lockout deliberately not added (would let anyone lock out the judge account).
- Live at https://43-205-111-8.sslip.io (commit in /opt/reanimate/DEPLOYED_COMMIT). External checks: only 22/80/443 reachable; /internal, /metrics, /healthz 404; private API 401; cross-origin login 403; Let's Encrypt certificate.
- Hosted runs: scenario A classified client_config, verified, draft PR #10 opened with the fine-grained token; scenario B classified downstream, no remediation. Records in docs/evaluation/runs/*-hosted.json.
- Public E2E (12) green against the live host; full E2E (24) and all Vitest suites green locally (docs/evaluation/test-run-2026-12-03.txt).

