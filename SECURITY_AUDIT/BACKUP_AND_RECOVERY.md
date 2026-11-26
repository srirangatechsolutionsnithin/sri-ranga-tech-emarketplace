# Backup and recovery

Current state (read from `deploy/linux/lib/backup.sh`): `pg_dump` custom-format dumps with SHA-256 checksums in a 0700 directory on the same VM; env files are GPG-encrypted; retention by count.

**F-09 (open):** database dumps and the uploads directory are not encrypted, and live on the same disk as the data. A VM compromise or disk loss takes both.

## Recommendations
1. Encrypt dumps (e.g. `gpg --symmetric` or `age`) with a key held outside the VM.
2. Copy the encrypted dump and the uploads directory off the VM daily (separate GCS bucket with versioning, uniform access, a dedicated service account that can write but not delete).
3. Keep the MFA encryption keys in a password manager, never in backups of the database.
4. Targets to agree with the owner: RPO 24 h, RTO 4 h.
5. Quarterly restore drill into a scratch database: restore, run `node scripts/check-files.js`, start the app against it, verify the audit-chain, record the time taken.
6. GCP: enable scheduled disk snapshots as a second layer.

Restore outline: stop app; create fresh DB; `pg_restore --no-owner --role=emarket_owner`; run migrations; start app; check sign-in and a recent invoice.

Status: PARTIAL. No restore was exercised in this audit.
