// Supplier price history: staff-only view built from recorded purchase costs; grouping, ordering, filters, exclusions, access.
import test, { before, after } from 'node:test'; import assert from 'node:assert/strict';
process.env.PAYMENT_WEBHOOK_SECRET = 'test-webhook-secret-0123456789abcdef'; process.env.AUTH_RATE_MAX = '100000'; process.env.API_RATE_MAX = '100000';
const { boot, Client } = await import('./helpers.js'); const { pool } = await import('../src/db.js');
let app; before(async () => { app = await boot(); }); after(async () => { await app.close(); });
const sku = async () => (await pool.query(`SELECT sku FROM products WHERE kind='product' AND list_price_paise IS NOT NULL ORDER BY sku LIMIT 1`)).rows[0].sku;

test('price history groups costs by supplier and supplier SKU, newest first, skipping cancelled and incomplete rows; staff only', async () => {
  const s = await sku(), cust = new Client(app.base), qm = new Client(app.base), om = new Client(app.base), fin = new Client(app.base), sales = new Client(app.base);
  await cust.loginCustomer('sph-c@x.in', 'SPH Co'); await qm.loginStaff('sph-q@sri.in', 'quotation_manager'); await om.loginStaff('sph-o@sri.in', 'order_manager'); await fin.loginStaff('sph-f@sri.in', 'finance_manager'); await sales.loginStaff('sph-s@sri.in', 'sales_manager');
  const rfq = (await cust.req('POST', '/api/v1/rfqs', { items: [{ sku: s, qty: 1 }], delivery_location: 'Bengaluru', place_of_supply: '29' })).body;
  const q = (await qm.req('POST', `/api/v1/admin/rfqs/${rfq.id}/quotations`, { lines: [{ sku: s, qty: 1, unit_price_paise: 100000 }] })).body; await qm.req('POST', `/api/v1/admin/quotations/${q.id}/send`); await cust.req('POST', `/api/v1/quotations/${q.id}/respond`, { decision: 'accept' });
  const oid = (await pool.query('SELECT id FROM orders WHERE quotation_id=$1', [q.id])).rows[0].id, base = `/api/v1/admin/orders/${oid}/procurement`;
  const v1 = (await pool.query(`INSERT INTO vendors(name,kind,status) VALUES('PH Supplier One','vendor','active') RETURNING id`)).rows[0].id, v2 = (await pool.query(`INSERT INTO vendors(name,kind,status) VALUES('PH Supplier Two','distributor','active') RETURNING id`)).rows[0].id;
  const add = async (b, days) => { const r = await om.req('POST', base, b); assert.equal(r.status, 201, JSON.stringify(r.body)); await pool.query(`UPDATE order_procurement SET created_at=now()-($2||' days')::interval WHERE id=$1`, [r.body.id, String(days)]); };
  await add({ vendor_id: v1, supplier_sku: 'PH-SKU-A', purchase_cost_paise: 100000, po_reference: 'PO-1' }, 30); await add({ vendor_id: v1, supplier_sku: 'PH-SKU-A', purchase_cost_paise: 120000, po_reference: 'PO-2' }, 10); await add({ vendor_id: v1, supplier_sku: 'PH-SKU-A', purchase_cost_paise: 90000, po_reference: 'PO-3' }, 5);
  await add({ vendor_id: v1, supplier_sku: 'PH-SKU-A', purchase_cost_paise: 1, status: 'cancelled' }, 1); await add({ vendor_id: v1, supplier_sku: 'PH-SKU-NOCOST' }, 2); await add({ vendor_id: v2, supplier_sku: 'PH-SKU-A', purchase_cost_paise: 150000 }, 3);
  const r = await fin.req('GET', '/api/v1/admin/procurement-price-history?q=PH-SKU'); assert.equal(r.status, 200); const a = r.body.items.find(i => i.vendor_id === v1 && i.supplier_sku === 'PH-SKU-A'), b = r.body.items.find(i => i.vendor_id === v2);
  assert.ok(a && b); assert.equal(a.vendor_name, 'PH Supplier One'); assert.equal(a.count, 3, 'cancelled row not counted'); assert.deepEqual(a.entries.map(e => e.cost_paise), [90000, 120000, 100000], 'newest first');
  assert.equal(a.latest_paise, 90000); assert.equal(a.previous_paise, 120000); assert.equal(a.change_paise, -30000); assert.equal(a.min_paise, 90000); assert.equal(a.max_paise, 120000); assert.equal(b.count, 1); assert.equal(b.change_paise, null);
  assert.ok(!r.body.items.some(i => i.supplier_sku === 'PH-SKU-NOCOST'), 'rows without a cost are left out');
  assert.deepEqual((await fin.req('GET', `/api/v1/admin/procurement-price-history?vendor_id=${v2}`)).body.items.map(i => i.vendor_id), [v2], 'supplier filter');
  assert.equal((await fin.req('GET', '/api/v1/admin/procurement-price-history?q=zzz-none')).body.items.length, 0);
  assert.equal((await fin.req('GET', '/api/v1/admin/procurement-price-history?vendor_id=nope')).status, 400); assert.equal((await fin.req('GET', '/api/v1/admin/procurement-price-history?x=1')).status, 400);
  for (const c of [cust, qm, sales]) assert.equal((await c.req('GET', '/api/v1/admin/procurement-price-history')).status, 403); assert.equal((await new Client(app.base).req('GET', '/api/v1/admin/procurement-price-history')).status, 401);
});

test('the Supplier prices tab shows the history to a finance user', async () => {
  const { JSDOM } = await import('jsdom'); const fin = new Client(app.base); await fin.loginStaff('sphu-f@sri.in', 'finance_manager');
  const html = (await (await fetch(app.base + '/admin/')).text()).replace(/<link[^>]*fonts\.googleapis[^>]*>/, '');
  const dom = new JSDOM(html, { url: app.base + '/admin/', runScripts: 'dangerously', resources: 'usable', pretendToBeVisual: true, beforeParse(w) {
    w.fetch = (u, o = {}) => fetch(new URL(u, app.base), { ...o, headers: { ...(o.headers || {}), cookie: fin.cookie } }); w.scrollTo = () => {}; } });
  try {
    const d = dom.window.document, wait = async fn => { for (let i = 0; i < 240; i++) { const v = fn(); if (v) return v; await new Promise(r => setTimeout(r, 25)); } throw new Error('timeout'); };
    await wait(() => !d.querySelector('#app').hidden); await wait(() => d.querySelector('[data-tab=pricehistory]')); d.querySelector('[data-tab=pricehistory]').click();
    await wait(() => /PH-SKU-A/.test(d.querySelector('#view').textContent)); const t = d.querySelector('#view').textContent;
    for (const x of ['PH Supplier One', '₹900.00', '₹1,200.00', 'down ₹300.00', 'never shown to customers']) assert.ok(t.includes(x), x);
  } finally { dom.window.close(); }
});
