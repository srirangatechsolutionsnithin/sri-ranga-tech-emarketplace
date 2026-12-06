-- Rollback: remove the inbox marker and read state (mail delivery is unaffected).
DROP INDEX IF EXISTS outbox_inbox;
ALTER TABLE outbox DROP COLUMN IF EXISTS read_at, DROP COLUMN IF EXISTS inbox;
