// Website quote / audit requests are also emailed to the business through the outbox (SMTP), with the visitor as Reply-To. Formspree is unchanged.
import test, { before, after } from 'node:test'; import assert from 'node:assert/strict';
process.env.PAYMENT_WEBHOOK_SECRET = 'test-webhook-secret-0123456789abcdef'; process.env.AUTH_RATE_MAX = '100000';
const { boot } = await import('./helpers.js'); const { pool } = await import('../src/db.js'); const { config } = await import('../src/config.js'); const { renderEmail } = await import('../src/mailTemplate.js');
let app; before(async () => { app = await boot(); }); after(async () => { await app.close(); });
const post = (b, h = {}) => fetch(app.base + '/api/v1/public/enquiry', { method: 'POST', headers: { 'content-type': 'application/json', ...h }, body: JSON.stringify(b) });
const rows = async who => (await pool.query(`SELECT * FROM outbox WHERE reply_to=$1 ORDER BY id`, [who])).rows;
const Q = { type: 'quote', name: 'Asha Rao', organisation: 'Rao Textiles', phone: '+91 98450 00000', email: 'asha@raotextiles.in', gstin: '29ABCDE1234F1Z5', delivery: 'Peenya, Bengaluru', notes: 'Line one\nLine two', installation: 'yes', place_of_supply: 'Karnataka', items: '2 x Switch (SRTS-SW-1)\n1 x Firewall (SRTS-FW-1)' };

test('a quote request is queued to the business mailbox with Reply-To = the visitor, no sign-in needed', async () => {
  const r = await post(Q); assert.equal(r.status, 202); assert.deepEqual(await r.json(), { ok: true });
  const [m] = await rows('asha@raotextiles.in'); assert.equal(m.to_email, config.supportEmail); assert.equal(m.subject, 'New website quote request: Asha Rao');
  for (const t of ['Name: Asha Rao', 'Organisation: Rao Textiles', 'Phone: +91 98450 00000', 'Email: asha@raotextiles.in', 'GSTIN: 29ABCDE1234F1Z5', 'Notes: Line one / Line two', 'Installation requested: Yes', 'Item 1: 2 x Switch (SRTS-SW-1)', 'Item 2: 1 x Firewall (SRTS-FW-1)']) assert.ok(m.body.includes(t), t);
  assert.equal(m.inbox, false, 'never shows in a customer inbox');
  const e = renderEmail(m); assert.ok(e.html.includes('WEBSITE ENQUIRY') && e.html.includes('>Organisation<') && e.html.includes('Rao Textiles'));
});
test('an audit request uses its own labels', async () => {
  assert.equal((await post({ type: 'audit', name: 'Bala', business: 'Bala Clinic', phone: '9845012345', email: 'bala@clinic.in', location: 'Jayanagar', users: '25', preferred: 'Weekday mornings' })).status, 202);
  const [m] = await rows('bala@clinic.in'); assert.equal(m.subject, 'New website audit request: Bala'); assert.ok(m.body.includes('Business: Bala Clinic') && m.body.includes('Location: Jayanagar') && m.body.includes('Preferred time: Weekday mornings'));
});
test('bad input is rejected and nothing is queued; unknown fields are refused', async () => {
  for (const b of [{ ...Q, email: 'not-an-email' }, { ...Q, name: '' }, { ...Q, type: 'other' }, { ...Q, extra: 1 }, { ...Q, notes: 'x'.repeat(2001) }, {}]) assert.equal((await post({ ...b })).status, 400, JSON.stringify(b).slice(0, 60));
  assert.equal((await rows('asha@raotextiles.in')).length, 1);
});
test('the honeypot field looks like success but queues nothing; subject lines cannot be forged with line breaks', async () => {
  assert.equal((await post({ ...Q, email: 'bot@x.in', website: 'http://spam' })).status, 202); assert.equal((await rows('bot@x.in')).length, 0);
  await post({ ...Q, email: 'inj@x.in', name: 'Eve\r\nBcc: victim@x.in' }); const [m] = await rows('inj@x.in'); assert.ok(!/[\r\n]/.test(m.subject) && m.subject.length < 120);
});
test('the visitor-supplied text is escaped in the rendered email', async () => {
  await post({ ...Q, email: 'xss@x.in', name: '<script>alert(1)</script>', notes: '<img src=x onerror=1>' }); const [m] = await rows('xss@x.in'); const h = renderEmail(m).html;
  assert.ok(!h.includes('<script>alert') && !h.includes('<img src=x'));
});
