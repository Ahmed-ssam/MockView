#!/usr/bin/env bash
# Daily database backup (run by cron, see setup.sh). Lightsail snapshots also keep the whole disk.
# Restore:  gunzip -c FILE | sudo docker compose -f /opt/mockview/deploy/aws/docker-compose.yml \
#             --env-file /opt/mockview/deploy/aws/.env exec -T db psql -U mockview mockview
set -euo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DEST=/var/backups/mockview
mkdir -p "$DEST" && chmod 700 "$DEST"
file="$DEST/mockview-$(date +%F).sql.gz"
docker compose -f "$HERE/docker-compose.yml" --env-file "$HERE/.env" exec -T db pg_dump -U mockview mockview \
  | gzip > "$file.part"
mv "$file.part" "$file"
find "$DEST" -name 'mockview-*.sql.gz' -mtime +14 -delete
echo "$(date -Is) backup written: $file"
