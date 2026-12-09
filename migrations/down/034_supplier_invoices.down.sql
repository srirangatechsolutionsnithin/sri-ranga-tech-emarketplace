-- Rollback: drops supplier invoice records (procurement rows are untouched).
DROP TABLE IF EXISTS supplier_invoices;
