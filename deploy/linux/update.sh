#!/usr/bin/env bash
# Update to the current checkout; keeps the previous image for rollback.
set -Eeuo pipefail
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=lib/common.sh
source "$SCRIPT_DIR/lib/common.sh"
usage() { cat <<U
Usage: sudo bash deploy/linux/update.sh [options]
Pull the new code yourself first (git pull on your branch). This rebuilds the image, keeps the old one as :previous, applies
migrations only with --migrate and typed approval, recreates containers, and checks health. If it is unhealthy, run rollback.sh.
Options: same as deploy.sh
$(usage_common)
U
}
srs_init "$@"; srs_load os-detection architecture dependency-check docker-install storage networking environment localdb deployment health backup
deploy_flow
