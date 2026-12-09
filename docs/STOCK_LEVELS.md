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

## Stock on open orders and available (added 2026-12-08)

The staff Stock screen now shows, per product, **On open orders** and **Available** (on hand minus on open orders), and flags "Short for orders" when open orders need more than is on hand.

- **Derived, not stored.** Units on orders whose status is pending payment, confirmed, processing or ready for dispatch, taken from the accepted quotation's lines, minus any order that already has a stock *issue* recorded for that product. Nothing can drift, there is no migration, and the payment code is untouched.
- **Release.** Issuing stock with the order selected (new "For order" list in the Issue dialog, backed by `GET /api/v1/admin/stock/:sku/orders`, `procurement:read`) releases that order's commitment. Cancelling an order, or moving it to dispatched or later, releases it too.
- **Still informational.** It never blocks a quotation or an order. Staff only; customers and the public catalogue never see it. Test: `test/stock-committed.test.js`.
- Not done: reservation against partial deliveries (automatic issue on dispatch is below).

## Automatic issue on dispatch (added 2026-12-08)

When an order is moved to **dispatched** (`PATCH /api/v1/admin/orders/:id/status`), each product on it that already has a stock record is issued automatically, in the same transaction, with the note "Issued automatically on dispatch" and an audit entry marked `auto`. A product with fewer units on hand than the order needs is left alone: the dispatch is never blocked and stock never goes below zero; the response lists those SKUs in `stock_not_issued` and the admin screen says so. Products without a stock record are ignored, and a product already issued against that order (by hand) is not issued twice. Test: `test/stock-committed.test.js`.
