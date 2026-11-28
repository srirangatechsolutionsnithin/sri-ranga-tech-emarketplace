// Support ticket workflow: new statuses, assignment, customer replies, and no staff data in customer responses.
import test, { before, after } from 'node:test'; import assert from 'node:assert/strict';
process.env.PAYMENT_WEBHOOK_SECRET = 'test-webhook-secret-0123456789abcdef'; process.env.AUTH_RATE_MAX = '1000';
const { boot, Client } = await import('./helpers.js'); const { pool } = await import('../src/db.js');
let app; before(async () => { app = await boot(); }); after(async () => { await app.close(); });
const A = () => new Client(app.base); const keysOf = (o, a = []) => { if (Array.isArray(o)) o.forEach(x => keysOf(x, a)); else if (o && typeof o === 'object') for (const [k, v] of Object.entries(o)) { a.push(k); keysOf(v, a); } return a; };
const status = async id => (await pool.query('SELECT status FROM tickets WHERE id=$1', [id])).rows[0].status;

test('statuses, assignment and customer replies', async () => {
  const cust = A(), other = A(), eng = A(), eng2 = A(), sales = A(), qm = A(); await cust.loginCustomer('tw-c@x.in', 'TW Co'); await other.loginCustomer('tw-o@x.in', 'TW Other'); await eng.loginStaff('tw-e@sri.in', 'support_engineer'); await eng2.loginStaff('tw-e2@sri.in', 'support_engineer'); await sales.loginStaff('tw-s@sri.in', 'sales_manager'); await qm.loginStaff('tw-q@sri.in', 'quotation_manager');
  const id = (await cust.req('POST', '/api/v1/tickets', { subject: 'Switch not powering on', body: 'Port LEDs are dark' })).body.id, T = `/api/v1/admin/tickets/${id}`, me = (await pool.query(`SELECT id FROM users WHERE email='tw-e@sri.in'`)).rows[0].id, me2 = (await pool.query(`SELECT id FROM users WHERE email='tw-e2@sri.in'`)).rows[0].id;
  assert.equal(await status(id), 'open');
  // permissions and validation
  for (const c of [cust, sales, qm]) assert.equal((await c.req('PATCH', T, { status: 'in_progress' })).status, 403); assert.equal((await A().req('PATCH', T, { status: 'in_progress' })).status, 401);
  for (const b of [{}, { status: 'bogus' }, { assigned_to: 'nope' }, { surprise: 1 }]) assert.equal((await eng.req('PATCH', T, b)).status, 400, JSON.stringify(b));
  assert.equal((await eng.req('PATCH', `/api/v1/admin/tickets/00000000-0000-0000-0000-000000000000`, { status: 'closed' })).status, 404);
  // assignee must be active staff who can work tickets: not a customer, not a read-only role, not an unknown id
  const custId = (await pool.query(`SELECT id FROM users WHERE email='tw-c@x.in'`)).rows[0].id, salesId = (await pool.query(`SELECT id FROM users WHERE email='tw-s@sri.in'`)).rows[0].id;
  for (const bad of [custId, salesId, '00000000-0000-0000-0000-000000000000']) { const r = await eng.req('PATCH', T, { assigned_to: bad }); assert.equal(r.status, 400); assert.equal(r.body.error, 'invalid_assignee'); }
  await pool.query(`UPDATE users SET is_active=false WHERE id=$1`, [me2]); assert.equal((await eng.req('PATCH', T, { assigned_to: me2 })).status, 400); await pool.query(`UPDATE users SET is_active=true WHERE id=$1`, [me2]);
  // assigning a fresh ticket moves it to Assigned; a later reassignment keeps the status
  assert.equal((await eng.req('PATCH', T, { assigned_to: me })).status, 200); assert.equal(await status(id), 'assigned');
  assert.equal((await eng.req('PATCH', T, { status: 'in_progress' })).status, 200); assert.equal((await eng.req('PATCH', T, { assigned_to: me2 })).status, 200); assert.equal(await status(id), 'in_progress');
  const staffView = (await sales.req('GET', `/api/v1/tickets/${id}`)).body; assert.equal(staffView.assigned_to.email, 'tw-e2@sri.in');
  const list = (await sales.req('GET', '/api/v1/admin/tickets')).body.items.find(x => x.id === id); assert.equal(list.assigned_email, 'tw-e2@sri.in');
  assert.equal((await sales.req('GET', '/api/v1/admin/tickets?assigned=none')).body.items.some(x => x.id === id), false); assert.equal((await eng2.req('GET', '/api/v1/admin/tickets?assigned=me')).body.items.some(x => x.id === id), true); assert.equal((await eng.req('GET', '/api/v1/admin/tickets?assigned=me')).body.items.some(x => x.id === id), false);
  assert.equal((await sales.req('GET', '/api/v1/admin/tickets?status=in_progress')).body.items.some(x => x.id === id), true); assert.equal((await sales.req('GET', '/api/v1/admin/tickets?status=closed')).body.items.some(x => x.id === id), false); assert.equal((await sales.req('GET', '/api/v1/admin/tickets?status=zzz')).status, 400);
  assert.deepEqual((await sales.req('GET', '/api/v1/admin/ticket-assignees')).body.items.map(x => x.email).sort(), (await pool.query(`SELECT email FROM users WHERE role IN ('support_engineer','super_admin') AND is_active ORDER BY email`)).rows.map(x => x.email)); assert.equal((await cust.req('GET', '/api/v1/admin/ticket-assignees')).status, 403);
  // customer replies keep work in progress; they only reopen tickets that were waiting or resolved
  assert.equal((await cust.req('POST', `/api/v1/tickets/${id}/messages`, { body: 'Any update?' })).status, 201); assert.equal(await status(id), 'in_progress');
  for (const s of ['waiting_supplier']) { await eng.req('PATCH', T, { status: s }); await cust.req('POST', `/api/v1/tickets/${id}/messages`, { body: 'ping' }); assert.equal(await status(id), s); }
  await eng.req('PATCH', T, { status: 'pending_customer' }); await cust.req('POST', `/api/v1/tickets/${id}/messages`, { body: 'Here are the photos' }); assert.equal(await status(id), 'open');
  await eng.req('PATCH', T, { status: 'resolved' }); await cust.req('POST', `/api/v1/tickets/${id}/messages`, { body: 'Still failing' }); assert.equal(await status(id), 'open');
  // staff reply still means "waiting for customer" (unchanged behaviour)
  await eng.req('POST', `/api/v1/tickets/${id}/messages`, { body: 'Please send a photo' }); assert.equal(await status(id), 'pending_customer');
  // customers see the status but never who it is assigned to; nobody else can read the ticket
  const mine = await cust.req('GET', `/api/v1/tickets/${id}`), mineList = await cust.req('GET', '/api/v1/tickets');
  for (const body of [mine.body, mineList.body]) { assert.ok(!keysOf(body).some(k => /assigned|staff_id/i.test(k.replace(/^staff$/, ''))), 'no assignment keys: ' + keysOf(body)); assert.ok(!JSON.stringify(body).includes('tw-e2@sri.in') && !JSON.stringify(body).includes(me2)); }
  const exp = JSON.stringify((await cust.req('GET', '/api/v1/me/export')).body); assert.ok(!exp.includes(me2) && !exp.includes('tw-e2@sri.in')); assert.equal((await other.req('GET', `/api/v1/tickets/${id}`)).status, 404);
  // unassign, and a closed ticket cannot be re-opened by staff patching
  assert.equal((await eng.req('PATCH', T, { assigned_to: null })).status, 200); assert.equal((await sales.req('GET', `/api/v1/tickets/${id}`)).body.assigned_to, null);
  assert.equal((await eng.req('PATCH', T, { status: 'closed' })).status, 200); assert.equal((await eng.req('PATCH', T, { status: 'open' })).status, 409); assert.equal(await status(id), 'closed');
  assert.ok((await pool.query(`SELECT count(*)::int n FROM audit_log WHERE action='ticket.update' AND entity_id=$1`, [id])).rows[0].n >= 8);
});
