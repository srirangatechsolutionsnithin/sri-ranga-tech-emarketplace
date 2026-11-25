#!/usr/bin/env bash
# Return to the previous application image.
set -Eeuo pipefail
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=lib/common.sh
source "$SCRIPT_DIR/lib/common.sh"
usage() { cat <<U
Usage: sudo bash deploy/linux/rollback.sh [options]
Retags :previous as :current and recreates the containers. Database migrations are forward-only and are NOT undone
(migrations/down/*.sql exist for manual, reviewed use).
$(usage_common)
U
}
srs_init "$@"; srs_load os-detection architecture dependency-check docker-install storage networking environment localdb deployment health backup
require_root; detect_arch
image_exists "$APP_IMAGE:previous" || die "No $APP_IMAGE:previous image to roll back to."
confirm_yes "Roll back to the previous image?" || die "Cancelled."
run docker tag "$APP_IMAGE:current" "$APP_IMAGE:rolled-back-from"
run docker tag "$APP_IMAGE:previous" "$APP_IMAGE:current"
compose up -d --force-recreate api mail
[[ "$DRY_RUN" == 1 ]] && exit 0
sleep 8; health_report && ok "Rolled back and healthy" || die "Still unhealthy after rollback; see diagnostics.sh"
