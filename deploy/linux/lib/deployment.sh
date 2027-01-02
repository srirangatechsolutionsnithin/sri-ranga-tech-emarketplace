#!/usr/bin/env bash
# shellcheck disable=SC2034  # variables here are read by the scripts that source this file
# Build, tag, migrate (separately, with approval), start, publish storefront and Nginx config.
COMPOSE_FILE_PATH() { echo "$SRS_LINUX_DIR/docker/docker-compose.production.yml"; }

compose() {
  local files=(-f "$(COMPOSE_FILE_PATH)"); [[ "$DB_MODE" == local ]] && files+=(-f "$SRS_LINUX_DIR/docker/docker-compose.localdb.yml")
  # Use the same host directory as the assets-worker Compose overlay, even when ENV_FILE is root-only.
  local asset_host; asset_host="$(env_get "$ENV_FILE" ASSET_HOST_DIR || true)"
  asset_host="${asset_host:-/var/lib/sri-ranga-emarket/assets}"
  [[ "$asset_host" == /* ]] || die "ASSET_HOST_DIR in $ENV_FILE must be an absolute host path"
  ASSET_HOST_DIR="$asset_host" APP_IMAGE="$APP_IMAGE" APP_TAG="${APP_TAG:-current}" DATA_DIR="$DATA_DIR" ENV_FILE="$ENV_FILE" MIGRATE_ENV_FILE="$MIGRATE_ENV_FILE" APP_PORT="$APP_PORT" DB_ENV_FILE="$DB_ENV_FILE" DB_DATA_DIR="$DB_DATA_DIR" \
    docker compose --project-name sri-ranga-emarket "${files[@]}" "$@"
}

image_exists() { docker image inspect "$1" >/dev/null 2>&1; }

# Builds for the TARGET platform. A cross-architecture image is built but never executed here.
build_image() {
  local tag="${1:-$(date +%Y%m%d%H%M%S)}"
  verify_image_platform "$(base_image)" "$TARGET_PLATFORM"
  if image_exists "$APP_IMAGE:current"; then run docker tag "$APP_IMAGE:current" "$APP_IMAGE:previous"; fi
  log "Building $APP_IMAGE:$tag for $TARGET_PLATFORM (Dockerfile unchanged: non-root user, health check included)"
  if [[ "${CROSS:-0}" == 1 ]]; then
    docker buildx version >/dev/null 2>&1 || die "Cross-architecture build needs Docker Buildx."
    run docker buildx build --platform "$TARGET_PLATFORM" --load -t "$APP_IMAGE:$tag" -t "$APP_IMAGE:current" "$SRS_APP_DIR"
  else
    run docker build --platform "$TARGET_PLATFORM" -t "$APP_IMAGE:$tag" -t "$APP_IMAGE:current" "$SRS_APP_DIR"
  fi
  BUILT_TAG="$tag"
}

# Multi-platform image for a registry (this cannot be loaded into the local daemon).
build_multiplatform_push() {
  local ref="$1"; docker buildx version >/dev/null 2>&1 || die "Docker Buildx is required."
  confirm_yes "Push multi-platform image to $ref?" || die "Cancelled."
  run docker buildx build --platform linux/amd64,linux/arm64 -t "$ref" --push "$SRS_APP_DIR"
}

# Migrations are never run by the app container (it holds the restricted role). They need explicit approval.
run_migrations() {
  [[ -f "$MIGRATE_ENV_FILE" ]] || die "$MIGRATE_ENV_FILE is missing; migrations need the owner (direct) connection string."
  local p; p="$(pending_migrations "$APP_IMAGE:current")" || die "Could not read migration status."
  if [[ "$p" == none ]]; then ok "No pending migrations"; return 0; fi
  warn "Pending migrations:"; sed 's/^/      /' <<<"$p" >&2
  confirm_typed "MIGRATE" "These change the production database schema."
  # The image sets NODE_ENV=production and the app config refuses to load without a public https URL and a 24+ character webhook secret,
  # even though migrate.js uses neither. Pass the (non-secret) public URL and a fixed placeholder so the owner container still receives
  # only the owner database credential: no app secret, SMTP or payment key is ever given to it.
  local pub; pub="$(env_get "$ENV_FILE" PUBLIC_URL)"; [[ -n "$pub" ]] || pub="https://$DOMAIN"
  run docker run --rm "${DB_NET[@]}" --env-file "$MIGRATE_ENV_FILE" -e "PUBLIC_URL=$pub" -e "PAYMENT_WEBHOOK_SECRET=migrate-only-placeholder-not-used" \
    --entrypoint node "$APP_IMAGE:current" scripts/migrate.js
}

# First 10 hex chars of the sha256 over the page and the storefront script/style files (same inputs as src/storefront.js buildId).
storefront_build_id() {
  local d="$SRS_APP_DIR/assets/store" f; { cat "$SRS_APP_DIR/sri-ranga-emarket.html"; for f in store.css boot-loader.css shortlist.css shortlist.js product-details.css store-theme.js page-routes.js product-details.js store.js store-nav.js store-live.js logo.png sri-ranga-favicon-48-v1.png solution-workspace.css solution-engine.js solution-network.js solution-advanced-network.js solution-advanced-network-ui.js solution-export.js solution-systems-ui.js solution-selection.js solution-ux.js solution-render.js solution-workspace.js scroll-rails.css scroll-rails.js table-pages.js record-ui.css google-sans.css product-specifications-0.json product-specifications-1.json product-specifications-2.json product-specifications-3.json; do cat "$d/$f" 2>/dev/null || printf 'missing:%s' "$f"; done; for f in Carlito-Regular.ttf Carlito-Bold.ttf Caladea-Bold.ttf; do cat "$SRS_APP_DIR/assets/fonts/$f" 2>/dev/null || printf 'missing:%s' "$f"; done; cat "$d/report-logo.png" 2>/dev/null || printf 'missing:report-logo.png'; } | sha256sum | cut -c1-10
}

publish_storefront() {
  local src="$SRS_APP_DIR/sri-ranga-emarket.html"; [[ -f "$src" ]] || die "$src not found"
  run install -d -m 0755 "$STOREFRONT_DIR"
  local tmp bid; tmp="$(mktemp)"; bid="$(storefront_build_id)"
  # Stamp a build id (hash of page + script/style) into the page and onto the asset links: stale browser caches cannot keep an old stylesheet, and the live build is visible in the page source.
  local font_head='<link rel="preload" as="font" type="font/woff2" href="/assets/store/fonts/google-sans/v77/normal-latin.woff2" crossorigin><link rel="stylesheet" href="/assets/store/google-sans.css">'
  local record_head=""
  if ! grep -Fq '/assets/store/record-ui.css' "$src"; then record_head+='<link rel="stylesheet" href="/assets/store/record-ui.css">'; fi
  if ! grep -Fq '/assets/store/table-pages.js' "$src"; then record_head+='<script src="/assets/store/table-pages.js"></script>'; fi
  # Search and sharing tags, mirroring src/seo.js, with the host taken from PUBLIC_URL. No '#' or '&' here: this text goes through sed with '#' as its delimiter.
  local pub; pub="$(env_get "$ENV_FILE" PUBLIC_URL)"; [[ -n "$pub" ]] || pub="https://$DOMAIN"; pub="${pub%/}"
  if ! grep -Fq 'rel="canonical"' "$src"; then
    record_head+="<link rel=\"canonical\" href=\"$pub/\"><meta property=\"og:type\" content=\"website\"><meta property=\"og:site_name\" content=\"Sri Ranga Tech Emarket\"><meta property=\"og:url\" content=\"$pub/\"><meta property=\"og:image\" content=\"$pub/assets/logo.png\"><meta name=\"twitter:card\" content=\"summary\">"
    record_head+="<script type=\"application/ld+json\">{\"@context\":\"https://schema.org\",\"@graph\":[{\"@type\":\"Organization\",\"name\":\"Sri Ranga Tech Solutions\",\"url\":\"$pub/\",\"logo\":\"$pub/assets/logo.png\",\"telephone\":\"+91 81477 19129\"},{\"@type\":\"WebSite\",\"url\":\"$pub/\",\"name\":\"Sri Ranga Tech Emarket\",\"alternateName\":\"Sri Ranga Tech Emarket\",\"inLanguage\":\"en-IN\"}]}</script>"
  fi
  # Static deployment mirrors withPageRoutes() in src/storefront.js.
  local route_head=''
  if ! grep -Fq '/assets/store/page-routes.js' "$src"; then route_head='<script src="/assets/store/page-routes.js"></script>'; fi
  local route_sed=(
    -e "s|<script src=\"/assets/store/store-theme.js\"></script>|&$route_head|"
    -e 's|href="#home"|href="/"|g'
    -e 's|href="#products"|href="/catalogue"|g'
    -e 's|href="#services"|href="/services"|g'
    -e 's|href="#saved"|href="/saved-items"|g'
    -e 's|href="#tools"|href="/planning-tools"|g'
    -e 's|href="#solutions"|href="/planning-tools"|g'
    -e 's|href="#audit"|href="/network-audit"|g'
    -e 's|href="#quote"|href="/quote"|g'
    -e 's|href="#solution-network"|href="/solutions/network"|g'
    -e 's|href="#solution-wireless"|href="/solutions/wireless"|g'
    -e 's|href="#solution-server"|href="/solutions/server"|g'
    -e 's|href="#solution-cctv"|href="/solutions/cctv"|g'
    -e 's|href="#solution-firewall"|href="/solutions/firewall"|g'
    -e 's|href="#solution-small"|href="/solutions/small"|g'
    -e 's|href="#solution-growing"|href="/solutions/growing"|g'
    -e 's|href="#solution-enterprise"|href="/solutions/enterprise"|g'
  )
  sed "${route_sed[@]}" -e "s#</head>#$record_head</head>#" -e '/<link rel="preconnect" href="https:\/\/fonts\.googleapis\.com"><link rel="preconnect" href="https:\/\/fonts\.gstatic\.com" crossorigin>/d' -e "s#<link href=\"https://fonts\\.googleapis\\.com/css2?[^\"]*\" rel=\"stylesheet\">#$font_head#" -e 's#name="emarket-account" content=""#name="emarket-account" content="/account/"#' -e "s#name=\"emarket-build\" content=\"\"#name=\"emarket-build\" content=\"$bid\"#" -e "s#\(/assets/store/[A-Za-z0-9._-]*\)\"#\1?v=$bid\"#g" "$src" >"$tmp"
  [[ "$DRY_RUN" == 1 ]] && { log "[dry-run] would publish storefront to $STOREFRONT_DIR/index.html"; rm -f "$tmp"; return 0; }
  if [[ -f "$STOREFRONT_DIR/index.html" ]] && cmp -s "$tmp" "$STOREFRONT_DIR/index.html"; then ok "storefront unchanged"; else install -m 0644 "$tmp" "$STOREFRONT_DIR/index.html"; ok "storefront published to $STOREFRONT_DIR"; fi
  rm -f "$tmp"
  publish_storefront_assets
  publish_legal_pages
}

# Publishes the storefront's own script and stylesheet (assets/store/*) next to index.html; the page and its CSP depend on them.
publish_storefront_assets() {
  local src="$SRS_APP_DIR/assets/store"; [[ -d "$src" ]] || die "$src not found (the storefront needs its script and stylesheet)"
  [[ "$DRY_RUN" == 1 ]] && { log "[dry-run] would publish storefront assets to $STOREFRONT_DIR/assets/store"; return 0; }
  run install -d -m 0755 "$STOREFRONT_DIR/assets/store"
  local f; for f in "$src"/*; do [[ -f "$f" ]] && install -m 0644 "$f" "$STOREFRONT_DIR/assets/store/$(basename "$f")"; done
  # Versioned, local catalogue brand marks; separate from product photos.
  run install -d -m 0755 "$STOREFRONT_DIR/assets/store/brand-logos/v1"
  for f in "$src"/brand-logos/v1/*.png; do install -m 0644 "$f" "$STOREFRONT_DIR/assets/store/brand-logos/v1/$(basename "$f")"; done
  # Versioned local UI webfonts and their licenses; no external font request.
  run install -d -m 0755 "$STOREFRONT_DIR/assets/store/fonts/google-sans/v77"
  for f in "$src"/fonts/google-sans/v77/*.woff2; do install -m 0644 "$f" "$STOREFRONT_DIR/assets/store/fonts/google-sans/v77/$(basename "$f")"; done
  for f in OFL.txt TRADEMARKS.md; do install -m 0644 "$src/fonts/google-sans/$f" "$STOREFRONT_DIR/assets/store/fonts/google-sans/$f"; done
  # Use the exact checked-in quotation/invoice fonts without duplicating repository assets.
  for f in Carlito-Regular.ttf Carlito-Bold.ttf Caladea-Bold.ttf; do install -m 0644 "$SRS_APP_DIR/assets/fonts/$f" "$STOREFRONT_DIR/assets/store/$f"; done
  if [[ -d "$src/product-images" ]]; then   # product photos + manifest.json (flat folder, fixed file names)
    run install -d -m 0755 "$STOREFRONT_DIR/assets/store/product-images"
    for f in "$src"/product-images/*; do [[ -f "$f" ]] && install -m 0644 "$f" "$STOREFRONT_DIR/assets/store/product-images/$(basename "$f")"; done
  fi
  ok "storefront assets published to $STOREFRONT_DIR/assets/store"
}

# Publishes the static policy pages (legal/*.html) next to the storefront. Skipped quietly if the folder is absent.
publish_legal_pages() {
  local src="$SRS_APP_DIR/legal"; [[ -d "$src" ]] || { warn "no legal/ folder in $SRS_APP_DIR; policy pages not published"; return 0; }
  [[ "$DRY_RUN" == 1 ]] && { log "[dry-run] would publish policy pages to $STOREFRONT_DIR/legal"; return 0; }
  run install -d -m 0755 "$STOREFRONT_DIR/legal"
  local f tmp font_head='<link rel="preload" as="font" type="font/woff2" href="/assets/store/fonts/google-sans/v77/normal-latin.woff2" crossorigin><link rel="stylesheet" href="/assets/store/google-sans.css">'
  for f in "$src"/*.html; do
    [[ -f "$f" ]] || continue
    tmp="$(mktemp)"
    if grep -q '/assets/store/google-sans.css' "$f"; then cat "$f" >"$tmp"; else sed "s#</head>#$font_head</head>#" "$f" >"$tmp"; fi
    install -m 0644 "$tmp" "$STOREFRONT_DIR/legal/$(basename "$f")"
    rm -f "$tmp"
  done
  ok "policy pages published to $STOREFRONT_DIR/legal"
}

# Installs a SEPARATE Nginx server block for the eMarketplace host only. Other virtual hosts are never read or edited.
install_nginx_conf() {
  have nginx || { warn "nginx is not installed; skipping. Install it (apt-get install nginx) and re-run."; return 0; }
  local cert="${TLS_CERT:-/etc/ssl/cloudflare/$DOMAIN.pem}" key="${TLS_KEY:-/etc/ssl/cloudflare/$DOMAIN.key}"
  [[ -f "$cert" && -f "$key" ]] || warn "TLS files not found ($cert / $key). Create a Cloudflare Origin Certificate for $DOMAIN, save them there (key mode 600), then re-run."
  [[ -f "$CF_SNIPPET" ]] || update_cloudflare_ips
  write_if_changed 644 /etc/nginx/snippets/emarket-proxy.conf <"$SRS_LINUX_DIR/nginx/emarket-proxy.conf"
  local dest=/etc/nginx/conf.d/emarket.conf
  sed -e "s#@DOMAIN@#$DOMAIN#g" -e "s#@APP_PORT@#$APP_PORT#g" -e "s#@STOREFRONT_DIR@#$STOREFRONT_DIR#g" -e "s#@TLS_CERT@#$cert#g" -e "s#@TLS_KEY@#$key#g" -e "s#@CF_SNIPPET@#$CF_SNIPPET#g" \
    "$SRS_LINUX_DIR/nginx/emarket.conf" | write_if_changed 644 "$dest"
  [[ "$DRY_RUN" == 1 ]] && return 0
  if nginx -t 2>/dev/null; then run systemctl reload nginx; ok "nginx configuration valid and reloaded"
  else
    fail "nginx -t failed; restoring the previous file"; local bak; bak="$(ls -t "$dest".bak.* 2>/dev/null | head -1 || true)"
    [[ -n "$bak" ]] && cp -p "$bak" "$dest" || rm -f "$dest"; nginx -t || true; die "Nginx configuration rejected; your previous configuration is back in place."
  fi
}

start_stack() {
  run docker compose version >/dev/null

  # Never start Compose during a dry run.
  if [[ "$DRY_RUN" == 1 ]]; then
    log "[dry-run] would start the local $APP_IMAGE:${APP_TAG:-current} image (api, mail); no pull or containers started"
    return 0
  fi

  # The api bind-mounts <ASSET_HOST_DIR>/published read-only; Docker refuses to start when that folder does not exist yet
  # (fresh server, or the assets worker has never run). Creating the empty folder is harmless: the api then serves the illustrations.
  local ah; ah="$(env_get "$ENV_FILE" ASSET_HOST_DIR || true)"; ah="${ah:-/var/lib/sri-ranga-emarket/assets}"
  local sub; for sub in published state staging requests; do [[ -d "$ah/$sub" ]] || run install -d -m 0750 -o "$APP_UID" -g "$APP_UID" "$ah/$sub"; done
  # Use the locally built image without contacting a registry.
  compose up --pull never -d api mail
}

# The whole deploy/update sequence (shared by deploy.sh and update.sh). Never touches the database schema without --migrate + typed approval.
deploy_flow() {
  local no_build=0 do_migrate=0 verify_only=0 a
  for a in "${EXTRA_ARGS[@]:-}"; do case "$a" in --no-build) no_build=1 ;; --migrate) do_migrate=1 ;; --verify-native) verify_only=1 ;; "") ;; *) die "unknown option $a (see --help)" ;; esac; done
  detect_os; explain_support; detect_arch
  preflight || { [[ "$CHECK_ONLY" == 1 ]] && exit 1; die "Pre-flight checks failed (see above). Nothing was changed."; }
  docker_ok || die "Docker/Compose is not usable. Run install.sh first."
  validate_env || { [[ "$CHECK_ONLY" == 1 ]] && exit 1; die "Environment validation failed. Fix $ENV_FILE (values are never printed). Nothing was changed."; }
  if [[ "$verify_only" == 1 ]]; then image_exists "$APP_IMAGE:current" || die "No image built yet."; verify_native_deps "$APP_IMAGE:current"; return 0; fi
  [[ "$CHECK_ONLY" == 1 ]] && { ok "Checks passed; nothing changed (--check-only)"; return 0; }
  require_root
  if [[ "$no_build" == 0 ]]; then build_image; else image_exists "$APP_IMAGE:current" || die "--no-build but no $APP_IMAGE:current image exists."; fi
  verify_native_deps "$APP_IMAGE:current"
  if localdb_enabled; then localdb_start; localdb_bootstrap; fi   # DB_MODE=local: PostgreSQL container first
  db_connectivity_check "$APP_IMAGE:current"
  if [[ -f "$MIGRATE_ENV_FILE" ]]; then
    local p; p="$(pending_migrations "$APP_IMAGE:current" 2>/dev/null || echo unknown)"
    if [[ "$p" == none ]]; then ok "Database schema is up to date"
    elif [[ "$do_migrate" == 1 ]]; then run_migrations
    else warn "Pending/unknown migration state: $(tr '\n' ' ' <<<"$p"). Not applying. Re-run with --migrate to review and approve."; fi
  else warn "No $MIGRATE_ENV_FILE: migration state not checked."; fi
  if localdb_enabled; then localdb_apply_grants; fi   # re-checks app privileges after any migration (new tables belong to the owner)
  start_stack
  publish_storefront
  install_nginx_conf
  if [[ "$DRY_RUN" == 1 ]]; then ok "Dry run complete; nothing was changed"; return 0; fi
  sleep 8
  if health_report; then
    ok "Deployment healthy"
    # The optional Drive pipeline uses a DIFFERENT image and systemd timers.
    # Do not silently change its configuration or start a second concurrent worker.
    if [[ -f /etc/systemd/system/sri-ranga-assets-sync.service ]]; then
      warn "The assets-worker image is separate from the website. Rebuild it using the installed timer's Compose command and run a full sync after catalogue/worker changes (docs/assets/DRIVE_WORKFLOW.md)."
    fi
  else
    if [[ "${HEALTH_BACKUP_FAILS:-0}" -gt 0 && "$HEALTH_FAILS" -eq "$HEALTH_BACKUP_FAILS" ]]; then
      warn "Application checks passed, but the backup freshness check failed after deployment."
      warn "Do not roll back a healthy application for an overdue backup. Check the backup timer/service logs, run a verified backup, then rerun healthcheck.sh."
      warn "Backup logs: sudo journalctl -u sri-ranga-emarket-backup.service -n 80 --no-pager"
      warn "If the timer is installed: sudo systemctl start sri-ranga-emarket-backup.service"
      warn "Otherwise (no concurrent scheduled backup): sudo bash $SRS_LINUX_DIR/backup.sh --config $CONFIG_FILE"
      warn "Verify: sudo bash $SRS_LINUX_DIR/healthcheck.sh --config $CONFIG_FILE"
    else
      warn "Health check failed after deployment."
      if image_exists "$APP_IMAGE:previous"; then warn "A previous image exists. Roll back with: sudo bash $SRS_LINUX_DIR/rollback.sh"; fi
    fi
    return 1
  fi
}
