#!/usr/bin/env bash
# Validate the host and the environment without changing anything.
set -Eeuo pipefail
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=lib/common.sh
source "$SCRIPT_DIR/lib/common.sh"
usage() { cat <<U
Usage: bash deploy/linux/validate.sh [options]   (read-only; root not required)
Checks OS, architecture, resources, Docker, environment files and the Nginx configuration.
$(usage_common)
U
}
srs_init "$@"; srs_load os-detection architecture dependency-check docker-install storage networking environment localdb deployment health backup
# shellcheck disable=SC2034  # read by preflight() in lib/dependency-check.sh
CHECK_ONLY=1
detect_os; explain_support; detect_arch
rc=0; preflight || rc=1
validate_env || rc=1
have nginx && { nginx -t >/dev/null 2>&1 && ok "nginx -t passes" || { warn "nginx -t fails (expected before first deploy)"; }; }
[[ $rc -eq 0 ]] && ok "Validation passed" || fail "Validation found problems (see above)"
exit $rc
