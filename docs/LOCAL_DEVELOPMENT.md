# Local Development

Every command here was run on Linux (Fedora, Docker 29, Node 22.23, pnpm 10.34) on 30 Nov 2026.

## Prerequisites

| Requirement | Why |
|---|---|
| Node.js ≥ 22 | `process.loadEnvFile`, `--env-file-if-exists` |
| pnpm ≥ 10 | workspace and frozen lockfile |
| Docker + Compose v2 | Postgres, Redis, Prometheus, Alertmanager, OTel Collector, Loki, Tempo |
| `gh` CLI, logged in (`gh auth login`, `repo` scope) | lab commits and draft PRs on the workload repo |
| About 3 GB free RAM | infra containers plus seven Node processes |

## Setup

```bash
pnpm install --frozen-lockfile
cp .env.example .env
```

Edit `.env`:

| Variable | Required | Notes |
|---|---|---|
| `REANIMATE_API_SECRET` | yes | ≥ 32 chars, `openssl rand -hex 32` |
| `ALERTMANAGER_WEBHOOK_SECRET` | yes | ≥ 16 chars, `openssl rand -hex 16`; `dev-up.sh` writes it to `packages/infra/webhook_secret` for Alertmanager |
| `LLM_BASE_URL`, `LLM_API_KEY`, `LLM_MODEL` | no | any OpenAI-compatible endpoint. Empty → rule-based mock, labelled as mock |
| `GITHUB_REPO` | for lab/PRs | workload repo the investigator reads and PRs target |

Every process reads the repository-root `.env`. Values already set in the shell take precedence,
which is how you override one setting for a single run.

Check the model endpoint before a run:

```bash
pnpm --filter @reanimate/worker build && cd apps/worker && node dist/llm/check.js
```

## Start and stop

```bash
./scripts/dev-up.sh          # docker compose up --wait, build, start apps, health summary
SKIP_BUILD=1 ./scripts/dev-up.sh
./scripts/dev-down.sh        # stop apps and infra containers
./scripts/dev-down.sh --apps-only
```

`dev-up.sh` is idempotent: it stops copies it started before. PIDs and logs are in `.run/`
(`.run/logs/api.log`, `worker.log`, `checkout.log`, `payment.log`, `storefront.log`, `web.log`).

| Process | Port | Health |
|---|---|---|
| Web (Next.js) | 3000 | `/` |
| API (Fastify) | 3001 | `/healthz`, `/readyz`, `/metrics` |
| Storefront | 3010 | `/healthz` |
| Checkout | 3011 | `/healthz`, `/metrics` |
| Payment | 3012 | `/healthz`, `/metrics` |
| Prometheus | 9090 | `/-/ready` |
| Alertmanager | 9093 | `/-/ready` |
| Loki | 3100 | `/ready` |
| Tempo | 3200 | `/ready` |
| OTel Collector | 4317/4318, health 13133 | `:13133/` |
| Postgres / Redis | 5432 / 6379 | |

The API applies database migrations at startup; `pnpm db:migrate` applies them on demand.

## Run the scenarios

From the UI: open `/lab`, wait for all readiness checks, press **Start run**. The run verifies a
20 s healthy baseline, injects the fault, and links the incident when the alert fires (about 80 s).

From the terminal, with the same API calls:

```bash
node scripts/scenario.mjs a --remediate --no-reset --expect client_config
#   review and merge the draft PR on GitHub, then reset the run from /lab:
#   the reset deploys the merged revision and the alert resolves
node scripts/scenario.mjs b --remediate --expect downstream
```

Each run writes a record to `docs/evaluation/runs/`. Missing-evidence check: restart the worker with
`PROMETHEUS_URL=http://localhost:9 TEMPO_URL=http://localhost:9` and run scenario b with
`--expect insufficient`.

Capture public replays from finished incidents:

```bash
cd apps/worker && node dist/replay/cli.js <incidentId> scenario-a "<title>" "<description>"
```

## Tests

```bash
pnpm lint
pnpm typecheck
pnpm test:unit                                   # API tests need the local Postgres
pnpm --filter @reanimate/web exec playwright install chromium   # once
pnpm --filter @reanimate/web exec playwright test               # needs the running stack
```

CI (`.github/workflows/ci.yml`) runs lint, typecheck, the unit and integration tests against a
Postgres service, the public-replay E2E subset and gitleaks.

## Troubleshooting

| Symptom | Cause and fix |
|---|---|
| Lab start disabled | a readiness check fails; the Lab page shows which service is down |
| No incident after 2 minutes | Prometheus target down (`localhost:9090/targets`), or Alertmanager cannot reach the API: check `packages/infra/webhook_secret` exists and matches `.env`, then `docker compose -f packages/infra/docker-compose.yml restart alertmanager` |
| Webhook returns 401 | the secret in `webhook_secret` differs from `ALERTMANAGER_WEBHOOK_SECRET`; rerun `bash packages/infra/setup-alertmanager-secret.sh` |
| Investigation `insufficient_evidence` | no metric samples: services were not scraped long enough or Prometheus was unreachable from the worker |
| Investigation `failed` | see `failure_reason`; model errors (403 model access, timeouts, truncation) are recorded there |
| Worker exits at start | half-configured LLM settings; the message names the missing variable |
| Proposal `stale` | the workload base branch moved after approval; request a new investigation |
| Port already in use | an old copy is running: `./scripts/dev-down.sh --apps-only` |
| `host.docker.internal` unreachable from containers | Linux needs the `extra_hosts: host-gateway` entries in the compose file (present) and a firewall that allows the Docker bridge |

## Cleanup

`./scripts/dev-down.sh` stops everything. `docker compose -f packages/infra/docker-compose.yml down -v`
also deletes the Postgres, Prometheus, Loki and Tempo volumes.
