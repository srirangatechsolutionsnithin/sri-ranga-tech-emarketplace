-- Rollback for 023. Prices stay as they are; only the classification and verification date are dropped.
BEGIN;
DROP TRIGGER IF EXISTS products_price_type ON products;
DROP FUNCTION IF EXISTS products_normalise_price_type();
DROP INDEX IF EXISTS products_price_idx;
ALTER TABLE products DROP CONSTRAINT IF EXISTS products_price_type_matches_price;
ALTER TABLE products DROP COLUMN IF EXISTS price_verified_on;
ALTER TABLE products DROP COLUMN IF EXISTS price_type;
COMMIT;
