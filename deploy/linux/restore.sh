#!/usr/bin/env bash
# Restore a backup into an EMPTY target (never over production).
set -Eeuo pipefail
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=lib/common.sh
source "$SCRIPT_DIR/lib/common.sh"
usage() { cat <<U
Usage: sudo RESTORE_DATABASE_URL='<empty target db>' bash deploy/linux/restore.sh --from <backup-dir|latest|remote|remote:NAME> [--what db|data|all]
  latest  = newest backup on this VM;  remote = newest on BACKUP_REMOTE (downloaded first);  remote:20270102-023000 = that one.
Verifies checksums, requires typed confirmation, refuses a non-empty or production target, restores in one transaction.
Application data is extracted beside the live directory, not over it.
$(usage_common)
U
}
srs_init "$@"; srs_load os-detection architecture dependency-check docker-install storage networking environment localdb deployment health backup
require_root; restore_all
