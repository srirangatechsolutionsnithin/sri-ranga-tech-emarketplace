-- First-time setup of the local PostgreSQL server (idempotent: safe to run again). Run as the postgres superuser, connected to the
-- 'postgres' database, with psql variables  ownerpw  and  apppw  (passed from the private env file; never stored in this file):
--   psql -U postgres -v ON_ERROR_STOP=1 -v ownerpw="$OWNER_PASSWORD" -v apppw="$APP_PASSWORD" -f localdb-bootstrap.sql
-- Result: emarket_owner (owns the database, runs migrations, no superuser) and srs_emarket_app (what the running app uses).
SELECT format('CREATE ROLE emarket_owner LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION PASSWORD %L', :'ownerpw')
  WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'emarket_owner') \gexec
SELECT format('CREATE ROLE srs_emarket_app LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS NOREPLICATION PASSWORD %L', :'apppw')
  WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'srs_emarket_app') \gexec
SELECT 'CREATE DATABASE emarket OWNER emarket_owner ENCODING ''UTF8'''
  WHERE NOT EXISTS (SELECT 1 FROM pg_database WHERE datname = 'emarket') \gexec
REVOKE ALL ON DATABASE emarket FROM PUBLIC;
GRANT CONNECT ON DATABASE emarket TO srs_emarket_app;
