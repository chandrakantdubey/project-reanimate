#!/usr/bin/env bash
# Stop the processes started by dev-up.sh. With --apps-only, leave Docker infra running.
set -uo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
RUN="$ROOT/.run"

stop_pid() {
  local pid="$1" label="$2"
  kill "$pid" 2>/dev/null || return 0
  for _ in $(seq 1 50); do kill -0 "$pid" 2>/dev/null || { echo "stopped $label ($pid)"; return 0; }; sleep 0.1; done
  kill -9 "$pid" 2>/dev/null && echo "killed $label ($pid) after 5 s"
}

for f in "$RUN"/*.pid; do
  [ -e "$f" ] || continue
  pid="$(cat "$f")"
  kill -0 "$pid" 2>/dev/null && stop_pid "$pid" "$(basename "$f" .pid)"
  rm -f "$f"
done

# Fallback: processes started by hand from this checkout (matched by working directory)
for pid in $(pgrep -f "node .*dist/(server|worker|index)\.js|next start|next-server" || true); do
  cwd="$(readlink "/proc/$pid/cwd" 2>/dev/null || true)"
  case "$cwd" in
    "$ROOT"/*) stop_pid "$pid" "stray ${cwd#"$ROOT"/}";;
  esac
done

if [ "${1:-}" != "--apps-only" ]; then
  docker compose -f "$ROOT/packages/infra/docker-compose.yml" stop >/dev/null && echo "stopped infra containers"
fi
