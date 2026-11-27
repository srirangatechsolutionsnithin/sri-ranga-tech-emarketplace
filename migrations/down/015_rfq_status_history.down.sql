-- Rollback for 015. Run it only after deploying code that no longer uses the new statuses.
-- The script is one transaction. If any RFQ still holds a new status the old CHECK cannot be re-added,
-- the whole script is refused and nothing changes. Move those RFQs to 'submitted', 'quoted' or 'closed' first.
-- History rows are dropped with the table, so export rfq_status_history first if the audit trail must be kept.
BEGIN;
DROP TRIGGER IF EXISTS rfq_status_history_no_change ON rfq_status_history;
DROP FUNCTION IF EXISTS rfq_status_history_immutable();
DROP TABLE IF EXISTS rfq_status_history;
ALTER TABLE rfqs DROP CONSTRAINT IF EXISTS rfqs_status_check;
ALTER TABLE rfqs ADD CONSTRAINT rfqs_status_check CHECK (status IN ('submitted','quoted','closed'));
COMMIT;
