-- Actual supplier dispatch and receipt dates on internal procurement rows, so on-time delivery can be reported from facts. Additive, staff-only (same table as migration 020).
ALTER TABLE order_procurement
  ADD COLUMN IF NOT EXISTS actual_dispatch_date date,
  ADD COLUMN IF NOT EXISTS received_on date;
