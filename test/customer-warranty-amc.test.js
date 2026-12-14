// Customers register their own warranties (unverified until staff verify) and request AMCs (a request is not a contract). Own records only; staff review; free first-year rule untouched.
import test, { before, after } from 'node:test'; import assert from 'node:assert/strict';
process.env.AUTH_RATE_MAX = '100000'; process.env.API_RATE_MAX = '100000';
const { boot, Client } = await import('./helpers.js'); const { pool } = await import('../src/db.js');
let app; before(async () => { app = await boot(); }); after(async () => { await app.close(); });
const A = () => new Client(app.base), P = '/api/v1', iso = off => new Date(Date.now() + 330 * 60000 + off * 864e5).toISOString().slice(0, 10);
const W = { product_name: 'Fortinet FG-60F', serial_number: 'FGT-0001', purchase_date: iso(-30), warranty_start: iso(-30), warranty_end: iso(335), manufacturer_info: 'Maker 1-year' };

test('register, edit and delete a warranty: own, unverified only, validated', async () => {
  const c = A(), o = A(), eng = A(), sales = A(); await c.loginCustomer('cw-c@x.in', 'CW Co'); await o.loginCustomer('cw-o@x.in', 'CW Other'); await eng.loginStaff('cw-e@sri.in', 'support_engineer'); await sales.loginStaff('cw-s@sri.in', 'sales_manager');
  assert.equal((await A().req('POST', `${P}/me/warranties`, W)).status, 401); assert.equal((await eng.req('POST', `${P}/me/warranties`, W)).status, 403, 'staff use the staff routes');
  const bad = [{ ...W, product_name: '' }, { ...W, warranty_end: iso(-90) }, { ...W, warranty_end: '2099-01-01' }, { ...W, surprise: 1 }, { ...W, order_id: '00000000-0000-0000-0000-000000000000' }, { ...W, warranty_start: 'x' }];
  for (const b of bad) assert.equal((await c.req('POST', `${P}/me/warranties`, b)).status, 400, JSON.stringify(b).slice(0, 70));
  const r = await c.req('POST', `${P}/me/warranties`, W); assert.equal(r.status, 201); const id = r.body.id;
  const mine = (await c.req('GET', `${P}/warranties`)).body.items.find(x => x.id === id); assert.deepEqual([mine.source, mine.verified, mine.editable, mine.claim_status], ['customer', false, true, 'none']);
  assert.ok(!(await o.req('GET', `${P}/warranties`)).body.items.some(x => x.id === id), 'another customer never sees it');
  assert.equal((await o.req('PUT', `${P}/me/warranties/${id}`, W)).status, 404); assert.equal((await o.req('DELETE', `${P}/me/warranties/${id}`)).status, 404);
  assert.equal((await c.req('PUT', `${P}/me/warranties/${id}`, { ...W, serial_number: 'FGT-0002' })).status, 200); assert.equal((await c.req('GET', `${P}/warranties`)).body.items.find(x => x.id === id).serial_number, 'FGT-0002');
  const staff = (await eng.req('GET', '/api/v1/admin/service/warranties')).body.items.find(x => x.id === id); assert.deepEqual([staff.source, staff.verified, staff.customer], ['customer', false, 'CW Co'], 'staff see it flagged unverified');
  assert.equal((await sales.req('POST', `${P}/admin/service/warranties/${id}/verify`)).status, 403); assert.equal((await c.req('POST', `${P}/admin/service/warranties/${id}/verify`)).status, 403);
  assert.equal((await eng.req('POST', `${P}/admin/service/warranties/${id}/verify`)).status, 200); assert.equal((await eng.req('POST', `${P}/admin/service/warranties/${id}/verify`)).status, 409);
  const v = (await c.req('GET', `${P}/warranties`)).body.items.find(x => x.id === id); assert.deepEqual([v.verified, v.editable], [true, false]);
  assert.equal((await c.req('PUT', `${P}/me/warranties/${id}`, W)).status, 409); assert.equal((await c.req('DELETE', `${P}/me/warranties/${id}`)).status, 409, 'verified records are locked');
  const id2 = (await c.req('POST', `${P}/me/warranties`, W)).body.id; assert.equal((await c.req('POST', `${P}/warranties/${id2}/claim`, { description: 'Port 3 dead' })).status, 200);
  assert.equal((await c.req('PUT', `${P}/me/warranties/${id2}`, W)).status, 409); assert.equal((await c.req('DELETE', `${P}/me/warranties/${id2}`)).status, 409, 'a record with a claim is locked');
  const id3 = (await c.req('POST', `${P}/me/warranties`, W)).body.id; assert.equal((await c.req('DELETE', `${P}/me/warranties/${id3}`)).status, 204); assert.equal((await c.req('GET', `${P}/warranties`)).body.items.some(x => x.id === id3), false);
  assert.equal((await c.req('PUT', `${P}/me/warranties/not-an-id`, W)).status, 404);
  // a staff-created record stays staff-created and cannot be edited or deleted by the customer
  const sid = (await eng.req('POST', '/api/v1/admin/service/warranties', { customer_email: 'cw-c@x.in', product_name: 'Staff made', warranty_start: iso(-1), warranty_end: iso(300) })).body.id;
  const sm = (await c.req('GET', `${P}/warranties`)).body.items.find(x => x.id === sid); assert.deepEqual([sm.source, sm.verified, sm.editable], ['staff', true, false]); assert.equal((await c.req('PUT', `${P}/me/warranties/${sid}`, W)).status, 404); assert.equal((await c.req('DELETE', `${P}/me/warranties/${sid}`)).status, 404);
  assert.equal((await eng.req('POST', `${P}/admin/service/warranties/${sid}/verify`)).status, 409, 'staff records need no verification');
  assert.ok(Number((await pool.query(`SELECT count(*) n FROM audit_log WHERE action IN ('warranty.register','warranty.register.update','warranty.register.delete','warranty.verify')`)).rows[0].n) >= 5);
});

