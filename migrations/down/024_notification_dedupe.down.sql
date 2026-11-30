-- Rollback for 024. Queued emails stay; only the de-duplication key is dropped.
BEGIN;
DROP INDEX IF EXISTS outbox_dedupe;
ALTER TABLE outbox DROP COLUMN IF EXISTS dedupe_key;
COMMIT;
