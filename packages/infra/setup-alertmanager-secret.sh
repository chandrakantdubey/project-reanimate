#!/usr/bin/env bash
# Write alertmanager webhook secret to packages/infra/webhook_secret.
# Run once after copying .env.example to .env.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
ENV_FILE="$(dirname "$(dirname "$SCRIPT_DIR")")/.env"

# If not already in environment, extract directly from .env using grep+cut
if [ -z "${ALERTMANAGER_WEBHOOK_SECRET:-}" ] && [ -f "$ENV_FILE" ]; then
  val="$(grep -E '^ALERTMANAGER_WEBHOOK_SECRET=' "$ENV_FILE" | cut -d= -f2- | tr -d $'\r')"
  ALERTMANAGER_WEBHOOK_SECRET="${val}"
fi

if [ -z "${ALERTMANAGER_WEBHOOK_SECRET:-}" ]; then
  echo "ERROR: ALERTMANAGER_WEBHOOK_SECRET is not set."
  echo "  Add it to .env:  ALERTMANAGER_WEBHOOK_SECRET=your-secret-here"
  exit 1
fi

printf '%s' "$ALERTMANAGER_WEBHOOK_SECRET" > "$SCRIPT_DIR/webhook_secret"
# 644: Alertmanager runs as "nobody" inside the container and must read this bind mount.
# Local-dev trade-off: other local users can read it. Use a secrets manager outside local dev.
chmod 644 "$SCRIPT_DIR/webhook_secret"
echo "Done. Alertmanager webhook secret written to packages/infra/webhook_secret"
