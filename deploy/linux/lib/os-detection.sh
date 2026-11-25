#!/usr/bin/env bash
# shellcheck disable=SC2034  # variables here are read by the scripts that source this file
# Operating-system detection. Reads /etc/os-release (override with OS_RELEASE_FILE for tests).
# Support levels:  supported | best-effort (needs --allow-experimental) | unsupported (stops safely)
OS_RELEASE_FILE="${OS_RELEASE_FILE:-/etc/os-release}"

detect_os() {
  [[ -r "$OS_RELEASE_FILE" ]] || die "Cannot read $OS_RELEASE_FILE, so the distribution cannot be identified. Nothing was changed."
  local ID="" VERSION_ID="" VERSION_CODENAME="" ID_LIKE="" PRETTY_NAME=""
  # shellcheck disable=SC1090
  source "$OS_RELEASE_FILE"
  OS_ID="${ID,,}"; OS_VERSION="${VERSION_ID:-unknown}"; OS_CODENAME="${VERSION_CODENAME:-}"; OS_LIKE="${ID_LIKE:-}"; OS_PRETTY="${PRETTY_NAME:-$OS_ID}"
  KERNEL="$(uname -r)"
  PKG_MGR=""
  for m in apt-get dnf yum zypper apk; do have "$m" && { PKG_MGR="$m"; break; }; done
  [[ "${PKG_MGR_OVERRIDE:-}" != "" ]] && PKG_MGR="$PKG_MGR_OVERRIDE"
  case " $OS_ID $OS_LIKE " in
    *" debian "*|*" ubuntu "*) OS_FAMILY="debian" ;;
    *" rhel "*|*" fedora "*|*" centos "*|*" ol "*) OS_FAMILY="rhel" ;;
    *" suse "*|*" opensuse "*) OS_FAMILY="suse" ;;
    *" alpine "*) OS_FAMILY="alpine" ;;
    *) OS_FAMILY="unknown" ;;
  esac
  classify_support
}

# Decides how (and whether) Docker can be installed. Never substitutes a codename blindly.
classify_support() {
  DOCKER_METHOD="none"; SUPPORT="unsupported"; SUPPORT_NOTE=""
  case "$OS_ID" in
    ubuntu)
      DOCKER_METHOD="docker-ce-apt"
      if [[ "${OS_VERSION%%.*}" -ge 22 ]]; then SUPPORT="supported"; else SUPPORT="best-effort"; SUPPORT_NOTE="Ubuntu $OS_VERSION is older than the validated 22.04/24.04."; fi ;;
    debian)
      DOCKER_METHOD="docker-ce-apt"
      if [[ "${OS_VERSION%%.*}" -ge 11 ]] 2>/dev/null; then SUPPORT="supported"; else SUPPORT="best-effort"; SUPPORT_NOTE="Debian $OS_VERSION is not a validated release (11, 12, 13)."; fi ;;
    kali)
      # Kali is Debian-based but rolling; Docker's apt repository publishes no Kali codename, so use Kali's own packages.
      DOCKER_METHOD="distro-apt"; SUPPORT="supported"
      SUPPORT_NOTE="Kali is not a Docker-supported distribution. Docker comes from Kali's own packages (docker.io + compose v2), not from download.docker.com." ;;
    ol|rhel|rocky|almalinux|centos)
      DOCKER_METHOD="docker-ce-dnf"; SUPPORT="best-effort"
      SUPPORT_NOTE="$OS_PRETTY: Docker CE is installed from Docker's RHEL-family repository. This path is not validated here; Oracle Linux also ships Podman." ;;
    *)
      SUPPORT="unsupported"
      SUPPORT_NOTE="'$OS_ID' (family: $OS_FAMILY) has no validated Docker installation path in this installer." ;;
  esac
}

explain_support() {
  case "$SUPPORT" in
    supported) ok "Distribution: $OS_PRETTY ($OS_ID $OS_VERSION, family $OS_FAMILY, package manager ${PKG_MGR:-none})" ;;
    best-effort) warn "Distribution: $OS_PRETTY is best-effort. $SUPPORT_NOTE"
      [[ "$ALLOW_EXPERIMENTAL" == 1 ]] || die "Re-run with --allow-experimental to proceed on a best-effort distribution. Nothing was changed." ;;
    unsupported) fail "Distribution: $OS_PRETTY is not supported. $SUPPORT_NOTE"
      die "Supported: Ubuntu 22.04+, Debian 11+, Kali (distro Docker packages). Best-effort: Oracle Linux / RHEL family with --allow-experimental. Install Docker Engine + Compose v2 yourself, then use deploy.sh. Nothing was changed." ;;
  esac
  [[ "$SUPPORT" == "supported" && -n "$SUPPORT_NOTE" ]] && warn "$SUPPORT_NOTE"
  return 0
}

host_resources() {
  MEM_MB="$(awk '/MemTotal/ {printf "%d", $2/1024}' "${MEMINFO_FILE:-/proc/meminfo}" 2>/dev/null || echo 0)"
  SWAP_MB="$(awk '/SwapTotal/ {printf "%d", $2/1024}' "${MEMINFO_FILE:-/proc/meminfo}" 2>/dev/null || echo 0)"
  CORES="$(nproc 2>/dev/null || echo 1)"
  local path="${DATA_DIR:-/}"; [[ -d "$path" ]] || path="/"
  DISK_FREE_MB="$(df -Pm "$path" 2>/dev/null | awk 'NR==2 {print $4}')"; DISK_FREE_MB="${DISK_FREE_MB:-0}"
}
