-- Website enquiries are emailed to the business with the visitor's address as Reply-To, so a reply goes straight to the visitor. Additive; existing rows are unaffected.
ALTER TABLE outbox ADD COLUMN IF NOT EXISTS reply_to text;
