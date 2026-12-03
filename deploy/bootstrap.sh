#!/usr/bin/env bash
# One-time host setup for the Reanimate hosted demo on Ubuntu 26.04 (run as root).
# Installs only Ubuntu-archive packages, creates the unprivileged `reanimate` user,
# and closes every port except SSH, HTTP and HTTPS.
set -euo pipefail
[ "$(id -u)" = 0 ] || { echo "run as root (sudo)" >&2; exit 1; }

export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
apt-get install -y -qq ca-certificates curl git ufw caddy gh docker.io docker-compose-v2 nodejs npm
node -v | grep -q '^v22\.' || { echo "expected Node 22, got $(node -v)" >&2; exit 1; }
npm install -g --silent pnpm@10.34.9

id reanimate >/dev/null 2>&1 || useradd --system --home-dir /var/lib/reanimate --create-home --shell /usr/sbin/nologin reanimate
install -d -o reanimate -g reanimate -m 750 /opt/reanimate /var/lib/reanimate/backups

# Firewall. Docker-published ports are bound to 127.0.0.1 in docker-compose.yml.
# API (3001), checkout (3011) and payment (3012) listen on all interfaces so Prometheus and
# Alertmanager containers can reach them; only Docker bridge networks may connect.
ufw default deny incoming
ufw default allow outgoing
ufw allow 22/tcp
ufw allow 80/tcp
ufw allow 443/tcp
ufw allow from 172.16.0.0/12 to any port 3001,3011,3012 proto tcp
ufw --force enable

systemctl enable --now docker
systemctl enable caddy
echo "bootstrap done. Next: clone into /opt/reanimate as reanimate, write .env, run deploy/install.sh"
