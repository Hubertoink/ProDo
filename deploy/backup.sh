#!/bin/sh
set -eu
umask 077
mkdir -p /backups
until pg_isready -q && psql -X -qtAc "SELECT 1 FROM accounts LIMIT 0" >/dev/null 2>&1; do sleep 5; done
while :; do
  slot=$(date -u +%u)
  pg_dump --no-owner --no-acl -Fc -f /tmp/prodo.dump
  tar czf "/backups/day-$slot.partial" -C / tmp/prodo.dump data/files
  mv "/backups/day-$slot.partial" "/backups/day-$slot.tar.gz"
  echo "ProDo backup $(date -u +%FT%TZ)"
  sleep 86400
done
