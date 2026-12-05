-- Repair: 027 narrowed files.kind and dropped 'agreement' / 'signed_agreement' (e-sign, migration 010). Restore the full set
-- together with 'requirement'. Safe on databases where 027 already ran or ran with the corrected list (idempotent).
BEGIN;
ALTER TABLE files DROP CONSTRAINT IF EXISTS files_kind_check;
ALTER TABLE files ADD CONSTRAINT files_kind_check CHECK (kind IN ('datasheet','po','ticket','agreement','signed_agreement','requirement'));
COMMIT;
