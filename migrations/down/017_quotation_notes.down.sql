-- Rollback for 017. Drops quotations.notes and its contents; export them first if needed.
BEGIN;
ALTER TABLE quotations DROP COLUMN IF EXISTS notes;
COMMIT;
