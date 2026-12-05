-- Rollback: drop the claim history (claims themselves are untouched).
DROP TRIGGER IF EXISTS warranty_records_log_claim ON warranty_records;
DROP FUNCTION IF EXISTS log_warranty_claim();
DROP TABLE IF EXISTS warranty_claim_events;
DROP FUNCTION IF EXISTS warranty_claim_events_immutable();
