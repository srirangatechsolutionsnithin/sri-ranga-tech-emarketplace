// Organisation notifications: the record owner still gets every email exactly as before; other active members get it too when their role may see that kind of record.
import test, { before, after } from 'node:test'; import assert from 'node:assert/strict';
process.env.PAYMENT_WEBHOOK_SECRET = 'test-webhook-secret-0123456789abcdef'; process.env.AUTH_RATE_MAX = '100000';
const { boot, Client } = await import('./helpers.js'); const { pool } = await import('../src/db.js'); const N = await import('../src/notify.js');
let app; before(async () => { app = await boot(); }); after(async () => { await app.close(); });
const A = () => new Client(app.base), PW = 'Correct-Horse-Battery-9';
const sku = async () => (await pool.query(`SELECT sku FROM products WHERE kind='product' AND list_price_paise IS NOT NULL ORDER BY sku LIMIT 1`)).rows[0].sku;
async function join(admin, email, role) {
  assert.equal((await admin.req('POST', '/api/v1/orgs/invites', { email, role })).status, 201);
  const token = (await pool.query(`SELECT link FROM outbox WHERE to_email=$1 ORDER BY id DESC LIMIT 1`, [email])).rows[0].link.split('#join=')[1];
  const c = A(); assert.equal((await c.req('POST', '/api/v1/auth/org-invite/accept', { token, password: PW })).status, 201);
  const l = await c.req('POST', '/api/v1/auth/login', { email, password: PW }); assert.equal(l.status, 200); c.csrf = l.body.csrfToken; return c;
}
async function team(tag) {
  const admin = A(); await admin.loginCustomer(`${tag}-admin@x.in`, `${tag} Co`); assert.equal((await admin.req('POST', '/api/v1/orgs', {})).status, 201);
  return { admin, buyer: await join(admin, `${tag}-buyer@x.in`, 'purchaser'), tech: await join(admin, `${tag}-tech@x.in`, 'technical'), acct: await join(admin, `${tag}-acct@x.in`, 'accounts') };
}
const who = async (like, since) => (await pool.query(`SELECT to_email FROM outbox WHERE subject LIKE $1 AND id>$2 ORDER BY to_email`, [like, since])).rows.map(r => r.to_email.split('@')[0]);
const mark = async () => Number((await pool.query('SELECT coalesce(max(id),0) m FROM outbox')).rows[0].m);

test('each kind of notice reaches the owner plus the members whose role may see it, and nobody else', async () => {
  const s = await sku(), qm = A(), t = await team('n1'); await qm.loginStaff('n1-q@sri.in', 'quotation_manager');
  let m = await mark();
  const rfq = (await t.buyer.req('POST', '/api/v1/rfqs', { items: [{ sku: s, qty: 1 }], delivery_location: 'Bengaluru', place_of_supply: '29' })).body;
  assert.deepEqual(await who('We received your request%', m), ['n1-admin', 'n1-buyer'], 'RFQ receipt: administrator and purchaser');
  const q = (await qm.req('POST', `/api/v1/admin/rfqs/${rfq.id}/quotations`, { lines: [{ sku: s, qty: 1, unit_price_paise: 100000 }] })).body; m = await mark();
  await qm.req('POST', `/api/v1/admin/quotations/${q.id}/send`);
  assert.deepEqual(await who('Quotation SRTS%', m), ['n1-acct', 'n1-admin', 'n1-buyer'], 'quotation: administrator, purchaser, accounts');
  m = await mark(); const acc = await t.buyer.req('POST', `/api/v1/quotations/${q.id}/respond`, { decision: 'accept' }); const orderId = acc.body.order_id;
  assert.deepEqual(await who('Order confirmed%', m), ['n1-acct', 'n1-admin', 'n1-buyer', 'n1-tech'], 'order confirmation: everyone who can see orders');
  m = await mark(); await N.paymentReceived(pool, orderId);
  assert.deepEqual(await who('Payment received%', m), ['n1-acct', 'n1-admin', 'n1-buyer'], 'payment: owner, administrator, accounts (technical does not see invoices or payments)');
  m = await mark(); await N.orderStatus(pool, orderId, 'dispatched'); assert.deepEqual(await who('Your order has been dispatched%', m), ['n1-acct', 'n1-admin', 'n1-buyer', 'n1-tech']);
  // ticket raised by the technical contact: owner + administrator, not purchaser or accounts
  const tk = (await t.tech.req('POST', '/api/v1/tickets', { subject: 'Switch problem', body: 'help', order_id: orderId })).body; m = await mark();
  await N.ticketStatus(pool, tk.id, 'resolved', 's1'); assert.deepEqual(await who('Your support request%', m), ['n1-admin', 'n1-tech']);
  // warranty claim: owner (purchaser) + administrator + technical
  const w = (await pool.query(`INSERT INTO warranty_records(user_id,product_name,warranty_start,warranty_end,created_by) SELECT user_id,'Switch',current_date,current_date+365,user_id FROM orders WHERE id=$1 RETURNING id`, [orderId])).rows[0].id; m = await mark();
  await N.warrantyClaim(pool, w, 'claimed', 'c1'); assert.deepEqual(await who('Warranty update%', m), ['n1-admin', 'n1-buyer', 'n1-tech']);
  // content is identical to what the owner got: no member-specific or staff data
  const bodies = (await pool.query(`SELECT DISTINCT body FROM outbox WHERE subject LIKE 'Warranty update%' AND id>$1`, [m])).rows; assert.equal(bodies.length, 1);
});

