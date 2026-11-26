-- Reversal for 007. Audit data in audit_events is lost; export it first. The append-only trigger blocks DELETE, so the table is dropped.
DROP TABLE IF EXISTS log_export_requests;
DROP TRIGGER IF EXISTS audit_log_mirror_t ON audit_log;
DROP FUNCTION IF EXISTS audit_log_mirror();
DROP TABLE IF EXISTS audit_events CASCADE;   -- CASCADE also removes audit_events_canonical(audit_events), which depends on the row type
DROP FUNCTION IF EXISTS audit_verify_chain(bigint, bigint);
DROP FUNCTION IF EXISTS audit_events_chain();
DROP FUNCTION IF EXISTS audit_events_append_only();
