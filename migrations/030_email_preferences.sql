-- Optional email categories a customer can switch off (additive). No row = everything on, exactly as before.
-- Receipts, quotations, security and account emails are never optional and ignore this table.
BEGIN;
CREATE TABLE email_preferences (
  user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  progress boolean NOT NULL DEFAULT true,
  reminders boolean NOT NULL DEFAULT true,
  updated_at timestamptz NOT NULL DEFAULT now()
);
COMMIT;
