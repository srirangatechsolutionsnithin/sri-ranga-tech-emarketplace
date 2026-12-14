DROP TABLE IF EXISTS amc_requests;
ALTER TABLE warranty_records DROP COLUMN IF EXISTS verified_by, DROP COLUMN IF EXISTS verified_at, DROP COLUMN IF EXISTS source;
