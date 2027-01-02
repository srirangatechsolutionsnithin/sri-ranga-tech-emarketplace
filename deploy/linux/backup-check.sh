#!/usr/bin/env bash
# Read-mostly check of the backup setup: encryption key, off-site destination (write/read/delete self-test), timer, last backup.
# Changes nothing except a tiny temporary object under <BACKUP_REMOTE>/.selftest that it deletes again.
set -Eeuo pipefail
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=lib/common.sh
source "$SCRIPT_DIR/lib/common.sh"
usage() { cat <<U
Usage: sudo bash deploy/linux/backup-check.sh
Checks: BACKUP_REMOTE reachable (write, read back, delete), BACKUP_GPG_RECIPIENT key present, daily timer active,
age of the last successful backup, newest backup held off-site. Exit status is non-zero if anything failed.
$(usage_common)
U
}
srs_init "$@"; srs_load os-detection architecture dependency-check docker-install storage networking environment localdb deployment health backup
bad=0
if [[ -z "$BACKUP_REMOTE" ]]; then fail "BACKUP_REMOTE is not set in $CONFIG_FILE (backups exist only on this VM)"; bad=1
else
  if bk_remote_selftest; then ok "off-site destination works: $BACKUP_REMOTE (write, read back, delete)"; else fail "off-site destination test failed: $BACKUP_REMOTE"; bad=1; fi
  latest="$(bk_remote_list 2>/dev/null | tail -n 1 || true)"
  if [[ -n "$latest" ]]; then ok "newest off-site backup: $latest"; else warn "no backup on the off-site destination yet (run backup.sh once)"; fi
fi
if [[ -n "$BACKUP_GPG_RECIPIENT" ]]; then
  if have gpg && gpg --list-keys "$BACKUP_GPG_RECIPIENT" >/dev/null 2>&1; then ok "GPG public key for $BACKUP_GPG_RECIPIENT is present (the private key must NOT be on this VM)"
    if gpg --list-secret-keys "$BACKUP_GPG_RECIPIENT" >/dev/null 2>&1; then warn "the private key is on this VM; remove it, otherwise encryption does not protect against VM theft"; fi
  else fail "BACKUP_GPG_RECIPIENT=$BACKUP_GPG_RECIPIENT but gpg or that public key is missing (backups will be discarded)"; bad=1; fi
else warn "BACKUP_GPG_RECIPIENT not set: dumps are not encrypted"; fi
if have systemctl && systemctl is-active --quiet sri-ranga-emarket-backup.timer 2>/dev/null; then ok "daily backup timer is active"; else fail "backup timer is not active (sudo bash deploy/linux/install.sh --install-backup-timer)"; bad=1; fi
if [[ -f "$BACKUP_DIR/last-success" ]]; then
  age=$(( ( $(date +%s) - $(stat -c %Y "$BACKUP_DIR/last-success") ) / 3600 ))
  if (( age <= 36 )); then ok "last successful backup ${age} h ago"; else fail "last successful backup ${age} h ago (limit 36 h)"; bad=1; fi
else fail "no successful backup recorded yet"; bad=1; fi
exit "$bad"
