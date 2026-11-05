#!/usr/bin/env bash
# Proves a backup is restorable: restores it into a scratch database and compares row counts with the live one.
#   PGHOST=127.0.0.1 PGUSER=emarket PGPASSWORD=... PGDATABASE=emarket ./deploy/restore-verify.sh /var/backups/emarket/emarket-XXXX.sql.gz
# Run monthly and after every change to the schema. To really restore, create an empty database and run: gunzip -c FILE | psql NEWDB
set -euo pipefail
FILE="${1:?usage: restore-verify.sh <backup.sql.gz>}"; LIVE="${PGDATABASE:?set PGDATABASE}"; TMP="restore_check_$$"
trap 'dropdb --if-exists "$TMP" >/dev/null 2>&1 || true' EXIT
gzip -t "$FILE"; createdb "$TMP"; gunzip -c "$FILE" | psql -q -v ON_ERROR_STOP=1 -d "$TMP" >/dev/null
status=0
for t in users products rfqs quotations orders invoices audit_log; do
  a=$(psql -tAc "SELECT count(*) FROM $t" -d "$TMP"); b=$(psql -tAc "SELECT count(*) FROM $t" -d "$LIVE")
  if [ "$a" = "$b" ]; then echo "ok     $t: $a rows"; else echo "differs $t: backup $a, live $b (expected only if data changed after the backup)"; status=2; fi
done
[ $status -eq 0 ] && echo "RESTORE VERIFIED" || echo "RESTORE SUCCEEDED, counts differ"; exit $status
