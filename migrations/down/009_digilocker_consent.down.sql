-- Consent evidence is lost; export it first.
DROP TABLE IF EXISTS digital_documents;
DROP TABLE IF EXISTS digilocker_links;
DROP TABLE IF EXISTS digilocker_transactions;
DROP TABLE IF EXISTS consent_records;
DROP FUNCTION IF EXISTS consent_records_immutable();
