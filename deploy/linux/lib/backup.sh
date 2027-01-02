#!/usr/bin/env bash
# Backups: Neon database (logical dump), uploaded files, deployment configuration. Integrity-checked, retained, copied off the VM.
# A backup that stays on this VM does not protect against losing the VM: set BACKUP_REMOTE.
PG_IMAGE="${PG_IMAGE:-postgres:16}"   # matches the Neon major version; official multi-arch image used only as a client

# Direct (non-pooled) owner/backup connection string. Taken from the migration env file; never printed.
backup_db_url() { local u; u="$(env_get "$MIGRATE_ENV_FILE" BACKUP_DATABASE_URL)"; [[ -n "$u" ]] || u="$(env_get "$MIGRATE_ENV_FILE" DATABASE_URL)"; [[ -n "$u" ]] || die "No DATABASE_URL in $MIGRATE_ENV_FILE (use the DIRECT Neon connection string)."; [[ "$u" != *-pooler* ]] || warn "Backup URL is a pooled endpoint; pg_dump needs the direct endpoint and may fail."; printf '%s' "$u"; }

# Optional encryption of the database dump and uploads archive (F-09). Only when BACKUP_GPG_RECIPIENT is set; otherwise backups are exactly as before.
# bk_encrypt_file replaces <file> with <file>.gpg and removes the plaintext only after gpg succeeded and produced output.
bk_encrypt_file() {
  local f="$1"; [[ -f "$f" ]] || return 0
  gpg --batch --yes --trust-model always -e -r "$BACKUP_GPG_RECIPIENT" -o "$f.gpg" "$f" || { rm -f -- "$f.gpg"; return 1; }
  [[ -s "$f.gpg" ]] || { rm -f -- "$f.gpg"; return 1; }
  rm -f -- "$f"
}
# bk_open <base-path>: write the backup file to stdout, decrypting <base>.gpg when that is what the backup holds.
bk_open() {
  local f="$1"
  if [[ -f "$f.gpg" ]]; then have gpg || die "$f.gpg is encrypted and gpg is not installed"; gpg --batch --quiet --decrypt "$f.gpg"
  else cat -- "$f"; fi
}
# The two systemd photo jobs both write under DATA_DIR/assets. Stop scheduling
# new jobs while the current jobs finish; never stop a worker in mid-write.
# Keep the pause scoped to the archive, not the dump or off-site transfer.
backup_systemd_available() { [[ -d /run/systemd/system ]] && have systemctl; }

backup_archive_data() (
  local archive="$1" unit state load deadline rc attempt
  local timers=(sri-ranga-assets-sync.timer sri-ranga-assets-requests.timer)
  local services=(sri-ranga-assets-sync.service sri-ranga-assets-requests.service)
  local paused=()
  resume_timers() {
    local result=$? timer failed=0
    trap - EXIT
    for timer in "${paused[@]}"; do
      if ! systemctl start "$timer"; then
        warn "Could not restart $timer; run systemctl start $timer and check its logs."
        failed=1
      fi
    done
    if (( failed )); then exit 1; fi
    exit "$result"
  }
  trap resume_timers EXIT
  trap 'exit 130' INT
  trap 'exit 143' TERM
  if backup_systemd_available; then
    for unit in "${timers[@]}"; do
      load="$(systemctl show "$unit" -p LoadState --value)" || [[ "$load" == not-found ]] || die "Could not inspect $unit; backup not taken."
      [[ "$load" != not-found ]] || continue
      state="$(systemctl show "$unit" -p ActiveState --value)" || die "Could not inspect $unit; backup not taken."
      case "$state" in
        active|activating|reloading)
          paused+=("$unit")
          systemctl stop "$unit" || die "Could not pause $unit; backup not taken."
          ;;
        inactive|failed) ;;
        *) die "Unexpected timer state for $unit: $state. Retry backup after the timer settles." ;;
      esac
    done
    # The sync service has a one-hour start timeout. Wait boundedly for
    # already-running oneshots rather than interrupting photo processing.
    deadline=$((SECONDS + 3660))
    for unit in "${services[@]}"; do
      load="$(systemctl show "$unit" -p LoadState --value)" || [[ "$load" == not-found ]] || die "Could not inspect $unit; backup not taken."
      [[ "$load" != not-found ]] || continue
      while :; do
        state="$(systemctl show "$unit" -p ActiveState --value)" || die "Could not inspect $unit; backup not taken."
        case "$state" in
          inactive|failed) break ;;
          active|activating|deactivating|reloading)
            (( SECONDS < deadline )) || die "Timed out waiting for $unit. Retry when photo processing finishes."
            sleep 5 ;;
          *) die "Unexpected service state for $unit: $state. Retry after it settles." ;;
        esac
      done
    done
  fi
  # Manual worker runs, or live API uploads, can still change files. Retry
  # only tar's documented 'file changed' status (1). Never accept that
  # status as success, exclude staging, ignore read failures or publish a
  # partial archive. Re-create the entire archive on every attempt.
  for attempt in 1 2 3; do
    rc=0
    tar -czf "$archive" -C "$DATA_DIR" . || rc=$?
    if (( rc == 0 )); then
      tar -tzf "$archive" >/dev/null || die "Application data archive verification failed. Backup incomplete; last-success unchanged."
      return 0
    fi
    if (( rc != 1 || attempt == 3 )); then
      die "Application data archive failed (tar exit $rc). Backup incomplete; last-success unchanged."
    fi
    warn "Application data changed during archive (attempt $attempt of 3); retrying."
    sleep $((attempt * 5))
  done
)

