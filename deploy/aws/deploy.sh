#!/usr/bin/env bash
# Build and start MockView, or update it to another version.
#   sudo /opt/mockview/deploy/aws/deploy.sh            rebuild and restart the code that is checked out
#   sudo /opt/mockview/deploy/aws/deploy.sh v1.1.1     switch to a release tag (or a branch name) first
# The database, uploaded files and certificates live in Docker volumes and are kept across updates.
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO="$(cd "$HERE/../.." && pwd)"
ENV_FILE="$HERE/.env"
[ "$(id -u)" -eq 0 ] || { echo "Run with sudo."; exit 1; }
[ -f "$ENV_FILE" ] || { echo "No .env yet: run setup.sh first."; exit 1; }

value() { grep -E "^$1=" "$ENV_FILE" | head -1 | cut -d= -f2-; }
missing=()
for k in DOMAIN SUPABASE_URL SUPABASE_ANON_KEY LLM_API_KEY POSTGRES_PASSWORD HIRING_TOKEN_SECRET; do
  [ -n "$(value "$k")" ] || missing+=("$k")
done
if [ ${#missing[@]} -gt 0 ]; then
  echo "Fill in these settings in $ENV_FILE first: ${missing[*]}"; exit 1
fi
for k in SMTP_USER SMTP_PASSWORD SMTP_FROM; do
  [ -n "$(value "$k")" ] || echo "Note: $k is empty, so invitation e-mails and applicant codes can't be sent yet."
done
domain="$(value DOMAIN)"
case "$domain" in *://*|*/*) echo "DOMAIN must be a bare name like example.com (no https:// or /)."; exit 1;; esac

if [ -n "${1:-}" ]; then
  echo "==> Switching to $1"
  git -C "$REPO" fetch --quiet --tags --prune origin
  if git -C "$REPO" rev-parse --verify --quiet "origin/$1" >/dev/null; then
    git -C "$REPO" checkout --quiet --detach "origin/$1"
  else
    git -C "$REPO" checkout --quiet --detach "$1"
  fi
fi
echo "==> Building and starting $(git -C "$REPO" describe --tags --always)"
compose=(docker compose -f "$HERE/docker-compose.yml" --env-file "$ENV_FILE")
"${compose[@]}" build --pull
"${compose[@]}" up -d --remove-orphans
docker image prune -f >/dev/null

echo "==> Waiting for https://api.$domain/health/ready"
for _ in $(seq 1 60); do
  if curl -fsS "https://api.$domain/health/ready" >/dev/null 2>&1; then
    echo "MockView is up:  https://$domain   (server: https://api.$domain)"
    exit 0
  fi
  sleep 5
done
echo "Not answering over HTTPS yet. Check that DNS points at this server, then look at the logs:"
echo "  sudo docker compose -f $HERE/docker-compose.yml logs --tail 80 caddy backend"
exit 1
