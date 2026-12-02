# M7 — Hosted demo for judges: requirements

## Context

Judges must be able to use Reanimate from a browser until the end of judging (29 Jan 2027),
free of charge and without restriction. The host is one AWS EC2 instance reachable over the
public internet. Today the live API uses one shared bearer secret, infrastructure ports bind
to all interfaces, and lab runs and model calls are unlimited. None of that may face the internet.

## Users

| Role | Can |
|---|---|
| Anonymous visitor | Landing page, public replays |
| `viewer` | Mission Control, incidents, investigations, proposals (read) |
| `operator` | + start/reset lab runs, start investigations, request remediation |
| `approver` | + approve/reject proposals, request draft PRs |

Judges get one shared `approver` account (credentials only in the private Devpost field).

## Requirements (EARS)

### R1 Authentication
1. WHEN a user submits a valid email and password THE SYSTEM SHALL create a session and set an
   HttpOnly, Secure, SameSite=Lax cookie containing a random token of at least 256 bits.
2. THE SYSTEM SHALL store only a hash of the session token and a scrypt hash (random salt) of the password.
3. WHEN credentials are invalid THE SYSTEM SHALL respond with the same message and similar timing
   whether or not the email exists.
4. WHEN more than 10 failed logins occur for one IP within 15 minutes THE SYSTEM SHALL reject further
   attempts from that IP for 15 minutes.
5. WHEN a user logs out THE SYSTEM SHALL delete the session server-side.
6. Sessions SHALL expire after 7 days.

### R2 Authorization
1. Every `/v1/*` route except replay SHALL require a valid session or the service bearer secret.
2. Mutating routes SHALL enforce the minimum role listed above, server-side.
3. Approvals and rejections SHALL record the authenticated user's id, not a constant.
4. WHEN a cookie-authenticated request mutates state and its Origin header does not match the
   configured public origin THE SYSTEM SHALL reject it with 403.

### R3 Abuse and cost limits
1. THE SYSTEM SHALL allow at most `LAB_MAX_RUNS_PER_DAY` (default 12) lab starts per UTC day.
2. WHEN the model tokens used in the current UTC day reach `LLM_DAILY_TOKEN_BUDGET` (default 300000)
   THE SYSTEM SHALL skip the model call and record the investigation as failed with a budget reason.
3. Draft PRs opened by Reanimate that are older than 24 hours and unmerged SHALL be closed
   automatically with an explanatory comment (never merged).

### R4 Network exposure
1. Only ports 80 and 443 (reverse proxy) and 22 (SSH, restricted by the security group) SHALL accept
   connections from outside the host.
2. Postgres, Redis, Prometheus, Alertmanager, Loki, Tempo, the OTel collector, the API, the worker,
   the Shop services and the web server SHALL bind to 127.0.0.1 or the Docker network only.
3. The reverse proxy SHALL NOT forward `/internal/*` or `/metrics`.
4. THE SYSTEM SHALL serve HTTPS with a valid certificate and send HSTS, nosniff and frame-ancestors headers.

### R5 Operations
1. All processes SHALL start on boot and restart on failure (systemd).
2. A health check SHALL report each component; a daily Postgres dump SHALL be kept for 7 days.
3. THE SYSTEM SHALL keep running unattended until 29 Jan 2027 within the AWS credit budget.

## Acceptance

- An anonymous request to any private `/v1/*` route returns 401; a viewer's mutation returns 403.
- Login brute force from one IP is blocked after 10 failures.
- `ss -ltn` on the host shows only 22, 80, 443 on non-loopback addresses.
- `https://<host>/internal/alerts` and `/metrics` return 404 through the proxy.
- The 13th lab start of a day returns 429; an investigation after the token budget is spent records `failed` with the budget reason and no model call.
- A judge can log in, start a lab run, watch the incident, approve and open a draft PR, all over HTTPS.
