// Warranty and AMC: role-gated staff routes, the free-first-year policy (API and database), customer-safe views, renewal reporting.
import test, { before, after } from 'node:test'; import assert from 'node:assert/strict';
process.env.PAYMENT_WEBHOOK_SECRET = 'test-webhook-secret-0123456789abcdef'; process.env.AUTH_RATE_MAX = '1000';
const { boot, Client } = await import('./helpers.js'); const { pool } = await import('../src/db.js');
let app; before(async () => { app = await boot(); }); after(async () => { await app.close(); });
const A = () => new Client(app.base);
const sku = async () => (await pool.query(`SELECT sku FROM products WHERE kind='product' AND list_price_paise IS NOT NULL ORDER BY sku LIMIT 1`)).rows[0].sku;
const ALL = ['supply', 'installation', 'configuration', 'security', 'support'];
const iso = off => new Date(Date.now() + 330 * 60000 + off * 864e5).toISOString().slice(0, 10);
const SECRET = { claim: 'internal-claim-note-777', visit: 'internal-visit-note-888' }; const HIDDEN = /internal_note|claim_note|performed_by|created_by|user_id|customer_email/i;
const keysOf = (o, a = []) => { if (Array.isArray(o)) o.forEach(x => keysOf(x, a)); else if (o && typeof o === 'object') for (const [k, v] of Object.entries(o)) { a.push(k); keysOf(v, a); } return a; };
async function order(cust, qm, s) {
  const rfq = (await cust.req('POST', '/api/v1/rfqs', { items: [{ sku: s, qty: 1 }], delivery_location: 'Bengaluru', place_of_supply: '29' })).body;
  const q = (await qm.req('POST', `/api/v1/admin/rfqs/${rfq.id}/quotations`, { lines: [{ sku: s, qty: 1, unit_price_paise: 100000 }] })).body; await qm.req('POST', `/api/v1/admin/quotations/${q.id}/send`); await cust.req('POST', `/api/v1/quotations/${q.id}/respond`, { decision: 'accept' });
  return (await pool.query('SELECT id FROM orders WHERE quotation_id=$1', [q.id])).rows[0].id;
}

test('warranty records: role-gated, validated, customer sees own without internal notes', async () => {
  const s = await sku(), cust = A(), other = A(), qm = A(), eng = A(), sales = A(), om = A(); await cust.loginCustomer('wa-c@x.in', 'WA Co'); await other.loginCustomer('wa-o@x.in', 'Other Co'); await qm.loginStaff('wa-q@sri.in', 'quotation_manager'); await eng.loginStaff('wa-e@sri.in', 'support_engineer'); await sales.loginStaff('wa-s@sri.in', 'sales_manager'); await om.loginStaff('wa-m@sri.in', 'order_manager');
  const oid = await order(cust, qm, s), W = '/api/v1/admin/service/warranties', good = { customer_email: 'wa-c@x.in', order_id: oid, sku: s, product_name: 'Managed switch 24-port', serial_number: 'SN-0001', purchase_date: iso(-30), warranty_start: iso(-30), warranty_end: iso(20), manufacturer_info: '3 years limited, return to authorised centre' };
  for (const c of [cust, qm]) { assert.equal((await c.req('GET', W)).status, 403); assert.equal((await c.req('POST', W, good)).status, 403); } assert.equal((await A().req('GET', W)).status, 401);
  for (const c of [sales, om]) { assert.equal((await c.req('GET', W)).status, 200); assert.equal((await c.req('POST', W, good)).status, 403); } // read-only roles
  const bad = [{ ...good, warranty_end: iso(-60) }, { ...good, customer_email: undefined, order_id: undefined }, { ...good, customer_email: 'nobody@x.in' }, { ...good, customer_email: 'wa-o@x.in' }, { ...good, order_id: '00000000-0000-0000-0000-000000000000' }, { ...good, surprise: 1 }, { ...good, product_name: '' }, { ...good, warranty_start: '2026-02-31x' }];
  for (const b of bad) assert.equal((await eng.req('POST', W, b)).status, 400, JSON.stringify(b).slice(0, 80));
  const c1 = await eng.req('POST', W, good); assert.equal(c1.status, 201); const id = c1.body.id;
  const p = b => eng.req('PATCH', `${W}/${id}`, b); assert.equal((await p({})).status, 400); assert.equal((await p({ claim_status: 'bogus' })).status, 400); assert.equal((await p({ warranty_end: iso(-90) })).status, 400); assert.equal((await sales.req('PATCH', `${W}/${id}`, { claim_status: 'claimed' })).status, 403);
  assert.equal((await p({ claim_status: 'claimed', claim_note: SECRET.claim })).status, 200); assert.equal((await eng.req('PATCH', `${W}/00000000-0000-0000-0000-000000000000`, { claim_note: 'x' })).status, 404);
  const staff = (await eng.req('GET', W)).body.items.find(x => x.id === id); assert.equal(staff.claim_status, 'claimed'); assert.equal(staff.claim_note, SECRET.claim); assert.equal(staff.customer, 'WA Co');
  assert.equal((await eng.req('GET', `${W}?expiring_in=30`)).body.items.some(x => x.id === id), true); assert.equal((await eng.req('GET', `${W}?expiring_in=5`)).body.items.some(x => x.id === id), false); assert.equal((await eng.req('GET', `${W}?expiring_in=x`)).status, 400);
  const mine = await cust.req('GET', '/api/v1/warranties'); assert.equal(mine.status, 200); const w = mine.body.items.find(x => x.id === id); assert.deepEqual([w.product_name, w.serial_number, w.claim_status], ['Managed switch 24-port', 'SN-0001', 'claimed']);
  assert.ok(!JSON.stringify(mine.body).includes(SECRET.claim)); assert.ok(!keysOf(mine.body).some(k => HIDDEN.test(k)), 'no internal keys'); assert.equal((await other.req('GET', '/api/v1/warranties')).body.items.length, 0);
  assert.equal((await pool.query(`SELECT count(*)::int n FROM audit_log WHERE action LIKE 'warranty.%' AND entity_id=$1`, [id])).rows[0].n, 2);
});

