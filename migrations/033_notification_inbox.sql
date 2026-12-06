-- In-portal notifications (additive). Only mail queued by src/notify.js (business notifications) is marked inbox = true;
-- verification, password-reset and invitation mail (which carry one-time links) is never shown there. Existing rows stay hidden.
BEGIN;
ALTER TABLE outbox ADD COLUMN IF NOT EXISTS inbox boolean NOT NULL DEFAULT false, ADD COLUMN IF NOT EXISTS read_at timestamptz;
CREATE INDEX IF NOT EXISTS outbox_inbox ON outbox (lower(to_email), id DESC) WHERE inbox;
COMMIT;
