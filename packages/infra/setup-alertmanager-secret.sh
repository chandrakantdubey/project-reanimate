#!/usr/bin/env bash
# Write alertmanager webhook secret from .env or environment variable.
# Run this once after copying .env.example to .env.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
ENV_FILE="$(dirname "$SCRIPT_DIR")/.env"

if [ -f "$ENV_FILE" ]; then
  source "$ENV_FILE"
fi

if [ -z "${ALERTMANAGER_WEBHOOK_SECRET:-}" ]; then
  echo "ERROR: ALERTMANAGER_WEBHOOK_SECRET is not set. Set it in .env first."
  exit 1
fi

echo -n "$ALERTMANAGER_WEBHOOK_SECRET" > "$SCRIPT_DIR/webhook_secret"
chmod 600 "$SCRIPT_DIR/webhook_secret"
echo "Alertmanager webhook secret written to packages/infra/webhook_secret"
