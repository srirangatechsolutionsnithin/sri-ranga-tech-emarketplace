-- Photos a customer attaches to their own warranty claim (PNG or JPEG, at most five per record; enforced by the API). Additive.
ALTER TABLE files DROP CONSTRAINT IF EXISTS files_kind_check;
ALTER TABLE files ADD CONSTRAINT files_kind_check CHECK (kind IN ('datasheet','po','ticket','agreement','signed_agreement','requirement','warranty_claim'));
CREATE TABLE IF NOT EXISTS warranty_claim_files (
  file_id uuid PRIMARY KEY REFERENCES files(id) ON DELETE CASCADE,
  warranty_id uuid NOT NULL REFERENCES warranty_records(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS warranty_claim_files_warranty ON warranty_claim_files(warranty_id, created_at);
