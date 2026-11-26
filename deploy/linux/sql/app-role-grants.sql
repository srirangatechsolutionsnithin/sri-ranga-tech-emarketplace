-- Least-privilege grants for the running app (same model as docs/deployment/NEON_APP_ROLE.md). Idempotent. Run as the postgres superuser,
-- connected to the 'emarket' database, after EVERY migration run (new tables are created by emarket_owner and must be re-checked):
--   psql -U postgres -d emarket -v ON_ERROR_STOP=1 -f app-role-grants.sql
GRANT USAGE ON SCHEMA public TO srs_emarket_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO srs_emarket_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO srs_emarket_app;
DO $$
BEGIN
  IF to_regclass('public.audit_events')     IS NOT NULL THEN REVOKE UPDATE, DELETE ON public.audit_events     FROM srs_emarket_app; END IF;  -- append-only (triggers also enforce it)
  IF to_regclass('public.consent_records')  IS NOT NULL THEN REVOKE UPDATE, DELETE ON public.consent_records  FROM srs_emarket_app; END IF;
  IF to_regclass('public.schema_migrations') IS NOT NULL THEN REVOKE INSERT, UPDATE, DELETE ON public.schema_migrations FROM srs_emarket_app; END IF; -- only the owner migrates
END $$;
ALTER DEFAULT PRIVILEGES FOR ROLE emarket_owner IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO srs_emarket_app;
ALTER DEFAULT PRIVILEGES FOR ROLE emarket_owner IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO srs_emarket_app;
