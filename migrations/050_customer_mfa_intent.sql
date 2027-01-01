-- Registration preference only; never a substitute for password, email verification or TOTP.
ALTER TABLE users ADD COLUMN mfa_setup_requested boolean NOT NULL DEFAULT false;
