// Price classification and verification date: DB consistency, admin API rules, public API fields, filters and sorting.
import test, { before, after } from 'node:test'; import assert from 'node:assert/strict';
process.env.PAYMENT_WEBHOOK_SECRET = 'test-webhook-secret-0123456789abcdef'; process.env.AUTH_RATE_MAX = '1000';
const { boot, Client } = await import('./helpers.js'); const { pool } = await import('../src/db.js');
let app; before(async () => { app = await boot(); }); after(async () => { await app.close(); });
const A = () => new Client(app.base);
const row = async s => (await pool.query('SELECT list_price_paise,price_type,price_verified_on::text v FROM products WHERE sku=$1', [s])).rows[0];
const mkp = (sku, price) => pool.query(`INSERT INTO products(sku,kind,name,gst_bps,list_price_paise) VALUES($1,'product',$2,1800,$3)`, [sku, 'PC product ' + sku, price]);

test('database keeps price_type consistent with the price for every writer', async () => {
  await mkp('PC-A', 125000); await mkp('PC-B', null); assert.equal((await row('PC-A')).price_type, 'indicative'); assert.equal((await row('PC-B')).price_type, 'quote_required');
  await pool.query(`UPDATE products SET list_price_paise=NULL WHERE sku='PC-A'`); assert.equal((await row('PC-A')).price_type, 'quote_required');
  await pool.query(`UPDATE products SET price_type='contact_availability' WHERE sku='PC-A'`); assert.equal((await row('PC-A')).price_type, 'contact_availability'); await pool.query(`UPDATE products SET list_price_paise=NULL WHERE sku='PC-A'`); assert.equal((await row('PC-A')).price_type, 'contact_availability'); // clearing the price keeps the chosen type
  await pool.query(`UPDATE products SET list_price_paise=99900 WHERE sku='PC-A'`); assert.equal((await row('PC-A')).price_type, 'indicative'); // any writer that sets a price gets an indicative price
  await assert.rejects(() => pool.query(`ALTER TABLE products DISABLE TRIGGER products_price_type; UPDATE products SET price_type='indicative', list_price_paise=NULL WHERE sku='PC-B'`), /products_price_type_matches_price/); await pool.query('ALTER TABLE products ENABLE TRIGGER products_price_type').catch(() => {}); // the CHECK backs up the trigger
  assert.equal((await pool.query(`SELECT count(*)::int n FROM products WHERE (price_type='indicative') <> (list_price_paise IS NOT NULL)`)).rows[0].n, 0);
});

test('admin API: type and verification date rules, roles, audit', async () => {
  const pm = A(), qm = A(), cust = A(); await pm.loginStaff('pc-p@sri.in', 'product_manager'); await qm.loginStaff('pc-q@sri.in', 'quotation_manager'); await cust.loginCustomer('pc-c@x.in', 'PC Co'); await mkp('PC-C', 50000);
  const put = (c, b, sku = 'PC-C') => c.req('PUT', `/api/v1/admin/products/${sku}`, b);
  for (const c of [qm, cust]) assert.equal((await put(c, { price_verified_on: '2026-11-01' })).status, 403); assert.equal((await put(A(), {})).status, 401);
  for (const b of [{ price_type: 'bogus' }, { price_verified_on: '2026-13-45' }, { price_verified_on: 'yesterday' }, { surprise: 1 }]) assert.equal((await put(pm, b)).status, 400, JSON.stringify(b));
  assert.equal((await put(pm, { price_verified_on: '2026-11-20' })).status, 200); assert.deepEqual([(await row('PC-C')).price_type, (await row('PC-C')).v], ['indicative', '2026-11-20']);
  let r = await put(pm, { price_type: 'quote_required' }); assert.equal(r.status, 400); assert.equal(r.body.error, 'price_not_allowed'); assert.equal(Number((await row('PC-C')).list_price_paise), 50000); // a price is never dropped silently
  r = await put(pm, { price_type: 'contact_availability', list_price_paise: 40000 }); assert.equal(r.status, 400); assert.equal(r.body.error, 'price_not_allowed');
  assert.equal((await put(pm, { price_type: 'contact_availability', list_price_paise: null })).status, 200); assert.deepEqual([(await row('PC-C')).list_price_paise, (await row('PC-C')).price_type], [null, 'contact_availability']);
  r = await put(pm, { price_type: 'indicative' }); assert.equal(r.status, 400); assert.equal(r.body.error, 'price_required');
  assert.equal((await put(pm, { price_type: 'indicative', list_price_paise: 61000 })).status, 200); assert.equal((await row('PC-C')).price_type, 'indicative');
  assert.equal((await put(pm, { price_verified_on: null })).status, 200); assert.equal((await row('PC-C')).v, null); assert.equal((await put(pm, { list_price_paise: null })).status, 200); assert.equal((await row('PC-C')).price_type, 'quote_required'); // old client: "quote only" by clearing the price
  assert.equal((await put(pm, { price_type: 'indicative' }, 'NOPE-SKU')).status, 404);
  assert.ok((await pool.query(`SELECT count(*)::int n FROM audit_log WHERE action='product.update' AND entity_id='PC-C'`)).rows[0].n >= 5);
});

