-- Customers can raise a warranty claim themselves (additive). The existing claim_status workflow stays staff-controlled after the claim is raised.
BEGIN;
ALTER TABLE warranty_records
  ADD COLUMN claim_description text CHECK (claim_description IS NULL OR length(claim_description) BETWEEN 1 AND 1000),
  ADD COLUMN claimed_at timestamptz;
COMMIT;
