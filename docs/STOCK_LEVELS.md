# Stock levels (December 2026)

Staff-only record of stock on hand per catalogue product (kind `product`; services have none). It is for the team's own planning: it is **not** shown to customers and does **not** block quotations or orders, because Sri Ranga quotes and orders against distributor supply.

Rules chosen (change them if your process differs):
- Who: `procurement:read` can view (order manager, finance manager, auditor, super admin); `procurement:write` can change (order manager, super admin). No new permission was added.
- Stock can never go below zero (409 `insufficient_stock`), including under simultaneous requests (the row is locked).
- Every change is a movement: `receipt` (+qty), `issue` (-qty), or `adjustment` (non-zero change with a required reason). Movements are append-only (database trigger) and record the balance after the change and who made it.
- A reorder level per product (0 = no warning). A product is "low" when the level is above 0 and on hand is at or below it.

API (all under `/api/v1/admin`): `GET /stock[?low=1]`, `POST /stock/:sku/movements`, `PATCH /stock/:sku` (reorder level), `GET /stock/:sku/movements` (latest 50). `GET /admin/stats` adds `stock_low` for roles that may read procurement. Audit entries carry the movement id only, never quantities or notes.

Screen: new Stock tab (`admin/stock.js`) with Receive, Issue, Adjust, Reorder level and History, a "Low stock only" filter, and an Overview tile when anything is low.

Migration 036 (down script included): `product_stock`, `stock_movements`.

Not covered: reserving stock when an order is placed, linking receipts to supplier orders automatically, serial numbers or batches, multiple locations, stock valuation.
Tests: `test/stock-levels.test.js`.