test('registered warranties are capped per customer', async () => {
  const c = A(); await c.loginCustomer('cw-cap@x.in', 'CW Cap'); const u = (await pool.query(`SELECT id FROM users WHERE email='cw-cap@x.in'`)).rows[0].id;
  await pool.query(`INSERT INTO warranty_records(user_id,source,created_by,product_name,warranty_start,warranty_end) SELECT $1,'customer',$1,'x'||g,current_date,current_date+30 FROM generate_series(1,50) g`, [u]);
  const r = await c.req('POST', `${P}/me/warranties`, W); assert.equal(r.status, 409); assert.equal(r.body.error, 'too_many_records');
});

test('AMC requests: customer asks, staff decide, customer sees only their own and the reply', async () => {
  const c = A(), o = A(), eng = A(), sales = A(); await c.loginCustomer('cr-c@x.in', 'CR Co'); await o.loginCustomer('cr-o@x.in', 'CR Other'); await eng.loginStaff('cr-e@sri.in', 'support_engineer'); await sales.loginStaff('cr-s@sri.in', 'sales_manager');
  const R = { devices: '2 firewalls, 1 core switch, 6 access points', location: 'Whitefield office', preferred_start: iso(10), notes: 'Need quarterly visits' };
  assert.equal((await A().req('POST', `${P}/me/amc-requests`, R)).status, 401); assert.equal((await eng.req('POST', `${P}/me/amc-requests`, R)).status, 403);
  for (const b of [{ ...R, devices: '' }, { ...R, surprise: 1 }, { ...R, order_id: '00000000-0000-0000-0000-000000000000' }, { ...R, plan: 'free_first_year' }, { ...R, preferred_start: 'soon' }]) assert.equal((await c.req('POST', `${P}/me/amc-requests`, b)).status, 400, JSON.stringify(b).slice(0, 60));
  const r = await c.req('POST', `${P}/me/amc-requests`, R); assert.equal(r.status, 201); assert.match(r.body.number, /^SRTS-AMCR-\d{4}-\d{5}$/); const id = r.body.id;
  const notice = (await pool.query(`SELECT * FROM outbox WHERE dedupe_key=$1`, [`amcreq:${id}`])).rows[0]; assert.ok(notice, 'the business mailbox is told'); assert.equal(notice.reply_to, 'cr-c@x.in'); assert.match(notice.body, /not a contract/); assert.match(notice.body, /Whitefield office/);
  const mine = (await c.req('GET', `${P}/me/amc-requests`)).body.items; assert.equal(mine.length, 1); assert.equal(mine[0].status, 'open'); assert.ok(!/handled_by|user_id|customer_email|amc_id/.test(JSON.stringify(mine)), 'no staff or internal fields');
  assert.deepEqual((await o.req('GET', `${P}/me/amc-requests`)).body.items, []); assert.equal((await o.req('POST', `${P}/me/amc-requests/${id}/cancel`)).status, 404);
  const L = `${P}/admin/service/amc-requests`; assert.equal((await c.req('GET', L)).status, 403); assert.equal((await A().req('GET', L)).status, 401);
  const list = await sales.req('GET', L); assert.equal(list.status, 200); const row = list.body.items.find(x => x.id === id); assert.deepEqual([row.customer, row.customer_email, row.status], ['CR Co', 'cr-c@x.in', 'open']);
  assert.equal((await sales.req('PATCH', `${L}/${id}`, { status: 'in_review' })).status, 403, 'read-only roles cannot decide');
  const pa = b => eng.req('PATCH', `${L}/${id}`, b); assert.equal((await pa({ status: 'declined' })).status, 400); assert.equal((await pa({ status: 'converted' })).status, 400); assert.equal((await pa({ status: 'open' })).status, 400); assert.equal((await pa({ status: 'converted', amc_id: '00000000-0000-0000-0000-000000000000' })).status, 400);
  assert.equal((await pa({ status: 'in_review' })).status, 200); assert.equal((await c.req('GET', `${P}/me/amc-requests`)).body.items[0].status, 'in_review');
  // a contract belonging to someone else cannot be linked
  const otherAmc = (await eng.req('POST', '/api/v1/admin/service/amc', { customer_email: 'cr-o@x.in', plan: 'paid', services: ['support'], start_date: iso(0), end_date: iso(364), scope: 'Support visits' })); assert.equal(otherAmc.status, 201, JSON.stringify(otherAmc.body));
  assert.equal((await pa({ status: 'converted', amc_id: otherAmc.body.id })).status, 400);
  const own = (await eng.req('POST', '/api/v1/admin/service/amc', { customer_email: 'cr-c@x.in', plan: 'paid', services: ['support'], start_date: iso(0), end_date: iso(364), scope: 'Support visits' })); assert.equal(own.status, 201);
  assert.equal((await pa({ status: 'converted', amc_id: own.body.id, response: 'Welcome aboard' })).status, 200);
  const done = (await c.req('GET', `${P}/me/amc-requests`)).body.items[0]; assert.deepEqual([done.status, done.response], ['converted', 'Welcome aboard']); assert.ok(done.contract_number);
  const mail = (await pool.query(`SELECT * FROM outbox WHERE to_email='cr-c@x.in' AND dedupe_key=$1`, [`amcreq-status:${id}:converted`])).rows[0]; assert.ok(mail && mail.body.includes(done.contract_number));
  assert.equal((await pa({ status: 'declined', response: 'x' })).status, 409, 'a decided request cannot be changed'); assert.equal((await c.req('POST', `${P}/me/amc-requests/${id}/cancel`)).status, 409);
  const id2 = (await c.req('POST', `${P}/me/amc-requests`, R)).body.id; assert.equal((await c.req('POST', `${P}/me/amc-requests/${id2}/cancel`)).status, 200); assert.equal((await c.req('GET', `${P}/me/amc-requests`)).body.items.find(x => x.id === id2).status, 'cancelled');
  const id3 = (await c.req('POST', `${P}/me/amc-requests`, R)).body.id; assert.equal((await eng.req('PATCH', `${L}/${id3}`, { status: 'declined', response: 'Outside our service area' })).status, 200);
  assert.match((await pool.query(`SELECT body FROM outbox WHERE dedupe_key=$1`, [`amcreq-status:${id3}:declined`])).rows[0].body, /Outside our service area/);
  assert.equal((await eng.req('GET', `${L}?status=declined`)).body.items.every(x => x.status === 'declined'), true); assert.equal((await eng.req('GET', `${L}?status=bogus`)).status, 400);
  assert.equal(Number((await pool.query(`SELECT count(*) n FROM amc_contracts WHERE plan='free_first_year' AND user_id=(SELECT id FROM users WHERE email='cr-c@x.in')`)).rows[0].n), 0, 'a request never creates a free year');
});

test('open AMC requests are capped per customer', async () => {
  const c = A(); await c.loginCustomer('cr-cap@x.in', 'CR Cap'); for (let i = 0; i < 10; i++) assert.equal((await c.req('POST', `${P}/me/amc-requests`, { devices: 'switch ' + i })).status, 201);
  const r = await c.req('POST', `${P}/me/amc-requests`, { devices: 'one more' }); assert.equal(r.status, 409); assert.equal(r.body.error, 'too_many_open_requests');
});
