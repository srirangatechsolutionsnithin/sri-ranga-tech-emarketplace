#!/usr/bin/env bash
# Configure Nginx, storefront and environment files (no deployment).
set -Eeuo pipefail
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=lib/common.sh
source "$SCRIPT_DIR/lib/common.sh"
usage() { cat <<U
Usage: sudo bash deploy/linux/configure.sh [options]
Creates env files if missing, validates them, publishes the storefront, refreshes Cloudflare client-IP ranges, and installs the
Nginx server block for the eMarketplace host only. TLS files: /etc/ssl/cloudflare/<DOMAIN>.pem and .key (Cloudflare Origin Certificate).
$(usage_common)
U
}
srs_init "$@"; srs_load os-detection architecture dependency-check docker-install storage networking environment localdb deployment health backup
require_root; ensure_env_files; validate_env || warn "Environment still needs attention."
publish_storefront; update_cloudflare_ips; install_nginx_conf
