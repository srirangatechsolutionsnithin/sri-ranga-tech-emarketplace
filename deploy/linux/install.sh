#!/usr/bin/env bash
# Install prerequisites (Docker + Compose), data directory, environment templates. Does not deploy or change the firewall unless asked.
set -Eeuo pipefail
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=lib/common.sh
source "$SCRIPT_DIR/lib/common.sh"
usage() { cat <<U
Usage: sudo bash deploy/linux/install.sh [options]
Installs/validates prerequisites for the Sri Ranga eMarketplace. It does NOT deploy the app (use deploy.sh).
Options (in addition to the common ones):
  --skip-docker          Do not install Docker (use the existing one)
  --configure-ufw        Configure UFW (needs SSH_ALLOW_CIDR in the config; typed confirmation)
  --install-service      Install the boot-time systemd unit
  --install-backup-timer Install the daily backup timer
$(usage_common)
U
}
srs_init "$@"; srs_load os-detection architecture dependency-check docker-install storage networking environment deployment health backup
skip_docker=0; ufw=0; svc=0; tmr=0
for a in "${EXTRA_ARGS[@]:-}"; do case "$a" in --skip-docker) skip_docker=1 ;; --configure-ufw) ufw=1 ;; --install-service) svc=1 ;; --install-backup-timer) tmr=1 ;; "") ;; *) die "unknown option $a (see --help)" ;; esac; done

detect_os; explain_support; detect_arch
preflight || warn "Some checks failed; see above."
[[ "$CHECK_ONLY" == 1 ]] && { [[ $CHECK_FAILS -eq 0 ]] && ok "Checks passed" || exit 1; exit 0; }
require_root
[[ "$skip_docker" == 1 ]] || install_docker
docker_group_note
list_candidate_disks
setup_data_dir
ensure_env_files
if [[ ! -f "$CONFIG_FILE" ]]; then run install -D -m 0640 "$SRS_LINUX_DIR/config/install.conf.example" "$CONFIG_FILE"; log "Config file written (or previewed in --dry-run): $CONFIG_FILE (edit it: DOMAIN, DATA_VOLUME_UUID, BACKUP_REMOTE, SSH_ALLOW_CIDR)"; fi
firewall_guidance
[[ "$ufw" == 1 ]] && configure_ufw
if [[ "$svc" == 1 ]]; then
  sed -e "s#@COMPOSE@#$(COMPOSE_FILE_PATH)#g" -e "s#@APP_IMAGE@#$APP_IMAGE#g" -e "s#@DATA_DIR@#$DATA_DIR#g" -e "s#@ENV_FILE@#$ENV_FILE#g" -e "s#@MIGRATE_ENV_FILE@#$MIGRATE_ENV_FILE#g" -e "s#@APP_PORT@#$APP_PORT#g" "$SRS_LINUX_DIR/systemd/sri-ranga-emarket.service" | write_if_changed 644 /etc/systemd/system/sri-ranga-emarket.service
  run systemctl daemon-reload; run systemctl enable sri-ranga-emarket.service
fi
if [[ "$tmr" == 1 ]]; then
  for u in sri-ranga-emarket-backup.service sri-ranga-emarket-backup.timer; do sed "s#@LINUX_DIR@#$SRS_LINUX_DIR#g" "$SRS_LINUX_DIR/systemd/$u" | write_if_changed 644 "/etc/systemd/system/$u"; done
  run systemctl daemon-reload; run systemctl enable --now sri-ranga-emarket-backup.timer
fi
cat >&2 <<N

Next steps
  1. Edit $ENV_FILE and $MIGRATE_ENV_FILE (mode 600), replacing every CHANGE_ME.
  2. sudo bash $SRS_LINUX_DIR/validate.sh
  3. sudo bash $SRS_LINUX_DIR/deploy.sh --dry-run     then without --dry-run
N
