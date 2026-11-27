-- Rollback for 020. Drops the procurement table and everything in it; export the rows first if they are needed.
BEGIN;
DROP TABLE IF EXISTS order_procurement;
COMMIT;
