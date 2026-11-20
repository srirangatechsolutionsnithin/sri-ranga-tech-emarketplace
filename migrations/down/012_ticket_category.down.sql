DROP INDEX IF EXISTS tickets_category_idx;
ALTER TABLE tickets DROP COLUMN IF EXISTS category;
