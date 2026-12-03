#!/usr/bin/env bash
# Daily PostgreSQL dump with 7-day retention. Run by reanimate-backup.timer as root.
set -euo pipefail
DIR=/var/lib/reanimate-backups   # root-only (0700)
STAMP=$(date -u +%Y%m%dT%H%M%SZ)
CONTAINER=$(docker compose -f /opt/reanimate/packages/infra/docker-compose.yml ps -q postgres)
docker exec "$CONTAINER" pg_dump -U reanimate -d reanimate --format=custom > "$DIR/reanimate-$STAMP.dump"
chmod 600 "$DIR/reanimate-$STAMP.dump"
find "$DIR" -name 'reanimate-*.dump' -mtime +7 -delete
echo "backup written: $DIR/reanimate-$STAMP.dump"
