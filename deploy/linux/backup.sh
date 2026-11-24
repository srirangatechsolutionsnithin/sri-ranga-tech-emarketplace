#!/usr/bin/env bash
# Back up the Neon database, application data and configuration.
set -Eeuo pipefail
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=lib/common.sh
source "$SCRIPT_DIR/lib/common.sh"
usage() { cat <<U
Usage: sudo bash deploy/linux/backup.sh [options]
Neon logical dump (direct connection from $MIGRATE_ENV_FILE), uploads/application data, non-secret configuration; checksums,
integrity checks, retention (BACKUP_KEEP_DAYS, newest 3 always kept) and an off-site copy when BACKUP_REMOTE is set.
$(usage_common)
U
}
srs_init "$@"; srs_load os-detection architecture dependency-check docker-install storage networking environment localdb deployment health backup
require_root; backup_all
