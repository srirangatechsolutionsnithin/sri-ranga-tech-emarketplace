-- Notification de-duplication: an email queued with a dedupe_key is only ever queued once.
BEGIN;
ALTER TABLE outbox ADD COLUMN dedupe_key text;
CREATE UNIQUE INDEX outbox_dedupe ON outbox(dedupe_key) WHERE dedupe_key IS NOT NULL;
COMMIT;
