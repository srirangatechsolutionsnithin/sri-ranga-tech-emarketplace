#!/usr/bin/env bash
# Docker Engine + Compose v2. Reuses an existing working installation; otherwise installs from the official source for the
# distribution. No downloaded-and-piped installer scripts. Does NOT add anyone to the docker group (that is root-equivalent access).
docker_ok() { have docker && docker info >/dev/null 2>&1 && docker compose version >/dev/null 2>&1; }

install_docker() {
  if docker_ok; then ok "Docker $(docker --version | cut -d, -f1) and Compose $(docker compose version --short 2>/dev/null) already work; not reinstalling"; return 0; fi
  require_root
  case "$DOCKER_METHOD" in
    docker-ce-apt)  install_docker_ce_apt ;;
    distro-apt)     install_docker_distro_apt ;;
    docker-ce-dnf)  install_docker_ce_dnf ;;
    *) die "No Docker installation method for $OS_ID. Install Docker Engine and Compose v2 manually, then re-run." ;;
  esac
  run systemctl enable --now docker
  [[ "$DRY_RUN" == 1 ]] || { docker_ok && ok "Docker installed and running" || die "Docker installation finished but 'docker info' / 'docker compose version' still fail."; }
}

# Official method: https://docs.docker.com/engine/install/{ubuntu,debian}/ . The repository is used only if it publishes this exact codename.
install_docker_ce_apt() {
  local base="https://download.docker.com/linux/$OS_ID" cn="$OS_CODENAME"
  [[ -n "$cn" ]] || die "$OS_PRETTY has no VERSION_CODENAME; refusing to guess a Docker repository."
  if [[ "$DRY_RUN" == 1 ]]; then log "[dry-run] would confirm that $base/dists/$cn/Release exists before using the repository"
  else curl -fsS -m 15 -o /dev/null -I "$base/dists/$cn/Release" 2>/dev/null \
    || die "download.docker.com has no repository for $OS_ID '$cn' (or it is unreachable). Not substituting another codename. Use your distribution's docker.io + docker-compose-v2 packages, or install Docker manually."
  fi
  log "Installing Docker CE from the official $OS_ID repository ($cn)"
  run apt-get update -y
  run apt-get install -y ca-certificates curl gnupg
  run install -m 0755 -d /etc/apt/keyrings
  run curl -fsSL "$base/gpg" -o /etc/apt/keyrings/docker.asc
  run chmod a+r /etc/apt/keyrings/docker.asc
  local arch; arch="$(dpkg --print-architecture)"
  write_if_changed 644 /etc/apt/sources.list.d/docker.list <<LIST
deb [arch=$arch signed-by=/etc/apt/keyrings/docker.asc] $base $cn stable
LIST
  run apt-get update -y
  run apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
}

# Kali: Docker's own repository does not publish Kali, and Kali's codename is not a Debian release name.
install_docker_distro_apt() {
  log "Installing Docker from $OS_PRETTY's own packages (docker.io + compose v2). This is not the Docker CE build."
  run apt-get update -y
  local compose=""
  for p in docker-compose-v2 docker-compose-plugin; do apt-cache show "$p" >/dev/null 2>&1 && { compose="$p"; break; }; done
  [[ -n "$compose" ]] || die "Neither docker-compose-v2 nor docker-compose-plugin exists in this distribution's repositories. Install Compose v2 manually (https://docs.docker.com/compose/install/linux/) and re-run."
  run apt-get install -y docker.io "$compose"
  apt-cache show docker-buildx >/dev/null 2>&1 && run apt-get install -y docker-buildx || warn "docker-buildx package not found; single-platform builds still work."
}

install_docker_ce_dnf() {
  local pm="${PKG_MGR:-dnf}"; [[ "$pm" == dnf || "$pm" == yum ]] || die "dnf/yum not found."
  log "Installing Docker CE from Docker's RHEL-family repository (best-effort path, not validated on every release)"
  run "$pm" -y install dnf-plugins-core 2>/dev/null || true
  run "$pm" config-manager --add-repo https://download.docker.com/linux/rhel/docker-ce.repo
  run "$pm" -y install docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
}

docker_group_note() {
  log "Not adding any user to the 'docker' group: membership gives root-equivalent control of this machine. Use sudo for deployment commands."
}
