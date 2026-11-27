DROP TABLE IF EXISTS vendor_products;
-- CASCADE removes only the foreign key that later tables (order_procurement, migration 020) hold on vendors; their own rows and tables are kept.
DROP TABLE IF EXISTS vendors CASCADE;
