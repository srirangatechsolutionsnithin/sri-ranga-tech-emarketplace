# Neon: application database role (least privilege)

**Do not use a role created in the Neon console/API for the application.** Those roles are automatically members of `neon_superuser`
(CREATEDB, CREATEROLE, BYPASSRLS, read/write on every table), which overrides any `GRANT`/`REVOKE`, and the owner role cannot remove that
membership. Create the application role with SQL instead, as the owner (`emarket_owner`), on each branch.

Verified on the staging branch (2026-11-21): the role below can read/write application tables and fire the audit hash-chain trigger, and is
refused deletes on `audit_events`/`consent_records`, writes to `schema_migrations`, `CREATE TABLE` and `CREATE ROLE`.

```sql
-- as emarket_owner, in the Neon SQL editor (no password in this file; set it privately in the last step)
CREATE ROLE srs_emarket_app NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS NOREPLICATION;
GRANT USAGE ON SCHEMA public TO srs_emarket_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO srs_emarket_app;
REVOKE UPDATE, DELETE ON audit_events, consent_records FROM srs_emarket_app;        -- append-only (triggers also enforce this)
REVOKE INSERT, UPDATE, DELETE ON schema_migrations FROM srs_emarket_app;            -- only the owner migrates
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO srs_emarket_app;
ALTER DEFAULT PRIVILEGES FOR ROLE emarket_owner IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO srs_emarket_app;
ALTER DEFAULT PRIVILEGES FOR ROLE emarket_owner IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO srs_emarket_app;
-- Enable login with a password only you know (generate one; never paste it into chat or commit it):
-- ALTER ROLE srs_emarket_app WITH LOGIN PASSWORD '<generated-password>';
```

Run order on a database: owner applies migrations (`npm run migrate` with the **direct** connection string), then the grants above
(re-run the two `GRANT ... ON ALL ...` lines after adding tables if default privileges were not in place).

Connection strings: migrations/admin use the **direct** endpoint with `emarket_owner`; the running app uses the **pooled** (`-pooler`)
endpoint with `srs_emarket_app`. The app's start command must not run migrations with the app role (it cannot change the schema).

SSL: Neon strings end in `?sslmode=require`. node-postgres 8.x already treats `require` as `verify-full` and prints a one-time
"SECURITY WARNING" at startup (it will switch to weaker libpq semantics in pg 9). Write `sslmode=verify-full` explicitly in `DATABASE_URL`:
same behaviour today, no warning, and no silent weakening after a future upgrade. Neon's certificates are publicly trusted, so no CA file is needed.

Rollback: `DROP OWNED BY srs_emarket_app; DROP ROLE srs_emarket_app;` (owner).
