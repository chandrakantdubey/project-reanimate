# Local Development Setup

## Prerequisites

| Requirement | Version | Notes |
|---|---|---|
| Node.js | ≥ 22 | `node --version` |
| pnpm | ≥ 10 | `npm install -g pnpm` |
| Docker | ≥ 24 | With Compose v2 (`docker compose version`) |

## Quick start (from clean clone)

```bash
# 1. Install dependencies
pnpm install --frozen-lockfile

# 2. Configure environment
cp .env.example .env
# Edit .env — set REANIMATE_API_SECRET, ALERTMANAGER_WEBHOOK_SECRET
# For investigation: set LLM_PROVIDER=openai and OPENAI_API_KEY

# 3. Start infrastructure
pnpm infra:up
# Waits for: postgres, redis, prometheus, alertmanager, otel-collector, loki, tempo

# 4. Apply database migrations
pnpm db:migrate
# Creates all 15 tables in a fresh schema

# 5. Build all packages
pnpm build

# 6. Start services (each in a separate terminal)
pnpm --filter @reanimate/api dev        # API on :3001
pnpm --filter @reanimate/worker dev     # BullMQ worker
pnpm --filter @reanimate/web dev        # UI on :3000
pnpm --filter @reanimate/shop-checkout dev    # Checkout on :3011
pnpm --filter @reanimate/shop-payment dev     # Payment on :3012
pnpm --filter @reanimate/shop-storefront dev  # Storefront on :3010
```

## Environment variables

Copy `.env.example` to `.env`. Required variables:

| Variable | Description | Example |
|---|---|---|
| `DATABASE_URL` | PostgreSQL connection | `postgresql://reanimate:reanimate_local@localhost:5432/reanimate` |
| `REDIS_URL` | Redis connection | `redis://localhost:6379` |
| `REANIMATE_API_SECRET` | API bearer token (≥32 chars) | `openssl rand -hex 32` |
| `ALERTMANAGER_WEBHOOK_SECRET` | Alertmanager auth | `openssl rand -hex 16` |
| `LLM_PROVIDER` | LLM provider | `openai` / `anthropic` / `mock` |
| `OPENAI_API_KEY` | OpenAI key (if provider=openai) | `sk-...` |
| `GITHUB_TOKEN` | GitHub token (for PR creation) | PAT with Contents+PR write |
| `GITHUB_WORKLOAD_REPO` | Workload repository | `your-org/shop-workload` |

## Health checks

After startup, verify:

```bash
curl http://localhost:3001/healthz          # {"status":"ok"}
curl http://localhost:3001/readyz           # {"status":"ok","checks":{"database":true}}
curl http://localhost:3011/healthz          # {"status":"ok","payment_timeout_ms":800}
curl http://localhost:3012/healthz          # {"status":"ok","latency_ms":300}
curl http://localhost:9090/-/ready          # 200 OK
curl http://localhost:9093/-/ready          # 200 OK
```

## Running the two fault scenarios

### Scenario A — Client timeout regression

```bash
# 1. Start with healthy baseline (PAYMENT_TIMEOUT_MS=800 default)
# 2. Generate healthy traffic
RPS=10 TARGET_URL=http://localhost:3011/checkout \
  node services/shop/traffic-generator/dist/index.js

# 3. Inject regression — restart checkout with 100ms timeout
PAYMENT_TIMEOUT_MS=100 node services/shop/checkout/dist/index.js

# 4. Watch Prometheus: checkout 5xx > 20%
# Alertmanager fires → API ingests → worker investigates
# Expected: hypothesis identifies client deadline regression

# 5. Reset
PAYMENT_TIMEOUT_MS=800 node services/shop/checkout/dist/index.js
```

### Scenario B — Downstream dependency degradation

```bash
# 1. Keep checkout at 800ms (unchanged)
# 2. Increase payment latency to 1500ms
curl -X POST http://localhost:3012/internal/config \
  -H "Content-Type: application/json" \
  -d '{"latency_ms": 1500}'

# 3. Same alert fires, same investigation pipeline
# Expected: hypothesis identifies downstream latency, no timeout patch

# 4. Reset
curl -X POST http://localhost:3012/internal/config \
  -d '{"latency_ms": 300}'
```

### Via Incident Lab UI

Navigate to `http://localhost:3000/lab` and use the Start/Reset controls.

## Running tests

```bash
# All unit + property tests
pnpm test:unit

# TypeScript typecheck across all packages
pnpm typecheck

# Full build
pnpm build

# Integration tests (requires running Postgres + Redis)
pnpm test:integration
```

## Alertmanager configuration

The Alertmanager config in `packages/infra/alertmanager.yml` sends webhooks to
`http://host.docker.internal:3001/internal/alerts`. The webhook secret must match
`ALERTMANAGER_WEBHOOK_SECRET` in your `.env`.

For the shared secret in Alertmanager, create the file it references:
```bash
echo -n "$ALERTMANAGER_WEBHOOK_SECRET" > packages/infra/webhook_secret
docker compose -f packages/infra/docker-compose.yml restart alertmanager
```

## Infrastructure services

| Service | Port | Purpose |
|---|---|---|
| PostgreSQL | 5432 | Source of truth |
| Redis | 6379 | BullMQ queue |
| Prometheus | 9090 | Metrics + alert evaluation |
| Alertmanager | 9093 | Alert routing → webhook |
| OTel Collector | 4317/4318 | OTLP ingestion |
| Loki | 3100 | Log storage |
| Tempo | 3200 | Trace storage |

## Known limitations

- Public replay requires running the scenarios live first to capture recordings
- Lab controller for Scenario A currently records a deployment observation; in production
  it would trigger an actual image swap via a deployment system
- LLM provider `mock` returns deterministic placeholder hypotheses — real differential
  diagnosis requires `openai` or `anthropic` with actual API keys
- GitHub PR creation requires a valid token and an accessible repository
- The verification sandbox (isolated patch runner) is stubbed; full isolation requires
  a dedicated container runner implementation (M6)

## Troubleshooting

**Docker containers not starting:** Ensure Docker daemon is running (`systemctl start docker`).

**Database connection refused:** Check `DATABASE_URL` and that postgres container is healthy
(`docker compose -f packages/infra/docker-compose.yml ps postgres`).

**Alertmanager not sending webhooks:** Verify `webhook_secret` file and that
`host.docker.internal` resolves from inside the container. On Linux, add
`--add-host=host.docker.internal:host-gateway` to the alertmanager service.

**Investigation returns insufficient_evidence:** This is correct when Prometheus is
unreachable from the worker. Ensure the worker can reach `localhost:9090` and that
the shop services have been generating traffic for at least 2 minutes.
