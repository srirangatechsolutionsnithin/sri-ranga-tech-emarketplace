#!/usr/bin/env bash
# Redacted diagnostics for troubleshooting.
set -Eeuo pipefail
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=lib/common.sh
source "$SCRIPT_DIR/lib/common.sh"
usage() { cat <<U
Usage: bash deploy/linux/diagnostics.sh [options]   Prints system, Docker, container and log information with secrets redacted.
$(usage_common)
U
}
srs_init "$@"; srs_load os-detection architecture dependency-check docker-install storage networking environment localdb deployment health backup
# shellcheck disable=SC2034  # read by preflight() in lib/dependency-check.sh
CHECK_ONLY=1; detect_os; host_resources; detect_arch
echo "== system =="; echo "$OS_PRETTY | kernel $KERNEL | $HOST_MACHINE | cores $CORES | mem ${MEM_MB}MB | disk free ${DISK_FREE_MB}MB | support: $SUPPORT"
echo "== docker =="; { docker --version; docker compose version; docker info --format 'arch={{.Architecture}} cgroup={{.CgroupVersion}} root={{.DockerRootDir}}'; } 2>&1 || true
echo "== containers =="; docker ps -a --filter name=sri-ranga-emarket --format 'table {{.Names}}\t{{.Status}}\t{{.Image}}' 2>&1 || true
echo "== env keys (names only) =="; [[ -f "$ENV_FILE" ]] && grep -Eo '^[[:space:]]*[A-Z0-9_]+=' "$ENV_FILE" | tr -d ' =' | sort | tr '\n' ' ' && echo
echo "== recent api logs (redacted) =="; docker logs --tail 40 sri-ranga-emarket-api-1 2>&1 | redact || true
echo "== recent mail logs (redacted) =="; docker logs --tail 15 sri-ranga-emarket-mail-1 2>&1 | redact || true
echo "== nginx =="; have nginx && nginx -t 2>&1 || echo "nginx not installed"
echo "== health =="; health_report 2>&1 || true
