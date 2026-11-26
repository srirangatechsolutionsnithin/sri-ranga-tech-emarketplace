# Database security

- Two roles: `emarket_owner` (migrations only) and `srs_emarket_app` (runtime, DML only). Installer creates them in local mode; managed-DB mode expects the same split.
- Local PostgreSQL runs in a container on a private network with no published port. Password comes from the env file (mode 600).
- All queries use `$n` parameters. The only dynamic SQL is the catalogue filter builder (placeholders plus a fixed column allow-list) and the audit export (fixed columns).
- Immutable records: triggers block UPDATE/DELETE on issued invoices, credit notes and audit rows; the app role cannot disable them.
- Sensitive columns: TOTP secrets (sealed when `MFA_ENCRYPTION_KEYS` is set, F-02), integration tokens (AES-256-GCM). Passwords and tokens are stored only as hashes.
- Transactions use `tx()` with rollback and discarding of broken clients.
- Gaps: no `statement_timeout`/`idle_in_transaction_session_timeout` set; no TLS to the local DB (acceptable on a private bridge network, required for a remote DB); no row-level security (application-enforced ownership); backups unencrypted (F-09, see `BACKUP_AND_RECOVERY.md`).
- Not tested: privilege checks as the app role on a live DB (PG was unusable in this sandbox without the `pg` package); migration idempotency on a copy of production data.
