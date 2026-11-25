#!/usr/bin/env bash
# Health report (exit 0 when healthy).
set -Eeuo pipefail
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=lib/common.sh
source "$SCRIPT_DIR/lib/common.sh"
usage() { cat <<U
Usage: bash deploy/linux/healthcheck.sh [--quiet] [options]     (exit 0 = healthy, 1 = problem)
Containers, API/database, Nginx, disk, memory, backup freshness. Suitable for cron or an external uptime monitor.
$(usage_common)
U
}
srs_init "$@"; srs_load os-detection architecture dependency-check docker-install storage networking environment localdb deployment health backup
host_resources; health_report
