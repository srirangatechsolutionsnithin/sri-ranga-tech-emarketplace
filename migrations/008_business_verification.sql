-- Provider call metadata (no payloads) and GSTIN business verification. Additive.
CREATE TABLE integration_transactions(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  provider text NOT NULL, kind text NOT NULL,
  user_id uuid REFERENCES users,
  status text NOT NULL DEFAULT 'PENDING' CHECK (status IN ('VERIFIED','PENDING','FAILED','REQUIRES_MANUAL_REVIEW','EXPIRED','CANCELLED')),
  provider_ref text, http_status int, duration_ms int, attempts int NOT NULL DEFAULT 1, error_code text,
  correlation_id text, request_id text,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX integration_transactions_created ON integration_transactions (created_at);
CREATE INDEX integration_transactions_provider ON integration_transactions (provider, kind, created_at);
CREATE INDEX integration_transactions_user ON integration_transactions (user_id, created_at);

CREATE TABLE business_verifications(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
  gstin text NOT NULL CHECK (gstin ~ '^[0-9]{2}[A-Z0-9]{13}$'),
  legal_name text, trade_name text, registration_status text, constitution text, registration_date date,
  principal_place text, state_code text, jurisdiction text,
  verification_status text NOT NULL DEFAULT 'PENDING' CHECK (verification_status IN ('VERIFIED','PENDING','FAILED','REQUIRES_MANUAL_REVIEW','EXPIRED','CANCELLED')),
  name_match text NOT NULL DEFAULT 'not_checked' CHECK (name_match IN ('match','mismatch','not_checked')),
  provider text, provider_ref text, api_version text, failure_code text,
  verified_at timestamptz, last_verified_at timestamptz,
  user_confirmed_at timestamptz,                               -- the user confirmed they are associated with this business; this alone grants no privileges
  reviewed_by uuid REFERENCES users, reviewed_at timestamptz, review_note text,
  correlation_id text,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, gstin)
);
CREATE INDEX business_verifications_gstin ON business_verifications (gstin);
CREATE INDEX business_verifications_status ON business_verifications (verification_status, created_at);
