-- Rollback for 022. Tickets in the new states return to the nearest old state; assignments are dropped.
BEGIN;
DROP TABLE IF EXISTS ticket_assignments;
UPDATE tickets SET status='open' WHERE status IN ('assigned','in_progress');
UPDATE tickets SET status='pending_customer' WHERE status='waiting_supplier';
ALTER TABLE tickets DROP CONSTRAINT tickets_status_check;
ALTER TABLE tickets ADD CONSTRAINT tickets_status_check CHECK (status IN ('open','pending_customer','resolved','closed'));
COMMIT;
