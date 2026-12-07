-- Rollback: drops stock levels and their history.
DROP TABLE IF EXISTS stock_movements;
DROP TABLE IF EXISTS product_stock;
DROP FUNCTION IF EXISTS stock_movements_immutable();
