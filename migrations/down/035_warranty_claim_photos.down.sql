-- Rollback: removes claim photo links and the files they pointed at, then restores the earlier file kinds.
DROP TABLE IF EXISTS warranty_claim_files;
DELETE FROM files WHERE kind = 'warranty_claim';
ALTER TABLE files DROP CONSTRAINT IF EXISTS files_kind_check;
ALTER TABLE files ADD CONSTRAINT files_kind_check CHECK (kind IN ('datasheet','po','ticket','agreement','signed_agreement','requirement'));
