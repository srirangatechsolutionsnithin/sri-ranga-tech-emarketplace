// A new quote request is announced to the business mailbox (SUPPORT_EMAIL) as well as confirmed to the customer.
import test, { before, after } from 'node:test'; import assert from 'node:assert/strict';
process.env.PAYMENT_WEBHOOK_SECRET = 'test-webhook-secret-0123456789abcdef'; process.env.AUTH_RATE_MAX = '100000';
const { boot, Client } = await import('./helpers.js'); const { pool } = await import('../src/db.js'); const { config } = await import('../src/config.js'); const { renderEmail } = await import('../src/mailTemplate.js');
let app; before(async () => { app = await boot(); }); after(async () => { await app.close(); });
const sku = async () => (await pool.query(`SELECT sku FROM products WHERE kind='product' AND list_price_paise IS NOT NULL ORDER BY sku LIMIT 1`)).rows[0].sku;

test('submitting a request queues one notice to the business mailbox, with details and an admin link; the customer still gets the receipt', async () => {
  const s = await sku(), c = new Client(app.base); await c.loginCustomer('staffnotice@x.in', 'SN Co');
  const r = (await c.req('POST', '/api/v1/rfqs', { items: [{ sku: s, qty: 3 }], delivery_location: 'Hebbal,\nBengaluru', place_of_supply: '29', installation: true, notes: 'Need it by Friday' })).body; assert.match(r.number, /^SRTS-RFQ-/);
  const to = async who => (await pool.query(`SELECT * FROM outbox WHERE lower(to_email)=lower($1) AND subject LIKE $2`, [who, `%${r.number}%`])).rows;
  const staff = await to(config.supportEmail); assert.equal(staff.length, 1); const m = staff[0];
  assert.equal(m.subject, `New quote request ${r.number} from staffnotice@x.in`); assert.equal(m.inbox, false); assert.ok(m.link.endsWith('/admin/'));
  for (const t of [`Reference: ${r.number}`, 'Customer: staffnotice@x.in', 'Delivery: Hebbal, Bengaluru', 'Installation requested: Yes', 'Notes: Need it by Friday', `Item 1: 3 x `, `(${s})`]) assert.ok(m.body.includes(t), t);
  assert.ok(!/cost|margin|supplier/i.test(m.body), 'nothing internal is added'); assert.ok(renderEmail(m).html.includes(r.number));
  const mine = await to('staffnotice@x.in'); assert.equal(mine.length, 1); assert.match(mine[0].subject, /^We received your request/);
});
