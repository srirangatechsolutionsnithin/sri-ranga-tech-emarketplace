-- Rollback for 018. Drops saved quote baskets only (customers' browser copies in sr_cart are unaffected).
BEGIN;
DROP TABLE IF EXISTS user_baskets;
COMMIT;