backup_all() (
  local ts out lock_fd
  ts="$(date +%Y%m%d-%H%M%S)"; out="$BACKUP_DIR/$ts"
  [[ "$DRY_RUN" == 1 ]] && { log "[dry-run] would write database dump, uploads, config to $out, coordinate photo timers and copy to ${BACKUP_REMOTE:-<no remote configured>}"; return 0; }
  install -d -m 0700 "$BACKUP_DIR"
  have flock || die "flock is required to prevent overlapping backups."
  exec {lock_fd}>"$BACKUP_DIR/.backup.lock"
  flock -n "$lock_fd" || die "Another backup is running. Wait for it to finish."
  [[ ! -e "$out" && ! -e "$out.partial" ]] || die "Backup destination already exists; retry in a moment."
  install -d -m 0700 "$out.partial"
  log "Dumping the database ($DB_MODE)"
  if localdb_enabled; then
    localdb_dump | gzip -9 >"$out.partial/database.sql.gz"
  else
    local url; url="$(backup_db_url)"
    DATABASE_URL_BK="$url" docker run --rm -e DATABASE_URL_BK "$PG_IMAGE" sh -c 'pg_dump --no-owner --no-privileges --format=plain "$DATABASE_URL_BK"' | gzip -9 >"$out.partial/database.sql.gz"
  fi
  gzip -t "$out.partial/database.sql.gz"
  zcat "$out.partial/database.sql.gz" | tail -5 | grep -q "PostgreSQL database dump complete" || die "Database dump is incomplete (no completion marker). Backup discarded."
  [[ $(stat -c %s "$out.partial/database.sql.gz") -gt 2000 ]] || die "Database dump is suspiciously small. Backup discarded."
  ok "database dump verified"
  if [[ -d "$DATA_DIR" ]]; then
    backup_archive_data "$out.partial/app-data.tar.gz"
    ok "application data archived (uploads, encrypted log exports)"
  fi
  local cfg=(/etc/nginx/conf.d/emarket.conf "$CONFIG_FILE" "$SRS_LINUX_DIR/docker/docker-compose.production.yml"); local f present=()
  for f in "${cfg[@]}"; do [[ -f "$f" ]] && present+=("$f"); done
  tar -czf "$out.partial/config.tar.gz" "${present[@]}" 2>/dev/null; ok "configuration archived (no secrets)"
  if [[ -n "$BACKUP_GPG_RECIPIENT" ]] && have gpg; then
    local envfiles=("$ENV_FILE" "$MIGRATE_ENV_FILE"); [[ "$DB_MODE" == local ]] && envfiles+=("$DB_ENV_FILE")
    tar -cz "${envfiles[@]}" 2>/dev/null | gpg --batch --yes --trust-model always -e -r "$BACKUP_GPG_RECIPIENT" -o "$out.partial/secrets.tar.gz.gpg" || die "Encrypted environment archive failed. Backup incomplete; last-success unchanged."
    [[ -s "$out.partial/secrets.tar.gz.gpg" ]] || die "Encrypted environment archive is empty. Backup incomplete; last-success unchanged."
    ok "environment files archived, GPG-encrypted"
  else warn "Environment files (secrets) are NOT in the backup. Set BACKUP_GPG_RECIPIENT to include them encrypted, or store them in your password manager."; fi
  if [[ -n "$BACKUP_GPG_RECIPIENT" ]]; then
    have gpg || die "BACKUP_GPG_RECIPIENT is set but gpg is not installed. Backup discarded."
    bk_encrypt_file "$out.partial/database.sql.gz" || die "Could not encrypt the database dump. Backup discarded."
    bk_encrypt_file "$out.partial/app-data.tar.gz" || die "Could not encrypt the application data archive. Backup discarded."
    ok "database dump and application data encrypted (GPG, recipient $BACKUP_GPG_RECIPIENT)"
  else warn "Database dump and uploads are stored UNENCRYPTED. Set BACKUP_GPG_RECIPIENT to encrypt them, and keep the private key off this VM."; fi
  ( cd "$out.partial" && sha256sum ./* >SHA256SUMS && sha256sum -c SHA256SUMS >/dev/null ) || die "Backup checksum verification failed. Backup incomplete; last-success unchanged."
  ok "checksums written and verified"
  mv "$out.partial" "$out"
  copy_offsite "$out"
  prune_backups
  date -u +%FT%TZ >"$BACKUP_DIR/last-success.tmp"
  mv -f "$BACKUP_DIR/last-success.tmp" "$BACKUP_DIR/last-success"; ok "backup complete: $out"
)

copy_offsite() {
  local dir="$1" name; name="$(basename "$dir")"
  case "$BACKUP_REMOTE" in
    "") warn "BACKUP_REMOTE not set: this backup exists only on this VM. A lost VM would lose it. Configure rclone:<remote>:<path> or rsync:<user@host>:<path>." ;;
    rclone:*) have rclone || die "rclone is not installed"; local dst="${BACKUP_REMOTE#rclone:}"; rclone copy "$dir" "$dst/$name" && rclone check "$dir" "$dst/$name" --one-way >/dev/null && ok "copied to $dst/$name and verified" || die "Off-site copy failed" ;;
    rsync:*) have rsync || die "rsync is not installed"; local dst="${BACKUP_REMOTE#rsync:}"; rsync -a --checksum -e "ssh -o BatchMode=yes" "$dir" "$dst/" && ok "copied to $dst/$name" || die "Off-site copy failed" ;;
    *) die "BACKUP_REMOTE must start with rclone: or rsync:" ;;
  esac
}

# Delete backups older than BACKUP_KEEP_DAYS but always keep the 3 newest.
prune_backups() {
  local keep=3 n=0 d dirs mtime
  dirs="$(find "$BACKUP_DIR" -mindepth 1 -maxdepth 1 -type d -name '20*' ! -name '*.partial' | sort -r)" || die "Could not list backups for retention: $BACKUP_DIR"
  while IFS= read -r d; do
    [[ -n "$d" ]] || continue
    n=$((n+1)); [[ $n -le $keep ]] && continue
    mtime="$(stat -c %Y "$d")" || die "Could not inspect backup age: $d"
    # A retained backup is not a failure. An && list as the last loop
    # command returned 1 for a young backup, aborting backup_all under set -e
    # before last-success could be written.
    if [[ $(( ( $(date +%s) - mtime ) / 86400 )) -gt $BACKUP_KEEP_DAYS ]]; then
      rm -rf -- "$d" || die "Could not prune expired backup: $d"
      debug "pruned $d"
    fi
  done <<<"$dirs"
  return 0
}

verify_backup_dir() {
  local d="$1"; [[ -f "$d/SHA256SUMS" ]] || die "$d has no SHA256SUMS"
  ( cd "$d" && sha256sum -c SHA256SUMS >/dev/null ) || die "Checksum mismatch in $d: the backup is damaged. Nothing was restored."
  if [[ -f "$d/database.sql.gz" ]]; then gzip -t "$d/database.sql.gz" || die "database.sql.gz is corrupt"
  else [[ -s "$d/database.sql.gz.gpg" ]] || die "$d has no database dump"; fi
  ok "backup $d verified (checksums; an encrypted dump is checked when it is decrypted at restore)"
}

# Restore NEVER overwrites. The database goes into an EMPTY target you name; files go into a new side directory.
restore_all() {
  local from="" what="all" target_env="RESTORE_DATABASE_URL"
  set -- "${EXTRA_ARGS[@]:-}"
  while [[ $# -gt 0 ]]; do case "$1" in --from) from="$2"; shift ;; --what) what="$2"; shift ;; "") ;; *) die "unknown option $1" ;; esac; shift; done
  # Shortcuts: latest = newest local backup; remote / remote:<name> = download from BACKUP_REMOTE first (then verified like any other backup).
  case "$from" in
    latest) from="$(bk_local_latest)" ;;
    remote) from="$(bk_fetch_remote latest)" ;;
    remote:*) from="$(bk_fetch_remote "${from#remote:}")" ;;
  esac
  [[ -n "$from" && -d "$from" ]] || die "Usage: restore.sh --from <backup-dir|latest|remote|remote:NAME> [--what db|data|all]   (and export RESTORE_DATABASE_URL=<empty target database> for db)"
  verify_backup_dir "$from"
  if localdb_enabled && [[ "$what" == all || "$what" == db ]] && [[ -z "${!target_env:-}" ]]; then
    # Local database: restore into a NEW database next to the live one; the live database is never touched.
    local newdb; newdb="emarket_restore_$(date +%Y%m%d%H%M%S)"
    confirm_typed "RESTORE" "Restore the dump into a new database '$newdb' on the local server (production database untouched)."
    compose exec -T db psql -U postgres -X -q -v ON_ERROR_STOP=1 -c "CREATE DATABASE $newdb OWNER emarket_owner" >/dev/null
    { echo "SET ROLE emarket_owner;"; bk_open "$from/database.sql.gz" | zcat; } | compose exec -T db psql -U postgres -X -q -v ON_ERROR_STOP=1 --single-transaction -d "$newdb" >/dev/null \
      && ok "restored into database $newdb. To switch: stop api+mail, then in psql: ALTER DATABASE emarket RENAME TO emarket_old; ALTER DATABASE $newdb RENAME TO emarket; re-run app-role-grants.sql; start api+mail." \
      || die "Restore into $newdb failed; the live database is untouched (drop $newdb when done)."
    [[ "$what" == db ]] && return 0; what=data
  fi
  if [[ "$what" == all || "$what" == db ]]; then
    local t="${!target_env:-}"; [[ -n "$t" ]] || die "Set $target_env to an EMPTY target database (for example a new Neon branch/database). This installer never restores over production."
    local prod; prod="$(env_get "$ENV_FILE" DATABASE_URL)"
    local th ph; th="$(sed -E 's#^[a-z]+://[^@]*@([^/?]+)/([^?]*).*#\1/\2#' <<<"$t")"; ph="$(sed -E 's#^[a-z]+://[^@]*@([^/?]+)/([^?]*).*#\1/\2#' <<<"$prod")"
    [[ "${th/-pooler/}" != "${ph/-pooler/}" ]] || die "$target_env points at the production database. Restore into a new/empty database or Neon branch, verify it, then switch DATABASE_URL deliberately."
    confirm_typed "RESTORE" "Restore the database dump into the target database."
    local n; n="$(RESTORE_URL="$t" docker run --rm -e RESTORE_URL "$PG_IMAGE" sh -c 'psql "$RESTORE_URL" -Atc "select count(*) from information_schema.tables where table_schema=\$\$public\$\$"')"
    [[ "$n" == 0 ]] || die "Target database is not empty ($n tables). Refusing to restore into it."
    bk_open "$from/database.sql.gz" | zcat | RESTORE_URL="$t" docker run --rm -i -e RESTORE_URL "$PG_IMAGE" sh -c 'psql -v ON_ERROR_STOP=1 --single-transaction "$RESTORE_URL"' >/dev/null && ok "database restored into the target (single transaction)"
  fi
  if [[ "$what" == all || "$what" == data ]]; then
    local side; side="$DATA_DIR.restore-$(date +%Y%m%d-%H%M%S)"; run install -d -m 0750 "$side"; bk_open "$from/app-data.tar.gz" | run tar -xzf - -C "$side"
    ok "application data extracted to $side (current data untouched). Move files across yourself after checking them."
  fi
}

# ---- Remote helpers (restore from the off-site copy; self-test of the off-site destination) -------------------------------
# A backup folder name is a timestamp: 20270102-023000
BK_NAME_RE='^20[0-9]{6}-[0-9]{6}$'
# bk_remote_list: folder names held on BACKUP_REMOTE, one per line, oldest first.
bk_remote_list() {
  case "$BACKUP_REMOTE" in
    rclone:*) have rclone || die "rclone is not installed"; rclone lsf --dirs-only "${BACKUP_REMOTE#rclone:}" | sed 's#/$##' | grep -E "$BK_NAME_RE" | sort || true ;;
    rsync:*) have ssh || die "ssh is not installed"; local d="${BACKUP_REMOTE#rsync:}"; ssh -o BatchMode=yes "${d%%:*}" ls -1 "${d#*:}" | grep -E "$BK_NAME_RE" | sort || true ;;
    "") die "BACKUP_REMOTE is not set in $CONFIG_FILE" ;;
    *) die "BACKUP_REMOTE must start with rclone: or rsync:" ;;
  esac
}
# bk_fetch_remote <name|latest>: download one backup into $BACKUP_DIR/remote-restore/<name> (never pruned, never counted as a local backup) and print the path.
bk_fetch_remote() {
  local want="$1" name dst dir
  if [[ "$want" == latest ]]; then name="$(bk_remote_list | tail -n 1)"; else name="$want"; fi
  [[ -n "$name" ]] || die "No backups found on $BACKUP_REMOTE"
  [[ "$name" =~ $BK_NAME_RE ]] || die "Backup name '$name' is not a timestamp like 20270102-023000"
  dir="$BACKUP_DIR/remote-restore/$name"
  install -d -m 0700 "$BACKUP_DIR/remote-restore"; rm -rf -- "$dir"
  case "$BACKUP_REMOTE" in
    rclone:*) dst="${BACKUP_REMOTE#rclone:}"; rclone copy "$dst/$name" "$dir" >&2 || die "Download of $name failed" ;;
    rsync:*) dst="${BACKUP_REMOTE#rsync:}"; install -d -m 0700 "$dir"; rsync -a -e "ssh -o BatchMode=yes" "$dst/$name/" "$dir/" >&2 || die "Download of $name failed" ;;
  esac
  [[ -f "$dir/SHA256SUMS" ]] || die "Downloaded $name has no SHA256SUMS; it is incomplete."
  printf '%s\n' "$dir"
}
# bk_local_latest: newest complete local backup folder.
bk_local_latest() {
  local d; d="$(find "$BACKUP_DIR" -mindepth 1 -maxdepth 1 -type d -name '20*' ! -name '*.partial' | sort | tail -n 1)"
  [[ -n "$d" ]] || die "No local backups in $BACKUP_DIR"; printf '%s\n' "$d"
}
# bk_remote_selftest: write, read back and delete a small object on the destination. Proves credentials and permissions without touching real backups.
bk_remote_selftest() {
  local tmp dst name="selftest-$(date +%s)"; tmp="$(mktemp -d)"; printf 'sri-ranga backup self-test\n' >"$tmp/$name"
  case "$BACKUP_REMOTE" in
    rclone:*) have rclone || die "rclone is not installed"; dst="${BACKUP_REMOTE#rclone:}/.selftest"
      rclone copy "$tmp/$name" "$dst" >/dev/null && [[ "$(rclone cat "$dst/$name")" == "sri-ranga backup self-test" ]] && rclone deletefile "$dst/$name"; local rc=$? ;;
    rsync:*) have rsync || die "rsync is not installed"; dst="${BACKUP_REMOTE#rsync:}"
      rsync -a -e "ssh -o BatchMode=yes" "$tmp/$name" "$dst/" >/dev/null && ssh -o BatchMode=yes "${dst%%:*}" rm -f -- "${dst#*:}/$name"; local rc=$? ;;
    *) rm -rf "$tmp"; die "BACKUP_REMOTE is not set or not rclone:/rsync:" ;;
  esac
  rm -rf "$tmp"; return "${rc:-1}"
}
