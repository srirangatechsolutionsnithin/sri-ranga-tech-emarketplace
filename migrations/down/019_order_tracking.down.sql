-- Rollback for 019. One transaction; refused (nothing changes) if any order is already in one of the new statuses:
-- move those orders back to a previous status first. Dropping the history table and tracking columns deletes their contents; export them first if needed.
BEGIN;
DROP TRIGGER IF EXISTS orders_log_status ON orders;
DROP TRIGGER IF EXISTS order_status_history_no_change ON order_status_history;
DROP FUNCTION IF EXISTS log_order_status();
DROP FUNCTION IF EXISTS order_status_history_immutable();
DROP TABLE IF EXISTS order_status_history;
ALTER TABLE orders DROP COLUMN IF EXISTS carrier, DROP COLUMN IF EXISTS tracking_number, DROP COLUMN IF EXISTS expected_dispatch_date, DROP COLUMN IF EXISTS expected_delivery_date;
ALTER TABLE orders DROP CONSTRAINT IF EXISTS orders_status_check;
ALTER TABLE orders ADD CONSTRAINT orders_status_check CHECK (status IN ('pending_payment','confirmed','processing','dispatched','delivered','cancelled'));
COMMIT;
