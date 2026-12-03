# M7 — Hosted demo: tasks

- [x] 1. Migration 004: users, sessions, login_attempts
- [x] 2. Auth core in packages/core: scrypt hashing, session create/verify/delete, attempt limiter (unit + property tests)
- [ ] 3. API auth: login/logout/me routes, caller resolution, route-role policy table, CSRF origin check, approvals record the user
  - Implemented. Policy-table tests pass; DB-backed session/role/CSRF/429 tests written, not yet run (Postgres down).
- [ ] 4. Limits: daily lab-run cap (429), daily LLM token budget, stale Reanimate PR sweep
  - Implemented (LAB_MAX_RUNS_PER_DAY applies to signed-in users only; LLM_DAILY_TOKEN_BUDGET; PR_AUTO_CLOSE_HOURS). No tests yet.
- [ ] 5. User CLI (add/list/set-role/reset-password)
  - Implemented in apps/api/src/cli/user.ts (also `remove`). Not yet exercised against a database.
- [ ] 6. Web: /login page, middleware redirect, cookie forwarding in server components and proxy, user menu, role-aware controls
  - Implemented except role-aware controls: a lower role sees the API 403 detail instead. Web builds. E2E suite not yet updated to sign in.
- [ ] 7. Network lockdown: compose ports on 127.0.0.1, HOST binding for all Node services
  - Compose ports on 127.0.0.1. Web/storefront/worker bind 127.0.0.1; API, checkout and payment bind 0.0.0.0 because Prometheus/Alertmanager reach them via host-gateway. ufw allows those ports from 172.16.0.0/12 only.
- [ ] 8. Deploy artefacts: Caddyfile (headers, blocked paths), systemd units, bootstrap/install/backup scripts
  - Written under deploy/. Not yet run on the host.
- [ ] 9. Tests: auth/role/CSRF/limit API tests; E2E login flow; existing suites green
- [ ] 10. Security review with the `security-reviewer` agent; fix every Critical/High finding
- [ ] 11. Deploy to EC2; verify acceptance checks from requirements.md on the live host