test('AMC: free first year only for the end-to-end package on a real order, enforced by API and database', async () => {
  const s = await sku(), cust = A(), qm = A(), eng = A(), sales = A(); await cust.loginCustomer('am-c@x.in', 'AMC Co'); await qm.loginStaff('am-q@sri.in', 'quotation_manager'); await eng.loginStaff('am-e@sri.in', 'support_engineer'); await sales.loginStaff('am-s@sri.in', 'sales_manager');
  const oid = await order(cust, qm, s), oid2 = await order(cust, qm, s), U = '/api/v1/admin/service/amc';
  const free = { customer_email: 'am-c@x.in', order_id: oid, plan: 'free_first_year', services: ALL, start_date: iso(0), end_date: iso(364), scope: 'Quarterly health checks and remote support', exclusions: 'Damage from misuse', installation_details: 'Office, 2 floors' };
  assert.equal((await sales.req('POST', U, free)).status, 403);
  const refuse = async (b, code) => { const r = await eng.req('POST', U, b); assert.equal(r.status, 400, JSON.stringify(b).slice(0, 90)); assert.equal(r.body.error, code); };
  await refuse({ ...free, order_id: undefined }, 'order_required'); await refuse({ ...free, services: ['supply', 'installation'] }, 'not_eligible_for_free_amc'); await refuse({ ...free, services: ALL.slice(1) }, 'not_eligible_for_free_amc'); await refuse({ ...free, end_date: iso(400) }, 'free_amc_max_one_year');
  for (const b of [{ ...free, end_date: iso(-1) }, { ...free, services: ['supply', 'supply'] }, { ...free, services: ['magic'] }, { ...free, plan: 'lifetime' }, { ...free, scope: '' }, { ...free, surprise: 1 }, { ...free, devices: [{ description: '' }] }]) assert.equal((await eng.req('POST', U, b)).status, 400);
  assert.equal((await eng.req('POST', U, { ...free, customer_email: 'nobody@x.in' })).status, 400);
  const ok = await eng.req('POST', U, { ...free, devices: [{ description: 'Access point', sku: s, serial_number: 'AP-1', location: 'Floor 1' }, { description: 'Firewall' }] }); assert.equal(ok.status, 201); assert.match(ok.body.number, /^SRTS-AMC-\d{4}-\d{5}$/); const id = ok.body.id;
  const dup = await eng.req('POST', U, free); assert.equal(dup.status, 409); assert.equal(dup.body.error, 'free_amc_already_recorded');
  // the database refuses a non-qualifying "free" row even if the application were bypassed
  const raw = (over) => pool.query(`INSERT INTO amc_contracts(number,user_id,order_id,plan,services,start_date,end_date,scope) SELECT $1,user_id,$2,'free_first_year',$3,$4,$5,'x' FROM orders WHERE id=$2`, [over.n, over.order, over.services, over.start, over.end]);
  await assert.rejects(() => raw({ n: 'RAW-1', order: oid2, services: ['supply'], start: iso(0), end: iso(300) }), /amc_free_requires_end_to_end/); await assert.rejects(() => raw({ n: 'RAW-2', order: oid2, services: ALL, start: iso(0), end: iso(500) }), /amc_free_requires_end_to_end/);
  await assert.rejects(() => pool.query(`INSERT INTO amc_contracts(number,user_id,plan,services,start_date,end_date,scope) SELECT 'RAW-3',id,'free_first_year',$1,current_date,current_date+30,'x' FROM users WHERE email='am-c@x.in'`, [ALL]), /amc_free_requires_end_to_end/); // no order
  await assert.rejects(() => raw({ n: 'RAW-4', order: oid, services: ALL, start: iso(0), end: iso(300) }), /amc_one_free_per_order/);
  // a cancelled contract frees the order for a corrected record; a paid plan is open to anyone; a cancelled order cannot get a free plan
  assert.equal((await eng.req('PATCH', `${U}/${id}`, { renewal_status: 'cancelled' })).status, 200); assert.equal((await eng.req('POST', U, free)).status, 201);
  const paid = await eng.req('POST', U, { customer_email: 'am-c@x.in', plan: 'paid', services: ['support'], start_date: iso(0), end_date: iso(365), scope: 'Remote support only' }); assert.equal(paid.status, 201);
  await pool.query(`UPDATE orders SET status='cancelled' WHERE id=$1`, [oid2]); assert.equal((await eng.req('POST', U, { ...free, order_id: oid2 })).status, 409);
  assert.equal((await pool.query(`SELECT count(*)::int n FROM audit_log WHERE action='amc.create'`)).rows[0].n >= 3, true);
});

