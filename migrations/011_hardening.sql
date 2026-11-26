ALTER TABLE users ADD COLUMN mfa_last_step bigint NOT NULL DEFAULT 0;           -- blocks re-use of a TOTP code (replay)
ALTER TABLE sessions ADD COLUMN last_seen timestamptz NOT NULL DEFAULT now();    -- idle timeout
CREATE TABLE mfa_backup_codes(user_id uuid NOT NULL REFERENCES users ON DELETE CASCADE, code_hash text NOT NULL, used_at timestamptz, PRIMARY KEY (user_id, code_hash));
