// Quotation revision: customer change requests, revision notes and response timestamps.
import { execFileSync } from 'node:child_process'; import test, { before, after } from 'node:test'; import assert from 'node:assert/strict';
process.env.PAYMENT_WEBHOOK_SECRET = 'test-webhook-secret-0123456789abcdef'; process.env.AUTH_RATE_MAX = '1000';
const { boot, Client } = await import('./helpers.js'); const { pool } = await import('../src/db.js');
let app; before(async () => { app = await boot(); }); after(async () => { await app.close(); });
const A = () => new Client(app.base);
const sku = async () => (await pool.query(`SELECT sku FROM products WHERE kind='product' AND list_price_paise IS NOT NULL ORDER BY sku LIMIT 1`)).rows[0].sku;

test('customer requests changes; staff revise with a change note; the old quotation is superseded', async () => {
  const s = await sku(), cust = A(), mgr = A(), other = A(); await cust.loginCustomer('qr-c@x.in', 'QR Co'); await mgr.loginStaff('qr-m@sri.in', 'quotation_manager'); await other.loginCustomer('qr-o@x.in');
  const rfq = (await cust.req('POST', '/api/v1/rfqs', { items: [{ sku: s, qty: 2 }], delivery_location: 'Bengaluru', place_of_supply: '29' })).body;
  const q1 = (await mgr.req('POST', `/api/v1/admin/rfqs/${rfq.id}/quotations`, { lines: [{ sku: s, qty: 2, unit_price_paise: 100000 }] })).body;
  const respond = (c, id, b) => c.req('POST', `/api/v1/quotations/${id}/respond`, b);
  assert.equal((await mgr.req('POST', `/api/v1/admin/quotations/${q1.id}/send`)).status, 200);
  // validation: a change request needs a note; unknown decisions and extra fields are refused; other customers get 404
  assert.equal((await respond(cust, q1.id, { decision: 'revise' })).status, 400);
  assert.equal((await respond(cust, q1.id, { decision: 'revise', note: 'x' })).status, 400);
  assert.equal((await respond(cust, q1.id, { decision: 'maybe' })).status, 400);
  assert.equal((await respond(other, q1.id, { decision: 'revise', note: 'Please lower the price' })).status, 404);
  const r = await respond(cust, q1.id, { decision: 'revise', note: 'Please add two more access points' }); assert.equal(r.status, 200); assert.equal(r.body.status, 'revision_requested');
  assert.equal((await respond(cust, q1.id, { decision: 'accept' })).status, 404); // no longer open for a decision
  // RFQ status, history, audit and timestamp
  const rf = await mgr.req('GET', `/api/v1/rfqs/${rfq.id}`); assert.equal(rf.body.status, 'revision_requested'); assert.deepEqual(rf.body.history.map(h => h.status), ['submitted', 'quoted', 'revision_requested']);
  assert.equal((await pool.query(`SELECT count(*)::int n FROM audit_log WHERE action='quotation.revise' AND entity_id=$1`, [q1.id])).rows[0].n, 1);
  const list = (await mgr.req('GET', `/api/v1/admin/rfqs/${rfq.id}/quotations`)).body.items; assert.equal(list[0].revision_note, 'Please add two more access points'); assert.ok(list[0].responded_at);
  // staff prepare revision 2 with a change note; the earlier one is superseded; the customer sees the change note
  const q2 = (await mgr.req('POST', `/api/v1/admin/rfqs/${rfq.id}/quotations`, { lines: [{ sku: s, qty: 4, unit_price_paise: 95000 }], change_note: 'Quantity raised to 4; unit price reduced', notes: 'Delivery to the second floor only' })).body;
  assert.match(q2.number, /-R2$/); assert.equal((await pool.query('SELECT status FROM quotations WHERE id=$1', [q1.id])).rows[0].status, 'superseded');
  assert.equal((await mgr.req('POST', `/api/v1/admin/quotations/${q2.id}/send`)).status, 200);
  const view = (await cust.req('GET', `/api/v1/quotations/${q2.id}`)).body; assert.equal(view.change_note, 'Quantity raised to 4; unit price reduced');
  const pdf = await fetch(app.base + `/api/v1/quotations/${q2.id}/pdf`, { headers: { cookie: cust.cookie } }); assert.equal(pdf.status, 200);
  try { const txt = execFileSync('pdftotext', ['-layout', '-', '-'], { input: Buffer.from(await pdf.arrayBuffer()) }).toString(); for (const t of ['V2', 'Quantity raised to 4', 'Delivery to the second floor only', 'Exclusions']) assert.ok(txt.replace(/\s+/g, ' ').includes(t), 'PDF missing: ' + t); } catch (e) { if (e.code !== 'ENOENT') throw e; }
  assert.equal((await mgr.req('POST', `/api/v1/admin/rfqs/${rfq.id}/quotations`, { lines: [{ sku: s, qty: 1, unit_price_paise: 1 }], change_note: 'x'.repeat(501) })).status, 400);
  // accepting stamps the response time and converts the RFQ
  assert.equal((await respond(cust, q2.id, { decision: 'accept' })).status, 200); assert.ok((await pool.query('SELECT responded_at FROM quotations WHERE id=$1', [q2.id])).rows[0].responded_at);
});
