-- Rollback: removes the minimum order quantity column.
ALTER TABLE products DROP COLUMN IF EXISTS min_order_qty;
