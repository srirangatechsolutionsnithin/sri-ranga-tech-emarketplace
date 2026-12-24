#!/usr/bin/env bash
# Optional: run the assets worker's Drive sync on a schedule (systemd timer). Idempotent.
#   sudo bash deploy/assets-schedule.sh install [--repo DIR] [--env-file FILE] [--every 15min] [--drive]
#   --drive adds deploy/docker-compose.assets-drive.yml (writable originals + Drive key file) for the automatic Drive pipeline
#   sudo bash deploy/assets-schedule.sh remove | status
# The timer ONLY runs `run`: sync (skips the Drive listing when nothing changed), process, report. It never approves and never publishes:
# a person still reviews review.html, runs `approve`, then `publish`. Needs ASSET_SYNC_ENABLED=true and the ASSET_DRIVE_* settings.
set -euo pipefail
UNIT=sri-ranga-assets-sync; DIR=/etc/systemd/system
cmd="${1:-status}"; shift || true
repo="$(cd "$(dirname "$0")/.." && pwd)"; envf=/etc/sri-ranga-emarket/.env.production; every=15min; drive=0
while [[ $# -gt 0 ]]; do case "$1" in --repo) repo="$2"; shift ;; --env-file) envf="$2"; shift ;; --every) every="$2"; shift ;; --drive) drive=1 ;; *) echo "unknown option $1" >&2; exit 2 ;; esac; shift; done
[[ "$every" =~ ^[0-9]+(min|h)$ ]] || { echo "--every must look like 15min or 1h" >&2; exit 2; }
case "$cmd" in
  install)
    [[ $EUID -eq 0 ]] || { echo "run with sudo" >&2; exit 1; }
    [[ -f "$repo/deploy/docker-compose.assets.yml" && -f "$envf" ]] || { echo "need $repo/deploy/docker-compose.assets.yml and $envf" >&2; exit 1; }
    extra=""; if [[ $drive -eq 1 ]]; then [[ -f "$repo/deploy/docker-compose.assets-drive.yml" ]] || { echo "missing deploy/docker-compose.assets-drive.yml" >&2; exit 1; }; extra="-f $repo/deploy/docker-compose.assets-drive.yml"; fi
    C="/usr/bin/docker compose --env-file $envf -f $repo/deploy/docker-compose.prod.yml -f $repo/deploy/docker-compose.assets.yml $extra --profile assets run --rm assets-worker"
    cat >"$DIR/$UNIT.service" <<U
[Unit]
Description=Sri Ranga eMarketplace: sync product photos from Google Drive and prepare them for review (never approves; publishes only if ASSET_AUTO_PUBLISH=true)
After=docker.service network-online.target
Requires=docker.service
[Service]
Type=oneshot
WorkingDirectory=$repo
ExecStart=$C run
Nice=10
TimeoutStartSec=3600
U
    cat >"$DIR/$UNIT.timer" <<U
[Unit]
Description=Periodic product photo sync
[Timer]
OnBootSec=10min
OnUnitActiveSec=$every
RandomizedDelaySec=120
Persistent=true
[Install]
WantedBy=timers.target
U
    systemctl daemon-reload; systemctl enable --now "$UNIT.timer"; systemctl list-timers "$UNIT.timer" --no-pager ;;
  remove) [[ $EUID -eq 0 ]] || { echo "run with sudo" >&2; exit 1; }; systemctl disable --now "$UNIT.timer" 2>/dev/null || true; rm -f "$DIR/$UNIT.service" "$DIR/$UNIT.timer"; systemctl daemon-reload; echo removed ;;
  status) systemctl list-timers "$UNIT.timer" --no-pager 2>/dev/null || echo "not installed"; journalctl -u "$UNIT.service" -n 20 --no-pager 2>/dev/null || true ;;
  *) echo "usage: assets-schedule.sh install|remove|status" >&2; exit 2 ;;
esac
