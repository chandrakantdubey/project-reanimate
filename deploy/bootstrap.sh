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
# Code and config are root-owned (the app user cannot change what root later runs);
# the app user writes only to /var/lib/reanimate. Backups are root-only.
install -d -o root -g root -m 755 /opt/reanimate
install -d -o reanimate -g reanimate -m 750 /var/lib/reanimate
install -d -o root -g root -m 700 /var/lib/reanimate-backups

# Firewall. Docker-published ports are bound to 127.0.0.1 in docker-compose.yml.
# API (3001), checkout (3011) and payment (3012) listen on all interfaces so Prometheus and
# Alertmanager containers can reach them; only the pinned compose subnet may connect.
ufw default deny incoming
ufw default allow outgoing
ufw allow 22/tcp
ufw allow 80/tcp
ufw allow 443/tcp
ufw allow from 172.30.0.0/24 to any port 3001,3011,3012 proto tcp
ufw --force enable

systemctl enable --now docker
systemctl enable caddy
echo "bootstrap done. Next: git clone into /opt/reanimate (as root), write /opt/reanimate/.env, run deploy/install.sh"
