# Backup and recovery

Current state (read from `deploy/linux/lib/backup.sh`): `pg_dump` plain-SQL dumps (gzip-compressed) with SHA-256 checksums in a 0700 directory on the same VM; env files are included only when `BACKUP_GPG_RECIPIENT` is set (GPG-encrypted); retention is `BACKUP_KEEP_DAYS` (default 14), always keeping the 3 newest; an off-site copy happens only if `BACKUP_REMOTE` is set.

**F-09 (code fixed, operator step pending):** set `BACKUP_GPG_RECIPIENT` and the dump and uploads archive are GPG-encrypted (the backup is discarded if encryption fails); restore decrypts with the private key. Until it is set they remain unencrypted and on the same disk as the data, so a VM compromise or disk loss takes both. Keep the private key off the VM and copy backups off-site.

## Recommendations
1. Encrypt dumps (e.g. `gpg --symmetric` or `age`) with a key held outside the VM.
2. Copy the encrypted dump and the uploads directory off the VM daily (separate GCS bucket with versioning, uniform access, a dedicated service account that can write but not delete).
3. Keep the MFA encryption keys in a password manager, never in backups of the database.
4. Targets to agree with the owner: RPO 24 h, RTO 4 h.
5. Quarterly restore drill into a scratch database: restore, run `node scripts/check-files.js`, start the app against it, verify the audit-chain, record the time taken.
6. GCP: enable scheduled disk snapshots as a second layer.

Restore outline (corrected on review: the dumps are plain SQL, not `pg_restore` archives): use the installer's `restore.sh --from <backup-dir>`. It checks the checksums, asks for a typed confirmation, and restores into a NEW empty database (local mode: `emarket_restore_<time>`), never over the live one. Check sign-in and a recent invoice there, then switch deliberately using the rename steps the script prints and re-run the app-role grants. If the backup is encrypted, the GPG private key must be available on the restoring machine.

Status: PARTIAL. No restore was exercised in this audit.
