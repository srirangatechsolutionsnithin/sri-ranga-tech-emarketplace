-- Rollback for 015. One transaction. Refused (nothing changes) if any quotation is still 'revision_requested':
-- move those to 'superseded' first. The three new columns and their contents are dropped; export them first if needed.
BEGIN;
ALTER TABLE quotations DROP COLUMN IF EXISTS change_note, DROP COLUMN IF EXISTS revision_note, DROP COLUMN IF EXISTS responded_at;
ALTER TABLE quotations DROP CONSTRAINT IF EXISTS quotations_status_check;
ALTER TABLE quotations ADD CONSTRAINT quotations_status_check CHECK (status IN ('draft','sent','accepted','rejected','superseded','expired'));
COMMIT;
