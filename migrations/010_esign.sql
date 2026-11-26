-- Agreements and electronic signing. Additive, except that the files.kind allow-list is widened (metadata-only change).
ALTER TABLE files DROP CONSTRAINT files_kind_check;
ALTER TABLE files ADD CONSTRAINT files_kind_check CHECK (kind IN ('datasheet','po','ticket','agreement','signed_agreement'));

CREATE TABLE agreements(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind text NOT NULL CHECK (kind IN ('customer_onboarding','vendor','service','amc','purchase','quotation_acceptance','other')),
  user_id uuid NOT NULL REFERENCES users,                      -- the signer / counterparty account
  title text NOT NULL,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','final','signing','signed','cancelled','expired')),
  file_id uuid REFERENCES files, sha256 text,                  -- the original PDF and its SHA-256, fixed when status becomes 'final'
  created_by uuid REFERENCES users,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX agreements_user ON agreements (user_id, created_at);

CREATE TABLE esign_requests(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  agreement_id uuid NOT NULL REFERENCES agreements,
  user_id uuid NOT NULL REFERENCES users,
  provider text NOT NULL,
  status text NOT NULL DEFAULT 'PENDING' CHECK (status IN ('VERIFIED','PENDING','FAILED','REQUIRES_MANUAL_REVIEW','EXPIRED','CANCELLED')),
  provider_ref text,
  document_sha256 text NOT NULL,
  consent_id uuid NOT NULL REFERENCES consent_records,         -- explicit esign consent, captured before the redirect
  nonce_hash text NOT NULL,
  expires_at timestamptz NOT NULL, initiated_at timestamptz, completed_at timestamptz,
  error_code text, correlation_id text,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX esign_requests_provider_ref ON esign_requests (provider, provider_ref) WHERE provider_ref IS NOT NULL;
CREATE UNIQUE INDEX esign_requests_one_open_per_agreement ON esign_requests (agreement_id) WHERE status = 'PENDING';
CREATE INDEX esign_requests_user ON esign_requests (user_id, created_at);

CREATE TABLE esign_callbacks(                                  -- duplicate-callback protection and replay evidence
  id bigserial PRIMARY KEY,
  esign_request_id uuid REFERENCES esign_requests,
  provider text NOT NULL, event_id text NOT NULL,
  valid boolean NOT NULL, outcome text NOT NULL,
  received_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (provider, event_id)
);

CREATE TABLE signed_documents(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  esign_request_id uuid NOT NULL UNIQUE REFERENCES esign_requests,
  file_id uuid NOT NULL REFERENCES files,
  sha256 text NOT NULL,
  verification_status text NOT NULL CHECK (verification_status IN ('VERIFIED','PENDING','FAILED','REQUIRES_MANUAL_REVIEW','EXPIRED','CANCELLED')),
  signature_checked boolean NOT NULL DEFAULT false,
  signer_subject text, certificate_serial text, signed_at timestamptz, verified_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
