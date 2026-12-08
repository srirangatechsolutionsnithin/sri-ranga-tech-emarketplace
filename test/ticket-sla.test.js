// Support ticket first-reply targets: 8 h for high priority, 48 h for normal. Derived, staff only.
import test, { before, after } from 'node:test'; import assert from 'node:assert/strict';
process.env.PAYMENT_WEBHOOK_SECRET = 'test-webhook-secret-0123456789abcdef'; process.env.AUTH_RATE_MAX = '100000';
const { boot, Client } = await import('./helpers.js'); const { pool } = await import('../src/db.js');
let app; before(async () => { app = await boot(); }); after(async () => { await app.close(); });
const A = () => new Client(app.base);

test('first-reply target: due, overdue, met and late; staff only', async () => {
  const c = A(), eng = A(), sales = A(); await c.loginCustomer('sla-c@x.in', 'SLA Co'); await eng.loginStaff('sla-e@sri.in', 'support_engineer'); await sales.loginStaff('sla-s@sri.in', 'finance_manager');
  const mk = async subject => (await c.req('POST', '/api/v1/tickets', { subject, body: 'The switch stopped forwarding traffic on two ports.' })); const ids = [];
  for (const s of ['sla one', 'sla two', 'sla three', 'sla four']) { const r = await mk(s); assert.equal(r.status, 201, JSON.stringify(r.body)); ids.push(r.body.id); }
  const row = async id => (await eng.req('GET', '/api/v1/admin/tickets')).body.items.find(t => t.id === id);
  assert.equal((await row(ids[0])).sla, 'due');
  await pool.query(`UPDATE tickets SET created_at=now()-interval '49 hours' WHERE id=$1`, [ids[0]]); assert.equal((await row(ids[0])).sla, 'overdue');
  await pool.query(`UPDATE tickets SET created_at=now()-interval '10 hours' WHERE id=$1`, [ids[1]]); assert.equal((await row(ids[1])).sla, 'due', 'normal priority has 48 h');
  await pool.query(`UPDATE tickets SET priority='high' WHERE id=$1`, [ids[1]]); assert.equal((await row(ids[1])).sla, 'overdue', 'high priority has 8 h');
  assert.ok(Number((await eng.req('GET', '/api/v1/admin/stats')).body.tickets_overdue) >= 2);
  // a staff reply meets the target; a late one is marked late; a customer message does not count
  await c.req('POST', `/api/v1/tickets/${ids[0]}/messages`, { body: 'Any news on this please?' }); assert.equal((await row(ids[0])).sla, 'overdue');
  assert.equal((await eng.req('POST', `/api/v1/tickets/${ids[0]}/messages`, { body: 'We are looking into it.' })).status, 201); assert.equal((await row(ids[0])).sla, 'late');
  assert.equal((await eng.req('POST', `/api/v1/tickets/${ids[2]}/messages`, { body: 'Thanks, on it.' })).status, 201); assert.equal((await row(ids[2])).sla, 'met');
  await pool.query(`UPDATE tickets SET status='closed' WHERE id=$1`, [ids[3]]); assert.equal((await row(ids[3])).sla, 'na');
  assert.equal((await sales.req('GET', '/api/v1/admin/tickets')).status, 403); assert.equal((await c.req('GET', '/api/v1/admin/tickets')).status, 403);
  assert.ok(!/due_at|first_reply_at|"sla"/.test(JSON.stringify((await c.req('GET', '/api/v1/tickets')).body)), 'customers never see the timer');
  assert.ok(!/tickets_overdue/.test(JSON.stringify((await sales.req('GET', '/api/v1/admin/stats')).body)));
});
