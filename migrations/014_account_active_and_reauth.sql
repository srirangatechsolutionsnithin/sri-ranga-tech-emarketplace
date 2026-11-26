-- Account deactivation and step-up re-authentication.
-- users.is_active: a deactivated account cannot sign in, its sessions stop working, and password reset does not bring it back.
-- sessions.reauth_at: when the signed-in person last re-entered their password for a sensitive action (refunds, credit notes).
-- Both are additive with safe defaults, so the previous application version keeps working against this schema.
ALTER TABLE users ADD COLUMN is_active boolean NOT NULL DEFAULT true;
ALTER TABLE sessions ADD COLUMN reauth_at timestamptz;
