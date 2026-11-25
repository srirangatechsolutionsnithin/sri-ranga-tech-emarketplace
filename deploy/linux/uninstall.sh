#!/usr/bin/env bash
# Stop the stack and remove installer-managed units. Data is kept unless explicitly purged.
set -Eeuo pipefail
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=lib/common.sh
source "$SCRIPT_DIR/lib/common.sh"
usage() { cat <<U
Usage: sudo bash deploy/linux/uninstall.sh [--purge-data] [options]
Stops containers, removes the systemd units and the Nginx server block (.bak copy kept). Env files, backups, data and the Neon
database are KEPT. --purge-data additionally deletes $DATA_DIR after a typed confirmation (never touches Neon or backups).
With DB_MODE=local the PostgreSQL data in $DB_DATA_DIR is kept unless you also pass --purge-db (typed confirmation; make a backup first).
$(usage_common)
U
}
srs_init "$@"; srs_load os-detection architecture dependency-check docker-install storage networking environment localdb deployment health backup
require_root; purge=0; purgedb=0; for a in "${EXTRA_ARGS[@]:-}"; do case "$a" in --purge-data) purge=1 ;; --purge-db) purgedb=1 ;; "") ;; *) die "unknown option $a" ;; esac; done
confirm_yes "Stop the eMarketplace containers and remove installer-managed units?" || die "Cancelled."
have docker && compose down 2>/dev/null || true
for u in sri-ranga-emarket.service sri-ranga-emarket-backup.timer sri-ranga-emarket-backup.service; do
  [[ -f /etc/systemd/system/$u ]] && { run systemctl disable --now "$u" 2>/dev/null || true; run rm -f "/etc/systemd/system/$u"; }; done
run systemctl daemon-reload
[[ -f /etc/nginx/conf.d/emarket.conf ]] && { run mv /etc/nginx/conf.d/emarket.conf "/etc/nginx/conf.d/emarket.conf.removed.$(date +%Y%m%d%H%M%S)"; have nginx && nginx -t 2>/dev/null && run systemctl reload nginx; }
if [[ "$purge" == 1 ]]; then confirm_typed "DELETE-APP-DATA" "This permanently deletes $DATA_DIR (uploads, log exports). Backups and Neon are untouched."; run rm -rf -- "${DATA_DIR:?}"; fi
if [[ "$purgedb" == 1 ]]; then [[ "$DB_MODE" == local ]] || die "--purge-db applies only to DB_MODE=local"; confirm_typed "DELETE-DATABASE" "This permanently deletes the local PostgreSQL data in $DB_DATA_DIR. Back it up first; backups and Neon are untouched."; run rm -rf -- "${DB_DATA_DIR:?}"; fi
ok "Uninstalled. Kept: env files, backups$([[ $purge == 0 ]] && echo ", $DATA_DIR"), Neon database."
