#!/usr/bin/env bash
# Start the full local Reanimate stack: infra (Docker), API, worker, Shop services, web.
# Idempotent: stops any previously started copies first (PID files in .run/).
# Logs: .run/logs/<name>.log
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
RUN="$ROOT/.run"
mkdir -p "$RUN/logs"

"$ROOT/scripts/dev-down.sh" --apps-only >/dev/null 2>&1 || true

if [ ! -f "$ROOT/.env" ]; then
  echo "Missing .env: cp .env.example .env and fill in the secrets first." >&2
  exit 1
fi

echo "==> Alertmanager webhook secret"
bash "$ROOT/packages/infra/setup-alertmanager-secret.sh"

echo "==> Infrastructure (docker compose)"
docker compose -f "$ROOT/packages/infra/docker-compose.yml" up -d --wait >/dev/null
for i in $(seq 1 20); do curl -sf -m 2 http://localhost:13133/ >/dev/null && break; sleep 1; done
curl -sf -m 2 http://localhost:13133/ >/dev/null || { echo "otel-collector health check failed" >&2; exit 1; }
echo "    postgres, redis, prometheus, alertmanager, otel-collector, loki, tempo: up"

if [ "${SKIP_BUILD:-0}" != "1" ]; then
  echo "==> Build"
  (cd "$ROOT" && pnpm build >/dev/null)
fi

start() {
  local name="$1" dir="$2"; shift 2
  # Own session (setsid) so the stack outlives the launching terminal; the process
  # writes its own PID right before exec, so the PID file is exact.
  (cd "$ROOT/$dir" && setsid bash -c 'echo $$ > "$0"; exec "$@"' "$RUN/$name.pid" "$@" \
     >"$RUN/logs/$name.log" 2>&1 </dev/null &)
}

echo "==> Applications"
start api        apps/api                     node dist/server.js
sleep 3   # API applies migrations before the worker starts
start worker     apps/worker                  node dist/worker.js
start payment    services/shop/payment        node --env-file-if-exists=../../../.env dist/index.js
start checkout   services/shop/checkout       node --env-file-if-exists=../../../.env dist/index.js
start storefront services/shop/storefront     node --env-file-if-exists=../../../.env dist/index.js
start web        apps/web                     node node_modules/next/dist/bin/next start -p 3000

echo "==> Health"
for i in $(seq 1 30); do
  ok=1
  for u in 3001/readyz 3011/healthz 3012/healthz 3010/healthz 3000/; do
    curl -sf -m 1 "http://localhost:$u" >/dev/null || { ok=0; break; }
  done
  [ $ok = 1 ] && break
  sleep 1
done
for u in 3001/readyz 3011/healthz 3012/healthz 3010/healthz 3000/; do
  if curl -sf -m 2 "http://localhost:$u" >/dev/null; then echo "    ok   localhost:$u"; else echo "    FAIL localhost:$u (see .run/logs)"; fi
done
echo "Open http://localhost:3000"
