-- Rolling back drops the receipt records; stock movements already posted stay (their receipt_id column goes away).
ALTER TABLE stock_movements DROP COLUMN IF EXISTS receipt_id;
DROP TABLE IF EXISTS goods_receipt_lines;
DROP TABLE IF EXISTS goods_receipts;
