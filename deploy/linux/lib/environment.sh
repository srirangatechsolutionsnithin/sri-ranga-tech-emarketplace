#!/usr/bin/env bash
# Production environment files: created once from a template, validated, never overwritten, never printed.
# Two separate files on purpose: the running app gets only the least-privilege database role; the owner (migration)
# credential lives in a different file that the app container never receives.
env_get() { # env_get FILE KEY  -> value (last assignment wins), without sourcing the file
  [[ -f "$1" ]] || return 0; grep -E "^[[:space:]]*$2=" "$1" | tail -1 | sed -E "s/^[[:space:]]*$2=//; s/^[\"']//; s/[\"']$//"
}

ensure_env_files() {
  if [[ -f "$ENV_FILE" ]]; then ok "$ENV_FILE exists (left untouched)"; else
    log "Creating $ENV_FILE from the template (mode 600). Fill in every CHANGE_ME value; no secret is generated or committed."
    run install -D -m 0600 "$SRS_LINUX_DIR/config/.env.production.example" "$ENV_FILE"
  fi
  if [[ -f "$MIGRATE_ENV_FILE" ]]; then ok "$MIGRATE_ENV_FILE exists (left untouched)"; else
    run install -D -m 0600 "$SRS_LINUX_DIR/config/.env.migrate.example" "$MIGRATE_ENV_FILE"
  fi
}

