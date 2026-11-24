#!/usr/bin/env bash
# Build and deploy the application (Neon-backed) with health verification.
set -Eeuo pipefail
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=lib/common.sh
source "$SCRIPT_DIR/lib/common.sh"
usage() { cat <<U
Usage: sudo bash deploy/linux/deploy.sh [options]
Builds the image for the target architecture, checks the native argon2 module, tests the Neon connection, starts the stack,
publishes the storefront, installs the Nginx server block for the eMarketplace host, and runs the health check.
Options (in addition to the common ones):
  --no-build              Use the existing :current image
  --migrate               Review and apply pending migrations (typed approval; uses $MIGRATE_ENV_FILE)
  --verify-native         Only run the argon2 smoke test in the current image
  --multiplatform-push R  Build linux/amd64+linux/arm64 and push to registry reference R (does not deploy)
$(usage_common)
U
}
srs_init "$@"; srs_load os-detection architecture dependency-check docker-install storage networking environment localdb deployment health backup
if [[ " ${EXTRA_ARGS[*]:-} " == *" --multiplatform-push "* ]]; then
  ref=""; for i in "${!EXTRA_ARGS[@]}"; do [[ "${EXTRA_ARGS[$i]}" == --multiplatform-push ]] && ref="${EXTRA_ARGS[$((i+1))]:-}"; done
  [[ -n "$ref" ]] || die "--multiplatform-push needs a registry reference"; detect_os; detect_arch; build_multiplatform_push "$ref"; exit 0
fi
deploy_flow
