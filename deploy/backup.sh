#!/usr/bin/env bash
# Daily PostgreSQL backup with retention. Needs the postgres client tools and libpq variables:
#   PGHOST=127.0.0.1 PGUSER=emarket PGPASSWORD=... PGDATABASE=emarket ./deploy/backup.sh /var/backups/emarket
# Cron (02:30 daily):  30 2 * * * cd /opt/emarket && set -a && . ./.env.production && set +a && PGHOST=127.0.0.1 PGUSER=emarket PGPASSWORD=$POSTGRES_PASSWORD PGDATABASE=emarket ./deploy/backup.sh /var/backups/emarket
# Copy the folder off the server too (object storage or another machine); a backup on the same disk is not a backup.
set -euo pipefail
DIR="${1:?usage: backup.sh <backup-dir>}"; KEEP_DAYS="${KEEP_DAYS:-14}"
mkdir -p "$DIR"; umask 077
OUT="$DIR/emarket-$(date +%Y%m%d-%H%M%S).sql.gz"
pg_dump --no-owner --no-privileges --format=plain | gzip -9 > "$OUT.partial"
gzip -t "$OUT.partial"; mv "$OUT.partial" "$OUT"
find "$DIR" -name 'emarket-*.sql.gz' -mtime +"$KEEP_DAYS" -delete
# Uploaded files (set UPLOAD_SRC to the uploads volume path, e.g. /var/lib/docker/volumes/emarket_uploads/_data)
if [ -n "${UPLOAD_SRC:-}" ]; then tar -czf "$DIR/uploads-$(date +%Y%m%d-%H%M%S).tar.gz" -C "$UPLOAD_SRC" . && find "$DIR" -name 'uploads-*.tar.gz' -mtime +"$KEEP_DAYS" -delete; fi
echo "backup ok: $OUT ($(du -h "$OUT" | cut -f1))"
