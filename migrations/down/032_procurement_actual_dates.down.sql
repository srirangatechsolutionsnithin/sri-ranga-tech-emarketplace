-- Rollback: drop the two actual-date columns (expected dates and everything else are untouched).
ALTER TABLE order_procurement DROP COLUMN IF EXISTS actual_dispatch_date, DROP COLUMN IF EXISTS received_on;
