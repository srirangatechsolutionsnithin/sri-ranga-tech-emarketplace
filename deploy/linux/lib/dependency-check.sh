#!/usr/bin/env bash
# Pre-flight checks. Read-only: never installs or changes anything.
CHECK_FAILS=0
chk() { # chk "description" status(0/1) "hint" [warn-only]
  if [[ "$2" == 0 ]]; then ok "$1"; elif [[ "${4:-}" == warn ]]; then warn "$1 -- $3"; else fail "$1 -- $3"; CHECK_FAILS=$((CHECK_FAILS+1)); fi
}

check_internet() { local ok=1; for h in https://download.docker.com https://registry-1.docker.io/v2/; do curl -fsS -m 8 -o /dev/null -I "$h" 2>/dev/null && ok=0 && break; done; return $ok; }

preflight() {
  CHECK_FAILS=0
  host_resources
  chk "Root privileges" "$([[ $EUID -eq 0 ]] && echo 0 || echo 1)" "re-run with sudo to make changes" warn
  chk "Kernel $KERNEL" 0 ""
  chk "CPU cores: $CORES" "$([[ $CORES -ge 1 ]] && echo 0 || echo 1)" "no CPU detected"
  # Small VMs (for example 1 GB cloud instances) can build and run this app only with swap: RAM + swap must reach the minimum.
  chk "Memory: ${MEM_MB} MB RAM + ${SWAP_MB} MB swap (minimum ${MIN_RAM_MB} MB combined, at least ${MIN_PHYS_RAM_MB} MB RAM)" \
    "$([[ $((MEM_MB + SWAP_MB)) -ge $MIN_RAM_MB && $MEM_MB -ge $MIN_PHYS_RAM_MB ]] && echo 0 || echo 1)" "use a larger machine, or add swap (see deploy/linux/GCP.md)"
  [[ $MEM_MB -lt $MIN_RAM_MB && $((MEM_MB + SWAP_MB)) -ge $MIN_RAM_MB ]] && warn "Running on swap-backed memory: builds and peaks will be slow. Build the image elsewhere (deploy.sh --multiplatform-push) if this is too slow." || true
  chk "Free disk at ${DATA_DIR}: ${DISK_FREE_MB} MB (minimum ${MIN_DISK_MB})" "$([[ $DISK_FREE_MB -ge $MIN_DISK_MB ]] && echo 0 || echo 1)" "free space or attach a data volume (see storage.sh)"
  for c in curl openssl tar gzip sha256sum; do chk "command: $c" "$(have $c && echo 0 || echo 1)" "install $c"; done
  chk "Internet (docker hub / download.docker.com)" "$(have curl && check_internet && echo 0 || echo 1)" "outbound HTTPS is blocked; image pulls and package installs will fail" warn
  if have docker; then
    chk "Docker client $(docker --version 2>/dev/null | cut -d, -f1)" 0 ""
    chk "Docker daemon reachable" "$(docker info >/dev/null 2>&1 && echo 0 || echo 1)" "start it: systemctl start docker (or run as root)" warn
    chk "Docker Compose v2 plugin" "$(docker compose version >/dev/null 2>&1 && echo 0 || echo 1)" "install docker-compose-plugin / docker-compose-v2" warn
    chk "Docker Buildx" "$(docker buildx version >/dev/null 2>&1 && echo 0 || echo 1)" "needed only for multi-platform builds" warn
    if docker info >/dev/null 2>&1; then
      local da; da="$(docker info --format '{{.Architecture}}' 2>/dev/null || true)"
      case "$da" in x86_64) da=amd64 ;; aarch64) da=arm64 ;; esac
      chk "Docker daemon architecture matches host ($da)" "$([[ -z "$da" || "$da" == "$HOST_ARCH" ]] && echo 0 || echo 1)" "daemon is $da but host is $HOST_ARCH"
    fi
  else
    warn "Docker is not installed (install.sh can install it)"
  fi
  chk "Application files present ($SRS_APP_DIR/Dockerfile)" "$([[ -f $SRS_APP_DIR/Dockerfile ]] && echo 0 || echo 1)" "run from a full checkout of the repository"
  [[ $CHECK_FAILS -eq 0 ]]
}
