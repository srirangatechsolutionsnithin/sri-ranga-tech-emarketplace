import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { catalogueDrift, reconcileMissingProducts } from '../scripts/catalogue-reconcile-missing.js';
const cat = JSON.parse(fs.readFileSync(new URL('../db/catalogue.json', import.meta.url))).P;
const row = (p, x = {}) => ({ sku: p.id, kind: 'product', brand: p.br, model: p.m, section: p.sec, active: true, ...x });
const makePool = (rows, fail = false) => {
  const queries = [];
  const existing = new Map(rows.map(r => [r.sku, r]));
  let staged;
  const client = {
    async query(sql, params = []) {
      queries.push({ sql, params });
      if (sql.startsWith('BEGIN')) { staged = new Map(existing); return {}; }
      if (sql.startsWith('SELECT')) return { rows: [...staged.values()] };
      if (sql.startsWith('INSERT')) {
        assert.match(sql, /ON CONFLICT\(sku\) DO NOTHING/);
        if (fail) throw Error('insert failure');
        if (staged.has(params[0])) return { rowCount: 0 };
        staged.set(params[0], { sku: params[0], kind: 'product', section: params[1], brand: params[2], model: params[3], active: true });
        return { rowCount: 1 };
      }
      if (sql === 'COMMIT') { existing.clear(); for (const [k,v] of staged) existing.set(k,v); return {}; }
      assert.equal(sql, 'ROLLBACK'); return {};
    }, release() { queries.push({ sql: 'RELEASE' }); }
  };
  return { pool: { connect: async () => client }, queries, existing };
};
const [a,b,c,d] = cat;
const oldRows = [row(a, { active: false }), row(b, { model: 'changed by staff' }), row(c, { list_price_paise: 12345, has_datasheet: true }), { sku:'legacy',kind:'product',active:true }, ...cat.slice(4).map(p => row(p))];
test('audit distinguishes missing, inactive, identity-conflict and legacy rows without writing', async () => {
  const { pool, queries } = makePool(oldRows);
  const report = await reconcileMissingProducts(pool, { log: () => {} });
  assert.equal(report.expected, cat.length); assert.deepEqual(report.missingSkus, [d.id]);
  assert.deepEqual(report.inactive, [a.id]); assert.deepEqual(report.identityConflicts, [b.id]);
  assert.deepEqual(report.extraActive, ['legacy']); assert.equal(report.inserted, 0);
  assert.deepEqual(queries.map(q => q.sql), ['BEGIN READ ONLY','SELECT sku,kind,brand,model,section,active FROM products','ROLLBACK','RELEASE']);
  assert.equal(catalogueDrift(cat, oldRows).matched, cat.length - 3);
});
test('apply adds only the genuinely missing SKU, preserves all existing rows and is idempotent', async () => {
  const { pool, queries, existing } = makePool(oldRows);
  const report = await reconcileMissingProducts(pool, { apply: true, log: () => {} });
  assert.equal(report.inserted, 1);
  const insert = queries.find(q => q.sql.startsWith('INSERT'));
  assert.equal(insert.params[0], d.id);
  assert.equal(insert.params[8], d.p == null ? null : Math.round(d.p*100));
  assert.equal(insert.params[9], d.p == null ? 'quote_required' : 'indicative');
  for (const old of oldRows) assert.deepEqual(existing.get(old.sku), old);
  const next = await reconcileMissingProducts(pool, { apply: true, log: () => {} });
  assert.equal(next.inserted, 0); assert.equal(next.missingBefore, 0);
  assert.equal(queries.filter(q => q.sql.startsWith('INSERT')).length, 1);
});
test('failed write rolls back and releases the database client', async () => {
  const { pool, queries, existing } = makePool(oldRows, true);
  await assert.rejects(reconcileMissingProducts(pool, { apply: true, log: () => {} }), /insert failure/);
  assert.ok(!existing.has(d.id)); assert.equal(queries.at(-2).sql, 'ROLLBACK'); assert.equal(queries.at(-1).sql, 'RELEASE');
});
