-- Support ticket workflow (master prompt: Open, Assigned, In progress, Waiting for customer, Waiting for supplier, Resolved, Closed).
-- Additive: the existing values (open, pending_customer = "Waiting for customer", resolved, closed) keep their meaning; three values are added.
-- Assignment lives in its own table so queries that select tickets.* for customers never carry a staff id.
BEGIN;
ALTER TABLE tickets DROP CONSTRAINT tickets_status_check;
ALTER TABLE tickets ADD CONSTRAINT tickets_status_check CHECK (status IN ('open','assigned','in_progress','pending_customer','waiting_supplier','resolved','closed'));
CREATE TABLE ticket_assignments(ticket_id uuid PRIMARY KEY REFERENCES tickets ON DELETE CASCADE, staff_id uuid NOT NULL REFERENCES users, assigned_by uuid REFERENCES users, assigned_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX ticket_assignments_staff ON ticket_assignments(staff_id);
COMMIT;
