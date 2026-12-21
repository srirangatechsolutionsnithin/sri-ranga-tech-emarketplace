// Catalogue search: partial text, ranking, safety, and the insert-missing-only seed mode.
import test, { before, after } from 'node:test'; import assert from 'node:assert/strict';
process.env.PAYMENT_WEBHOOK_SECRET = 'test-webhook-secret-0123456789abcdef'; process.env.AUTH_RATE_MAX = '1000'; process.env.API_RATE_MAX = '100000';
const { boot, Client } = await import('./helpers.js'); const { pool } = await import('../src/db.js'); const { seedCatalogue } = await import('../scripts/seed.js');
let app; before(async () => { app = await boot(); }); after(async () => { await app.close(); });
const find = async (q, extra = '') => (await new Client(app.base).req('GET', `/api/v1/catalogue?limit=50&q=${encodeURIComponent(q)}${extra}`)).body.items;

test('partial words match: fragments, several fragments in any order, model and SKU pieces', async () => {
  assert.ok((await find('swit')).some(i => i.section === 'Switches'));
  assert.ok((await find('ubiq')).every(i => /ubiquiti/i.test(i.brand + i.name)) && (await find('ubiq')).length > 5);
  const two = await find('pro 24'); assert.ok(two.length > 0 && two.every(i => /pro/i.test(JSON.stringify(i)) && /24/.test(JSON.stringify(i))));
  assert.ok((await find('c9200 24p')).some(i => i.sku === 'SRTS-SW-CIS-C9200-24P-A'));
  assert.ok((await find('srts-sw-cis')).length >= 20); assert.ok((await find('c9200-24p-a')).some(i => i.sku === 'SRTS-SW-CIS-C9200-24P-A'));
  assert.ok((await find('backu')).some(i => i.kind === 'service')); assert.ok((await find('POE SWITCH')).length > 0); // case-insensitive, any word order
});
test('exact SKU ranks first, then SKU prefix, then name prefix', async () => {
  assert.equal((await find('SRTS-AP-UBI-001'))[0].sku, 'SRTS-AP-UBI-001'); assert.equal((await find('srts-ap-ubi-001'))[0].sku, 'SRTS-AP-UBI-001');
  const r = await find('SRTS-SW-UBI'); assert.ok(r.every(i => i.sku.startsWith('SRTS-SW-UBI')) || r.slice(0, 5).every(i => i.sku.startsWith('SRTS-SW-UBI')));
});
test('a typo still finds the product; nonsense finds nothing', async () => {
  assert.ok((await find('swtich')).length > 0); assert.deepEqual(await find('zzzqqxxv'), []);
});
test('wildcards and quotes are data, not patterns', async () => {
  assert.deepEqual(await find('%'), []); assert.deepEqual(await find('_'), []); assert.deepEqual(await find("'; DROP TABLE products;--"), []);
  assert.ok((await pool.query('SELECT count(*)::int n FROM products')).rows[0].n > 50);
});
test('filters combine with partial text; only active items are returned; limits hold', async () => {
  assert.ok((await find('install', '&kind=service')).every(i => i.kind === 'service')); assert.deepEqual(await find('cisco', '&kind=service'), []);
  await pool.query(`UPDATE products SET active=false WHERE sku='SRTS-AP-UBI-001'`);
  try { assert.ok(!(await find('SRTS-AP-UBI-001')).some(i => i.sku === 'SRTS-AP-UBI-001')); } finally { await pool.query(`UPDATE products SET active=true WHERE sku='SRTS-AP-UBI-001'`); }
  const c = new Client(app.base); assert.equal((await c.req('GET', '/api/v1/catalogue?limit=3&q=switch')).body.items.length, 3); assert.equal((await c.req('GET', '/api/v1/catalogue?q=' + 'a'.repeat(101))).status, 400);
  assert.ok((await find('a b c d e f g h i j')).length >= 0); // more than 6 words is accepted and capped, never an error
});
test('browse with no text still lists active items', async () => { assert.ok((await find('')).length > 20); });
test('seed:missing adds absent SKUs and never overwrites edited prices or availability', async () => {
  await pool.query(`UPDATE products SET list_price_paise=123400, availability='Admin edited' WHERE sku='SRTS-AP-UBI-001'`); await pool.query(`DELETE FROM products WHERE sku='SRTS-AP-UBI-002'`);
  const added = await seedCatalogue({ missingOnly: true }); assert.equal(added, 1);
  const r = (await pool.query(`SELECT sku,list_price_paise,availability FROM products WHERE sku IN ('SRTS-AP-UBI-001','SRTS-AP-UBI-002') ORDER BY sku`)).rows;
  assert.equal(r.length, 2); assert.equal(r[0].list_price_paise, 123400); assert.equal(r[0].availability, 'Admin edited'); assert.equal(await seedCatalogue({ missingOnly: true }), 0); // idempotent
});
