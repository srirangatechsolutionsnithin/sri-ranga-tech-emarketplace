-- Signed evidence is lost; export it first. Remove agreement files before running (the old files.kind check rejects them):
--   DELETE FROM files WHERE kind IN ('agreement','signed_agreement');   (after dropping the tables below)
DROP TABLE IF EXISTS signed_documents;
DROP TABLE IF EXISTS esign_callbacks;
DROP TABLE IF EXISTS esign_requests;
DROP TABLE IF EXISTS agreements;
ALTER TABLE files DROP CONSTRAINT IF EXISTS files_kind_check;
ALTER TABLE files ADD CONSTRAINT files_kind_check CHECK (kind IN ('datasheet','po','ticket'));