test('AMC detail, devices and visits: staff see everything, the customer sees only their own and no internal data', async () => {
  const s = await sku(), cust = A(), other = A(), qm = A(), eng = A(), om = A(); await cust.loginCustomer('ad-c@x.in', 'AD Co'); await other.loginCustomer('ad-o@x.in', 'AD Other'); await qm.loginStaff('ad-q@sri.in', 'quotation_manager'); await eng.loginStaff('ad-e@sri.in', 'support_engineer'); await om.loginStaff('ad-m@sri.in', 'order_manager');
  const oid = await order(cust, qm, s), U = '/api/v1/admin/service/amc';
  const id = (await eng.req('POST', U, { customer_email: 'ad-c@x.in', order_id: oid, plan: 'free_first_year', services: ALL, start_date: iso(-335), end_date: iso(30), scope: 'Health checks', exclusions: 'Misuse' })).body.id;
  assert.equal((await eng.req('POST', `${U}/${id}/devices`, { description: 'Core switch', serial_number: 'CS-9' })).status, 201); assert.equal((await eng.req('POST', `${U}/${id}/devices`, { description: '' })).status, 400); assert.equal((await om.req('POST', `${U}/${id}/devices`, { description: 'x' })).status, 403);
  const v = await eng.req('POST', `${U}/${id}/visits`, { visit_date: iso(5), summary: 'Firmware review booked', internal_note: SECRET.visit }); assert.equal(v.status, 201); assert.equal((await eng.req('POST', `${U}/${id}/visits`, { visit_date: 'soon' })).status, 400);
  assert.equal((await eng.req('PATCH', `/api/v1/admin/service/visits/${v.body.id}`, { status: 'completed', summary: 'Firmware updated on 3 devices' })).status, 200); assert.equal((await eng.req('PATCH', `/api/v1/admin/service/visits/${v.body.id}`, {})).status, 400); assert.equal((await eng.req('PATCH', '/api/v1/admin/service/visits/00000000-0000-0000-0000-000000000000', { status: 'completed' })).status, 404);
  const st = (await om.req('GET', `${U}/${id}`)).body; assert.equal(st.device_list.length, 1); assert.equal(st.visits[0].internal_note, SECRET.visit); assert.equal(st.visits[0].performed_by, 'ad-e@sri.in'); assert.equal(st.devices, 1);
  const list = await cust.req('GET', '/api/v1/amc'); assert.equal(list.body.items.length, 1); assert.deepEqual([list.body.items[0].plan, list.body.items[0].devices], ['free_first_year', 1]);
  const mine = await cust.req('GET', `/api/v1/amc/${id}`); assert.equal(mine.status, 200); assert.equal(mine.body.visits[0].status, 'completed'); assert.equal(mine.body.visits[0].summary, 'Firmware updated on 3 devices'); assert.equal(mine.body.devices[0].description, 'Core switch');
  for (const body of [list.body, mine.body]) { assert.ok(!JSON.stringify(body).includes(SECRET.visit) && !JSON.stringify(body).includes('ad-e@sri.in')); assert.ok(!keysOf(body).some(k => HIDDEN.test(k)), 'no internal keys: ' + keysOf(body).filter(k => HIDDEN.test(k))); }
  assert.equal((await other.req('GET', `/api/v1/amc/${id}`)).status, 404); assert.equal((await other.req('GET', '/api/v1/amc')).body.items.length, 0); assert.equal((await cust.req('GET', '/api/v1/amc/not-a-uuid')).status, 404); assert.equal((await cust.req('GET', U)).status, 403);
  // renewals: due within 60 days shows in the report and the overview figure; renewed contracts drop out
  const rep = (await om.req('GET', '/api/v1/admin/reports')).body.service; assert.ok(rep.amc_due_60_days.some(x => x.customer === 'AD Co' && x.end_date === iso(30))); assert.ok(rep.amc_active >= 1 && rep.free_first_year_active >= 1);
  assert.ok(Number((await om.req('GET', '/api/v1/admin/stats')).body.amc_due_30d) >= 1); assert.equal((await eng.req('GET', `${U}?expiring_in=45`)).body.items.some(x => x.id === id), true); assert.equal((await eng.req('GET', `${U}?renewal_status=renewed`)).body.items.some(x => x.id === id), false);
  await eng.req('PATCH', `${U}/${id}`, { renewal_status: 'renewed' }); assert.ok(!(await om.req('GET', '/api/v1/admin/reports')).body.service.amc_due_60_days.some(x => x.customer === 'AD Co')); assert.equal((await eng.req('PATCH', `${U}/${id}`, { renewal_status: 'forever' })).status, 400);
});
