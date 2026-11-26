#!/usr/bin/env bash
# shellcheck disable=SC2034  # variables here are read by the scripts that source this file
# Optional PostgreSQL on this server (DB_MODE=local). Same least-privilege model as the Neon setup:
#   emarket_owner  - owns the database, runs migrations, NOT a superuser   (credential in .env.migrate)
#   srs_emarket_app - what the running app uses, no schema changes         (credential in .env.production)
# Passwords are generated here with openssl on first setup, written only to mode-600 files, and never printed.
localdb_enabled() { [[ "$DB_MODE" == local ]]; }

localdb_prepare() {
  localdb_enabled || return 0
  have openssl || die "openssl is required to generate the database passwords"
  if [[ -f "$DB_ENV_FILE" ]]; then ok "$DB_ENV_FILE exists (left untouched)"; else
    log "Generating database passwords into $DB_ENV_FILE (mode 600; values are never shown)"
    if [[ "$DRY_RUN" == 1 ]]; then log "[dry-run] would create $DB_ENV_FILE"; else
      install -d -m 0750 "$(dirname "$DB_ENV_FILE")"
      ( umask 077; printf 'POSTGRES_PASSWORD=%s\nOWNER_PASSWORD=%s\nAPP_PASSWORD=%s\n' "$(openssl rand -hex 24)" "$(openssl rand -hex 24)" "$(openssl rand -hex 24)" >"$DB_ENV_FILE" )
      chmod 600 "$DB_ENV_FILE"
    fi
  fi
  [[ "$DRY_RUN" == 1 ]] && return 0
  local ap op; ap="$(env_get "$DB_ENV_FILE" APP_PASSWORD)"; op="$(env_get "$DB_ENV_FILE" OWNER_PASSWORD)"
  if [[ ! -f "$ENV_FILE" ]]; then
    ( umask 077; sed "s#^DATABASE_URL=.*#DATABASE_URL=postgresql://srs_emarket_app:${ap}@db:5432/emarket#" "$SRS_LINUX_DIR/config/.env.production.example" >"$ENV_FILE" ); chmod 600 "$ENV_FILE"
    ok "created $ENV_FILE with the local database URL (still fill the other CHANGE_ME values)"
  fi
  if [[ ! -f "$MIGRATE_ENV_FILE" ]]; then
    ( umask 077; printf '# Local database owner (migrations and backups). Never given to the api/mail containers.\nDATABASE_URL=postgresql://emarket_owner:%s@db:5432/emarket\n' "$op" >"$MIGRATE_ENV_FILE" ); chmod 600 "$MIGRATE_ENV_FILE"
    ok "created $MIGRATE_ENV_FILE"
  fi
}

localdb_start() {
  run install -d -m 0700 -o 999 -g 999 "$DB_DATA_DIR"
  compose up -d db
  [[ "$DRY_RUN" == 1 ]] && return 0
  local i st
  for i in $(seq 1 45); do
    st="$(docker inspect -f '{{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}}' sri-ranga-emarket-db-1 2>/dev/null || echo missing)"
    [[ "$st" == healthy ]] && { ok "local PostgreSQL is healthy"; return 0; }; sleep 2
  done
  die "PostgreSQL did not become healthy in 90 s. See: docker logs sri-ranga-emarket-db-1"
}

# Idempotent: creates roles and the database only when missing.
localdb_bootstrap() {
  [[ "$DRY_RUN" == 1 ]] && { log "[dry-run] would create roles emarket_owner / srs_emarket_app and database emarket if missing"; return 0; }
  compose exec -T db sh -c 'psql -U postgres -X -q -v ON_ERROR_STOP=1 -v ownerpw="$OWNER_PASSWORD" -v apppw="$APP_PASSWORD" -f -' <"$SRS_LINUX_DIR/sql/localdb-bootstrap.sql" >/dev/null \
    && ok "database roles and database 'emarket' are in place" || die "Could not bootstrap the local database roles."
}

# Re-applied after every migration run, because new tables are created by the owner.
localdb_apply_grants() {
  [[ "$DRY_RUN" == 1 ]] && { log "[dry-run] would (re)apply least-privilege grants for srs_emarket_app"; return 0; }
  compose exec -T db psql -U postgres -d emarket -X -q -v ON_ERROR_STOP=1 -f - <"$SRS_LINUX_DIR/sql/app-role-grants.sql" >/dev/null \
    && ok "least-privilege grants applied for srs_emarket_app" || die "Could not apply the app role grants."
}

localdb_dump() { compose exec -T db pg_dump -U postgres --no-owner --no-privileges --format=plain emarket; }
