-- Rollback for 021. Drops warranty and AMC data entirely; export the rows first if they are needed.
BEGIN;
DROP TABLE IF EXISTS amc_visits;
DROP TABLE IF EXISTS amc_devices;
DROP TABLE IF EXISTS amc_contracts;
DROP TABLE IF EXISTS warranty_records;
COMMIT;