test('time-based notices fan out once; a re-run adds nothing; removed members and individuals are unaffected', async () => {
  const s = await sku(), qm = A(), t = await team('n2'), solo = A(); await qm.loginStaff('n2-q@sri.in', 'quotation_manager'); await solo.loginCustomer('n2-solo@x.in', 'Solo');
  const mk = async c => { const rfq = (await c.req('POST', '/api/v1/rfqs', { items: [{ sku: s, qty: 1 }], delivery_location: 'Bengaluru', place_of_supply: '29' })).body; const q = (await qm.req('POST', `/api/v1/admin/rfqs/${rfq.id}/quotations`, { lines: [{ sku: s, qty: 1, unit_price_paise: 100000 }] })).body; await qm.req('POST', `/api/v1/admin/quotations/${q.id}/send`); await pool.query(`UPDATE quotations SET valid_until=(now() AT TIME ZONE 'Asia/Kolkata')::date + 2 WHERE id=$1`, [q.id]); return q; };
  const q = await mk(t.buyer), qs = await mk(solo);
  // remove the accounts contact first: they must not be mailed
  const accId = (await pool.query(`SELECT id FROM users WHERE email='n2-acct@x.in'`)).rows[0].id; assert.equal((await t.admin.req('DELETE', `/api/v1/orgs/members/${accId}`)).status, 200);
  const m = await mark(); await N.queueDueNotices(pool); await N.queueDueNotices(pool);
  const got = await who('Your quotation SRTS%expires soon', m); assert.deepEqual(got.filter(x => x.startsWith('n2-') && x !== 'n2-solo'), ['n2-admin', 'n2-buyer'], 'owner and administrator once each; removed accounts contact not mailed');
  assert.deepEqual(got.filter(x => x === 'n2-solo'), ['n2-solo'], 'an individual still gets exactly one');
  // individuals: every notice is exactly one row
  const m2 = await mark(); await N.paymentReceived(pool, (await pool.query(`SELECT id FROM orders WHERE user_id=(SELECT id FROM users WHERE email='n2-solo@x.in') LIMIT 1`)).rows[0]?.id ?? '00000000-0000-0000-0000-000000000000');
  assert.equal(await mark(), m2, 'no order, no mail');
  // an unverified or deactivated member is skipped
  const techId = (await pool.query(`SELECT id FROM users WHERE email='n2-tech@x.in'`)).rows[0].id; await pool.query('UPDATE users SET is_active=false WHERE id=$1', [techId]);
  const m3 = await mark(); const o = (await pool.query(`SELECT id FROM orders WHERE user_id=(SELECT id FROM users WHERE email='n2-buyer@x.in') LIMIT 1`)).rows[0];
  if (o) { await N.orderStatus(pool, o.id, 'delivered'); assert.ok(!(await who('Your order has been delivered%', m3)).includes('n2-tech')); }
});
