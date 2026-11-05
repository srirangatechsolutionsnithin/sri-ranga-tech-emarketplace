ALTER TABLE outbox ADD COLUMN link text, ADD COLUMN sent_at timestamptz, ADD COLUMN attempts int NOT NULL DEFAULT 0, ADD COLUMN last_error text;
CREATE INDEX outbox_pending ON outbox (id) WHERE sent_at IS NULL;
