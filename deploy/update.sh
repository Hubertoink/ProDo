#!/bin/sh
# Use from the new release in the existing Compose directory, with its .env and project name.
set -eu
umask 077
cd "$(dirname "$0")/.."
docker compose config -q
for service in database app backup; do
  test -n "$(docker compose ps -q --status running "$service")" || {
    echo "Bestehender Dienst $service fehlt. Prüfe das Compose-Projekt." >&2
    exit 1
  }
done
mkdir -p backups
file="backups/before-update-$(date -u +%Y%m%dT%H%M%SZ).tar.gz"
test ! -e "$file"
docker compose build --provenance=false app backup
# Stop writers only after both images have been built. A failed backup restarts the old app.
trap 'docker compose start app' EXIT
docker compose stop app
docker compose run --rm --no-deps -T --entrypoint sh backup -ec '
  pg_dump --no-owner --no-acl -Fc -f /tmp/prodo.dump
  pg_restore --list /tmp/prodo.dump >/dev/null
  tar czf - -C / tmp/prodo.dump data/files
' > "$file.partial"
gzip -t "$file.partial"
tar tzf "$file.partial" | grep -Fx tmp/prodo.dump >/dev/null
tar tzf "$file.partial" | grep -E '^data/files/?$' >/dev/null
mv "$file.partial" "$file"
echo "Sicherung geprüft und gespeichert in $file"
trap - EXIT
docker compose up -d --no-deps --no-build app backup
address=$(docker compose port app 8080)
curl --retry 20 --retry-delay 2 --retry-all-errors --max-time 5 --fail --silent --show-error "http://$address/health" | grep -F '"ok":true'
echo "ProDo aktualisiert."
