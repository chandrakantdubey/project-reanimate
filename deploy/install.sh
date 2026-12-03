#!/usr/bin/env bash
# Build and (re)start Reanimate from /opt/reanimate (run as root). Safe to re-run after `git pull`.
# The tree stays root-owned: services run as `reanimate` and can only read it.
set -euo pipefail
[ "$(id -u)" = 0 ] || { echo "run as root (sudo)" >&2; exit 1; }
APP=/opt/reanimate
cd "$APP"
[ -f .env ] || { echo "missing $APP/.env" >&2; exit 1; }
chown root:reanimate .env && chmod 640 .env
for k in PUBLIC_ORIGIN REANIMATE_API_SECRET ALERTMANAGER_WEBHOOK_SECRET GH_TOKEN POSTGRES_PASSWORD; do
  grep -qE "^$k=.+" .env || { echo ".env is missing $k" >&2; exit 1; }
done

pnpm install --frozen-lockfile
pnpm build
chown -R root:root "$APP" && chown root:reanimate .env
install -d -o reanimate -g reanimate -m 750 apps/web/.next/cache

install -m 644 deploy/systemd/*.service deploy/systemd/*.target deploy/systemd/*.timer /etc/systemd/system/
install -m 644 deploy/Caddyfile /etc/caddy/Caddyfile
systemctl daemon-reload
systemctl enable reanimate.target reanimate-backup.timer
systemctl restart reanimate-infra.service
systemctl restart reanimate-api.service
sleep 3
systemctl restart reanimate-worker reanimate-payment reanimate-checkout reanimate-storefront reanimate-web
systemctl start reanimate-backup.timer
caddy validate --config /etc/caddy/Caddyfile >/dev/null
systemctl reload-or-restart caddy

for u in 3001/readyz 3011/healthz 3012/healthz 3010/healthz 3000/; do
  for i in $(seq 1 30); do curl -sf -m 1 "http://127.0.0.1:$u" >/dev/null && break; sleep 1; done
  if curl -sf -m 2 "http://127.0.0.1:$u" >/dev/null; then echo "ok   $u"; else echo "FAIL $u (journalctl -u reanimate-*)"; fi
done
echo "Listening sockets (expect only 22, 80, 443 on public addresses):"
ss -ltnH | awk '{print $4}' | sort -u
