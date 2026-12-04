BEGIN;
ALTER TABLE warranty_records DROP COLUMN IF EXISTS claim_description, DROP COLUMN IF EXISTS claimed_at;
COMMIT;
