#!/usr/bin/env bash
# One-time preparation of a fresh Ubuntu 24.04 server (Amazon Lightsail) for MockView. Safe to run again.
#   sudo bash /opt/mockview/deploy/aws/setup.sh
# It installs Docker, adds swap, creates .env with generated secrets (you fill in the rest), and schedules a daily
# database backup. It never prints a secret.
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ENV_FILE="$HERE/.env"
[ "$(id -u)" -eq 0 ] || { echo "Run with sudo."; exit 1; }

echo "==> System updates and Docker"
export DEBIAN_FRONTEND=noninteractive
apt-get update -q
apt-get install -y -q ca-certificates curl git openssl unattended-upgrades docker.io docker-compose-v2
systemctl enable --now docker

echo "==> Swap (keeps builds from running out of memory)"
if ! swapon --show | grep -q .; then
  fallocate -l 2G /swapfile && chmod 600 /swapfile && mkswap /swapfile >/dev/null && swapon /swapfile
  grep -q '^/swapfile ' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi

echo "==> Settings file"
if [ ! -f "$ENV_FILE" ]; then
  cp "$HERE/env.example" "$ENV_FILE"
fi
chmod 600 "$ENV_FILE"
set_if_empty() {  # set_if_empty NAME VALUE: only fills a value that is still empty, so secrets never change
  if grep -q "^$1=$" "$ENV_FILE"; then sed -i "s|^$1=$|$1=$2|" "$ENV_FILE"; fi
}
set_if_empty POSTGRES_PASSWORD "$(openssl rand -hex 32)"
set_if_empty HIRING_TOKEN_SECRET "$(openssl rand -hex 32)"

echo "==> Daily database backup at 03:15 (kept 14 days in /var/backups/mockview)"
chmod +x "$HERE/backup.sh" "$HERE/deploy.sh"
cat > /etc/cron.d/mockview-backup <<EOF
15 3 * * * root $HERE/backup.sh >> /var/log/mockview-backup.log 2>&1
EOF

echo
echo "Done. Next:"
echo "  1. sudo nano $ENV_FILE      (fill in DOMAIN, Supabase, Gemini and SES values)"
echo "  2. sudo $HERE/deploy.sh     (builds and starts MockView; the first build takes about 10 minutes)"
