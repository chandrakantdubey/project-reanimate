# M7 — Hosted demo: tasks

- [ ] 1. Migration 004: users, sessions, login_attempts
- [ ] 2. Auth core in packages/core: scrypt hashing, session create/verify/delete, attempt limiter (unit + property tests)
- [ ] 3. API auth: login/logout/me routes, caller resolution, route-role policy table, CSRF origin check, approvals record the user
- [ ] 4. Limits: daily lab-run cap (429), daily LLM token budget, stale Reanimate PR sweep
- [ ] 5. User CLI (add/list/set-role/reset-password)
- [ ] 6. Web: /login page, middleware redirect, cookie forwarding in server components and proxy, user menu, role-aware controls
- [ ] 7. Network lockdown: compose ports on 127.0.0.1, HOST binding for all Node services
- [ ] 8. Deploy artefacts: Caddyfile (headers, blocked paths), systemd units, bootstrap/install/backup scripts
- [ ] 9. Tests: auth/role/CSRF/limit API tests; E2E login flow; existing suites green
- [ ] 10. Security review with the `security-reviewer` agent; fix every Critical/High finding
- [ ] 11. Deploy to EC2; verify acceptance checks from requirements.md on the live host