test('public catalogue: new fields, no internal data, price filters and sorting', async () => {
  const c = A(); for (const [s, p] of [['PC-F1', 10000], ['PC-F2', 30000], ['PC-F3', 20000], ['PC-F4', null]]) await mkp(s, p); await pool.query(`UPDATE products SET price_verified_on='2026-11-10' WHERE sku='PC-F1'`); await pool.query(`UPDATE products SET price_type='contact_availability' WHERE sku='PC-F4'`);
  const get = async qs => { const r = await c.req('GET', '/api/v1/catalogue?q=PC product PC-F&' + qs); assert.equal(r.status, 200, qs); return r.body.items.map(x => x.sku).filter(s => s.startsWith('PC-F')); };
  const all = (await c.req('GET', '/api/v1/catalogue?q=PC-F1')).body.items[0]; assert.equal(all.price_type, 'indicative'); assert.equal(all.price_verified_on, '2026-11-10'); assert.equal(all.quote_only, false); assert.equal((await c.req('GET', '/api/v1/catalogue/PC-F4')).body.price_type, 'contact_availability'); assert.equal((await c.req('GET', '/api/v1/catalogue/PC-F4')).body.quote_only, true);
  assert.deepEqual(await get('sort=price_asc'), ['PC-F1', 'PC-F3', 'PC-F2', 'PC-F4']); assert.deepEqual(await get('sort=price_desc'), ['PC-F2', 'PC-F3', 'PC-F1', 'PC-F4']); assert.deepEqual(await get('sort=name'), ['PC-F1', 'PC-F2', 'PC-F3', 'PC-F4']);
  assert.deepEqual((await get('price_min=15000&sort=price_asc')), ['PC-F3', 'PC-F2']); assert.deepEqual(await get('price_max=20000&sort=price_asc'), ['PC-F1', 'PC-F3']); assert.deepEqual(await get('price_min=10000&price_max=20000&sort=price_asc'), ['PC-F1', 'PC-F3']);
  assert.deepEqual(await get('price_type=contact_availability'), ['PC-F4']); assert.deepEqual((await get('price_type=quote_required')), []);
  for (const bad of ['sort=cheapest', 'price_min=-1', 'price_min=abc', 'price_type=free']) assert.equal((await c.req('GET', '/api/v1/catalogue?' + bad)).status, 400, bad);
  assert.equal((await c.req('GET', '/api/v1/catalogue?q=swtich')).status, 200); // existing typo search still works with the new parameters absent
  const keys = [...new Set((await c.req('GET', '/api/v1/catalogue?limit=50')).body.items.flatMap(x => Object.keys(x)))]; assert.ok(!keys.some(k => /purchase|cost|margin|vendor|supplier/i.test(k)), 'no internal fields: ' + keys);
});
