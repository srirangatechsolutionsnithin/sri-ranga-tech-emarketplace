#!/usr/bin/env bash
# Health report. Exit status 0 = healthy. Safe to run from cron/systemd timers.
HEALTH_FAILS=0
HEALTH_BACKUP_FAILS=0
hc() { if [[ "$2" == 0 ]]; then ok "$1"; else fail "$1${3:+ -- $3}"; HEALTH_FAILS=$((HEALTH_FAILS+1)); fi; }

health_report() {
  HEALTH_FAILS=0
  HEALTH_BACKUP_FAILS=0
  have docker || { fail "docker missing"; return 1; }
  local c st
  local svcs="api mail"; [[ "$DB_MODE" == local ]] && svcs="db api mail"
  for c in $svcs; do
    st="$(docker inspect -f '{{.State.Status}}/{{if .State.Health}}{{.State.Health.Status}}{{else}}nohealth{{end}}' "sri-ranga-emarket-$c-1" 2>/dev/null || echo missing)"
    case "$st" in running/healthy|running/nohealth) hc "container $c: $st" 0 ;; *) hc "container $c: $st" 1 "docker logs sri-ranga-emarket-$c-1" ;; esac
  done
  local code; code="$(curl -s -o /dev/null -m 8 -w '%{http_code}' "http://127.0.0.1:$APP_PORT/healthz" || true)"
  hc "API /healthz (database reachable): HTTP $code" "$([[ "$code" == 200 ]] && echo 0 || echo 1)" "check Neon connectivity and logs"
  if have nginx; then
    nginx -t >/dev/null 2>&1; hc "nginx configuration valid" "$?" ""
    code="$(curl -sk -o /dev/null -m 8 -w '%{http_code}' --resolve "$DOMAIN:443:127.0.0.1" "https://$DOMAIN/healthz" || true)"
    hc "via nginx https://$DOMAIN/healthz (local): HTTP $code" "$([[ "$code" == 200 ]] && echo 0 || echo 1)" "TLS files or server block"
    # These routes bypass the static storefront and must reach the same Node app.
    # Do not depend on a particular SKU (staff may legitimately withdraw it).
    local route
    for route in /products /products/static/page.css; do
      code="$(curl -sk -o /dev/null -m 8 -w '%{http_code}' --resolve "$DOMAIN:443:127.0.0.1" "https://$DOMAIN$route" || true)"
      hc "via nginx $route (local): HTTP $code" "$([[ "$code" == 200 ]] && echo 0 || echo 1)" "check the /products reverse-proxy routes in the installed eMarketplace server block"
    done
  else warn "nginx not installed"; fi
  host_resources
  hc "disk free at $DATA_DIR: ${DISK_FREE_MB} MB" "$([[ $DISK_FREE_MB -ge 1000 ]] && echo 0 || echo 1)" "less than 1 GB free"
  local avail; avail="$(awk '/MemAvailable/ {printf "%d", $2/1024}' /proc/meminfo)"
  hc "memory available: ${avail} MB" "$([[ $avail -ge 200 ]] && echo 0 || echo 1)" "less than 200 MB available"
  if [[ -f "$BACKUP_DIR/last-success" ]]; then
    local age=$(( ( $(date +%s) - $(stat -c %Y "$BACKUP_DIR/last-success") ) / 3600 ))
    if [[ $age -gt 36 ]]; then HEALTH_BACKUP_FAILS=1; fi
    hc "last successful backup: ${age} h ago" "$HEALTH_BACKUP_FAILS" "older than 36 hours"
  else warn "no backup has completed yet ($BACKUP_DIR/last-success)"; fi
  [[ $HEALTH_FAILS -eq 0 ]]
}
