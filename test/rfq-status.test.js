// RFQ tracking: wider status set, audited staff transitions, append-only history, customer-safe timeline.
import test, { before, after } from 'node:test'; import assert from 'node:assert/strict';
process.env.PAYMENT_WEBHOOK_SECRET = 'test-webhook-secret-0123456789abcdef'; process.env.AUTH_RATE_MAX = '1000';
const { boot, Client } = await import('./helpers.js'); const { pool } = await import('../src/db.js');
let app; before(async () => { app = await boot(); }); after(async () => { await app.close(); });
const A = () => new Client(app.base);
const sku = async () => (await pool.query(`SELECT sku FROM products WHERE kind='product' AND list_price_paise IS NOT NULL ORDER BY sku LIMIT 1`)).rows[0].sku;
const newRfq = async (c, s) => (await c.req('POST', '/api/v1/rfqs', { items: [{ sku: s, qty: 2 }], delivery_location: 'Bengaluru office', place_of_supply: '29' })).body;

test('RFQ status flow: staff transitions are validated, audited and recorded; customers see a safe timeline', async () => {
  const s = await sku(), cust = A(), mgr = A(); await cust.loginCustomer('rs-c@x.in', 'RS Co'); await mgr.loginStaff('rs-m@sri.in', 'quotation_manager');
  const rfq = await newRfq(cust, s); assert.match(rfq.number, /^SRTS-RFQ-\d{4}-\d{5}$/); const url = `/api/v1/admin/rfqs/${rfq.id}/status`;
  // validation: unknown status, a system-only target, and a skipped step are all refused
  assert.equal((await mgr.req('PATCH', url, { status: 'nonsense' })).status, 400);
  assert.equal((await mgr.req('PATCH', url, { status: 'converted_to_order' })).status, 400);
  assert.equal((await mgr.req('PATCH', url, { status: 'revision_requested' })).status, 409);
  assert.equal((await mgr.req('PATCH', url, { status: 'under_review', note: 'Checking stock with distributor', extra: 1 })).status, 400); // strict body
  assert.equal((await mgr.req('PATCH', url, { status: 'under_review', note: 'Checking stock with distributor' })).status, 200);
  assert.equal((await mgr.req('PATCH', url, { status: 'distributor_price_pending' })).status, 200);
  // the customer cannot use the staff route
  assert.equal((await cust.req('PATCH', url, { status: 'closed' })).status, 403);
  // staff view carries notes, names and the allowed next steps; the customer view carries neither notes nor staff identities
  const staff = await mgr.req('GET', `/api/v1/rfqs/${rfq.id}`); assert.equal(staff.body.status, 'distributor_price_pending');
  assert.ok(staff.body.next_statuses.includes('quotation_preparation')); assert.ok(staff.body.history.some(h => h.note === 'Checking stock with distributor' && h.by === 'rs-m@sri.in'));
  const mine = await cust.req('GET', `/api/v1/rfqs/${rfq.id}`); assert.equal(mine.status, 200);
  assert.deepEqual(mine.body.history.map(h => h.status), ['submitted', 'under_review', 'distributor_price_pending']);
  assert.ok(!JSON.stringify(mine.body).includes('Checking stock') && !JSON.stringify(mine.body).includes('rs-m@sri.in') && mine.body.next_statuses === undefined);
  // another customer cannot read it
  const other = A(); await other.loginCustomer('rs-o@x.in'); assert.equal((await other.req('GET', `/api/v1/rfqs/${rfq.id}`)).status, 404);
  // audit log and DB-level immutability
  assert.equal((await pool.query(`SELECT count(*)::int n FROM audit_log WHERE action='rfq.status' AND entity_id=$1`, [rfq.id])).rows[0].n, 2);
  await assert.rejects(() => pool.query('UPDATE rfq_status_history SET note=$1 WHERE rfq_id=$2', ['x', rfq.id]), /cannot be changed or deleted/);
  await assert.rejects(() => pool.query('DELETE FROM rfq_status_history WHERE rfq_id=$1', [rfq.id]), /cannot be changed or deleted/);
});

test('quotation, customer reject and customer accept move the RFQ status and are recorded', async () => {
  const s = await sku(), cust = A(), mgr = A(); await cust.loginCustomer('rs-q@x.in', 'RS Q Co'); await mgr.loginStaff('rs-q@sri.in', 'quotation_manager');
  for (const decision of ['reject', 'accept']) {
    const rfq = await newRfq(cust, s);
    const qt = (await mgr.req('POST', `/api/v1/admin/rfqs/${rfq.id}/quotations`, { lines: [{ sku: s, qty: 2, unit_price_paise: 100000 }] })).body;
    assert.equal((await mgr.req('GET', `/api/v1/rfqs/${rfq.id}`)).body.status, 'quoted');
    assert.equal((await mgr.req('POST', `/api/v1/admin/quotations/${qt.id}/send`)).status, 200);
    assert.equal((await cust.req('POST', `/api/v1/quotations/${qt.id}/respond`, { decision })).status, 200);
    const r = (await mgr.req('GET', `/api/v1/rfqs/${rfq.id}`)).body; assert.equal(r.status, decision === 'reject' ? 'rejected' : 'converted_to_order');
    assert.deepEqual(r.history.map(h => h.status), ['submitted', 'quoted', r.status]);
    if (decision === 'accept') assert.equal((await mgr.req('PATCH', `/api/v1/admin/rfqs/${rfq.id}/status`, { status: 'closed' })).status, 409); // converted RFQs are final
    else assert.equal((await mgr.req('PATCH', `/api/v1/admin/rfqs/${rfq.id}/status`, { status: 'quotation_preparation' })).status, 200); // a rejected RFQ can be re-opened for a revision
  }
});

test('sales_manager can read RFQs but not change their status', async () => {
  const s = await sku(), cust = A(), sm = A(); await cust.loginCustomer('rs-s@x.in'); await sm.loginStaff('rs-s@sri.in', 'sales_manager');
  const rfq = await newRfq(cust, s); assert.equal((await sm.req('GET', `/api/v1/rfqs/${rfq.id}`)).body.next_statuses.length, 0);
  assert.equal((await sm.req('PATCH', `/api/v1/admin/rfqs/${rfq.id}/status`, { status: 'under_review' })).status, 403);
});
