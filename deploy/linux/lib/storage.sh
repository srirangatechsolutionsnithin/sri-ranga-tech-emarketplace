#!/usr/bin/env bash
# Persistent data directory and (optionally) an attached block volume.
# Safety rules: never format, never partition, never touch a disk that has no filesystem, identify by UUID (not /dev/sdX).
list_candidate_disks() {
  have lsblk || { warn "lsblk not available; cannot list disks"; return 0; }
  log "Block devices (read-only listing; nothing is modified):"
  lsblk -o NAME,SIZE,TYPE,FSTYPE,UUID,MOUNTPOINT 2>/dev/null | sed 's/^/    /' >&2 || true
}

setup_data_dir() {
  if [[ -n "$DATA_VOLUME_UUID" ]]; then mount_data_volume; fi
  run install -d -m 0750 -o "$APP_UID" -g "$APP_UID" "$DATA_DIR" "$DATA_DIR/uploads" "$DATA_DIR/log-exports"
  run install -d -m 0750 "$BACKUP_DIR"
  [[ "$DB_MODE" == local ]] && run install -d -m 0700 -o 999 -g 999 "$DB_DATA_DIR"
  ok "Data directory: $DATA_DIR (owned by uid $APP_UID, the unprivileged 'node' user in the container)"
}

mount_data_volume() {
  local uuid="$DATA_VOLUME_UUID" dev fstype
  dev="$(blkid -U "$uuid" 2>/dev/null || true)"
  [[ -n "$dev" ]] || die "No device with UUID $uuid is attached. Check DATA_VOLUME_UUID in $CONFIG_FILE (see: lsblk -f). Nothing was changed."
  fstype="$(blkid -s TYPE -o value "$dev")"
  [[ -n "$fstype" ]] || die "$dev has no filesystem. This installer never formats disks; create a filesystem yourself if you intend to use it, then re-run."
  if findmnt -rn -S "UUID=$uuid" >/dev/null 2>&1; then ok "Volume $uuid already mounted at $(findmnt -rn -S "UUID=$uuid" -o TARGET | head -1)"; return 0; fi
  if findmnt -rn "$DATA_DIR" >/dev/null 2>&1; then die "$DATA_DIR is already a mount point for another device. Choose another DATA_DIR."; fi
  log "Mounting existing $fstype volume $uuid at $DATA_DIR (data on it is preserved)"
  run install -d -m 0750 "$DATA_DIR"
  if ! grep -q "UUID=$uuid" /etc/fstab 2>/dev/null; then
    run cp -p /etc/fstab "/etc/fstab.bak.$(date +%Y%m%d%H%M%S)"
    [[ "$DRY_RUN" == 1 ]] && log "[dry-run] would append fstab entry for UUID=$uuid" || printf 'UUID=%s %s %s defaults,nofail 0 2\n' "$uuid" "$DATA_DIR" "$fstype" >>/etc/fstab
  fi
  run mount "$DATA_DIR"
}