validate_env() {
  local fails=0 f="$ENV_FILE" v
  [[ -f "$f" ]] || { fail "$f is missing (run install.sh or configure.sh)"; return 1; }
  local mode owner; mode="$(stat -c '%a' "$f")"; owner="$(stat -c '%U' "$f")"
  [[ "$mode" == 600 || "$mode" == 400 ]] && ok "env file permissions $mode" || { fail "env file mode is $mode; run: chmod 600 $f"; fails=$((fails+1)); }
  [[ "$owner" == root ]] && ok "env file owner root" || warn "env file owner is $owner (root recommended)"
  if grep -q 'CHANGE_ME' "$f"; then fail "placeholders (CHANGE_ME) remain in $f: $(grep -c CHANGE_ME "$f") line(s)"; fails=$((fails+1)); else ok "no placeholders left"; fi
  [[ "$(env_get "$f" NODE_ENV)" == production ]] && ok "NODE_ENV=production" || { fail "NODE_ENV must be production"; fails=$((fails+1)); }
  v="$(env_get "$f" DATABASE_URL)"
  if [[ "$DB_MODE" == local ]]; then
    if [[ "$v" =~ ^postgres(ql)?://srs_emarket_app:[^@/]+@db:5432/emarket$ ]]; then ok "DATABASE_URL targets the local database as the least-privilege app role (value not shown)"
    else fail "DATABASE_URL must be postgresql://srs_emarket_app:<password>@db:5432/emarket for DB_MODE=local"; fails=$((fails+1)); fi
    warn "Local database: no TLS (traffic stays on the private Docker network; the database publishes no port)"
    if [[ -f "$DB_ENV_FILE" ]]; then local dm; dm="$(stat -c '%a' "$DB_ENV_FILE")"; [[ "$dm" == 600 || "$dm" == 400 ]] && ok "database password file permissions $dm" || { fail "chmod 600 $DB_ENV_FILE"; fails=$((fails+1)); }
      grep -q 'CHANGE_ME' "$DB_ENV_FILE" && { fail "placeholders in $DB_ENV_FILE"; fails=$((fails+1)); }
    else fail "$DB_ENV_FILE is missing (install.sh --db-mode local creates it)"; fails=$((fails+1)); fi
  elif [[ "$v" =~ ^postgres(ql)?:// ]]; then
    ok "DATABASE_URL present (value not shown)"
    [[ "$v" == *"sslmode=verify-full"* ]] && ok "database TLS: sslmode=verify-full" || { fail "DATABASE_URL must contain sslmode=verify-full (sslmode=require is aliased and prints a warning in node-postgres)"; fails=$((fails+1)); }
    [[ "$v" == *"-pooler"* ]] && ok "uses the Neon pooled endpoint" || warn "DATABASE_URL is not a '-pooler' host; the app should use the pooled string, migrations the direct one"
    [[ "$v" == *"@"*"srs_emarket_app"* || "$v" == *"//srs_emarket_app"* ]] && ok "connects as the least-privilege app role" || warn "DATABASE_URL does not appear to use role srs_emarket_app (see docs/deployment/NEON_APP_ROLE.md)"
  else fail "DATABASE_URL missing or not a postgres:// URL"; fails=$((fails+1)); fi
  [[ "$(env_get "$f" PUBLIC_URL)" == "https://$DOMAIN" ]] && ok "PUBLIC_URL=https://$DOMAIN" || { fail "PUBLIC_URL must be exactly https://$DOMAIN (same origin for /account /admin /api)"; fails=$((fails+1)); }
  v="$(env_get "$f" PAYMENT_WEBHOOK_SECRET)"; [[ ${#v} -ge 24 ]] && ok "PAYMENT_WEBHOOK_SECRET length ok" || { fail "PAYMENT_WEBHOOK_SECRET must be 24+ characters"; fails=$((fails+1)); }
  [[ -z "$(env_get "$f" CORS_ORIGINS)" ]] && ok "no CORS origins (same-origin deployment)" || warn "CORS_ORIGINS is set; this deployment is same-origin and does not need it"
  grep -Eq '^[[:space:]]*(DATABASE_URL_OWNER|MIGRATE_DATABASE_URL)=' "$f" && { fail "owner/migration credentials must NOT be in $f (the app container would receive them)"; fails=$((fails+1)); }
  v="$(env_get "$f" RAZORPAY_KEY_ID)"
  case "$v" in rzp_test_*) ok "Razorpay: test mode keys" ;; rzp_live_*) warn "Razorpay LIVE key configured. Live activation needs your explicit approval and the merchant-account split." ;; "") warn "Razorpay not configured (payments disabled)" ;; *) warn "Unrecognised RAZORPAY_KEY_ID format" ;; esac
  v="$(env_get "$f" SMTP_URL)"
  if [[ -z "$v" ]]; then warn "SMTP_URL not set: emails stay queued in the outbox table"
  elif [[ "$v" == smtp://*:587* || "$v" == smtp://*:587 ]]; then ok "SMTP on port 587 (STARTTLS)"; [[ "$v" == *requireTLS=true* ]] || warn "add ?requireTLS=true to SMTP_URL so a downgrade to plaintext is refused"
  else warn "SMTP_URL is not smtp://...:587 (STARTTLS); verify provider settings"; fi
  # migration credential file
  if [[ -f "$MIGRATE_ENV_FILE" ]]; then
    local mm; mm="$(stat -c '%a' "$MIGRATE_ENV_FILE")"; [[ "$mm" == 600 || "$mm" == 400 ]] && ok "migrate env file permissions $mm" || { fail "chmod 600 $MIGRATE_ENV_FILE"; fails=$((fails+1)); }
    [[ "$(env_get "$MIGRATE_ENV_FILE" DATABASE_URL)" != "$(env_get "$f" DATABASE_URL)" ]] && ok "migration and app database users differ" || { fail "migration and app DATABASE_URL are identical; the app must use the restricted role"; fails=$((fails+1)); }
    [[ "$DB_MODE" != local ]] || { [[ "$(env_get "$MIGRATE_ENV_FILE" DATABASE_URL)" =~ ^postgres(ql)?://emarket_owner:[^@/]+@db:5432/emarket$ ]] && ok "migration credential is the local owner role" || { fail "$MIGRATE_ENV_FILE must use emarket_owner@db:5432/emarket in local mode"; fails=$((fails+1)); }; }
  else warn "$MIGRATE_ENV_FILE missing (needed only to run migrations and backups)"; fi
  [[ $fails -eq 0 ]]
}

# Real database connection test from inside the image (Neon: TLS must be in use). Prints no credentials.
db_connectivity_check() {
  local image="$1"
  [[ "$DRY_RUN" == 1 ]] && { log "[dry-run] would test Neon connectivity from $image"; return 0; }
  docker run --rm "${DB_NET[@]}" --env-file "$ENV_FILE" -e NODE_ENV=production -e "REQUIRE_TLS=$([[ "$DB_MODE" == local ]] && echo 0 || echo 1)" --entrypoint node "$image" -e '
    const pg=require("pg");const p=new pg.Pool({connectionString:process.env.DATABASE_URL,max:1,connectionTimeoutMillis:15000});
    p.query("select current_user u, version() v, (select ssl from pg_stat_ssl where pid=pg_backend_pid()) tls, (select count(*)::int from information_schema.tables where table_schema=$1) t",["public"])
      .then(r=>{const x=r.rows[0];console.log("connected as "+x.u+", tls="+x.tls+", tables="+x.t+", "+x.v.split(",")[0]);process.exit((process.env.REQUIRE_TLS!=="1"||x.tls)?0:2)})
      .catch(e=>{console.error("connect failed: "+(e.code||e.message));process.exit(1)})' \
    && ok "database connection works ($DB_MODE)" || die "Cannot connect to the database with DATABASE_URL$([[ "$DB_MODE" == neon ]] && echo " over TLS") (see message above)."
}

# Lists migrations present in the image but not yet applied (uses the owner/migration credential, read-only).
pending_migrations() {
  local image="$1"
  docker run --rm "${DB_NET[@]}" --env-file "$MIGRATE_ENV_FILE" --entrypoint node "$image" -e '
    const pg=require("pg"),fs=require("fs");const p=new pg.Pool({connectionString:process.env.DATABASE_URL,max:1,connectionTimeoutMillis:15000});
    (async()=>{const have=new Set((await p.query("select name from schema_migrations").catch(()=>({rows:[]}))).rows.map(r=>r.name));
      const aliases={"015_rfq_status_history.sql":["014_rfq_status_history.sql"],"016_quotation_revision.sql":["015_quotation_revision.sql"],"017_quotation_notes.sql":["016_quotation_notes.sql"]};
      const all=fs.readdirSync("migrations").filter(f=>f.endsWith(".sql")).sort();
      const todo=all.filter(f=>!have.has(f)&&!have.has(f.replace(/\.sql$/,""))&&!(aliases[f]||[]).some(old=>have.has(old)));
      console.log(todo.length?todo.join("\n"):"none");await p.end()})().catch(e=>{console.error("check failed: "+(e.code||e.message));process.exit(1)})'
}
