// A deliberately non-destructive production repair for storefront/database drift.
// Default is read-only; --apply inserts ONLY genuinely absent seed product SKUs in one transaction.
// Existing rows (including inactive, commercial fields, attachments, histories) are never changed.
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { validate } from './catalogue-validate.js';

const read = name => JSON.parse(fs.readFileSync(new URL('../db/' + name, import.meta.url), 'utf8'));
export function catalogueDrift(products, rows) {
  const have = new Map(rows.map(r => [r.sku, r]));
  const seed = new Set(products.map(p => p.id));
  const missing = [], inactive = [], mismatched = [];
  let matched = 0;
  for (const p of products) {
    const r = have.get(p.id);
    if (!r) missing.push(p);
    else if (r.kind !== 'product' || r.brand !== p.br || r.model !== p.m || r.section !== p.sec) mismatched.push(p.id);
    else if (!r.active) inactive.push(p.id);
    else matched++;
  }
  return { missing, inactive, mismatched, matched, extraActive: rows.filter(r => r.active && r.kind === 'product' && !seed.has(r.sku)).map(r => r.sku) };
}
export async function reconcileMissingProducts(pool, { apply = false, log = console.log } = {}) {
  const catalogue = read('catalogue.json'), legacyMap = read('catalogue-legacy-map.json');
  const errors = validate(catalogue, legacyMap);
  if (errors.length) throw Error('Invalid catalogue: ' + errors.join('; '));
  const c = await pool.connect();
  try {
    await c.query(apply ? 'BEGIN' : 'BEGIN READ ONLY');
    const rows = (await c.query('SELECT sku,kind,brand,model,section,active FROM products')).rows;
    const report = catalogueDrift(catalogue.P, rows);
    let inserted = 0;
    if (apply) {
      for (const p of report.missing) {
        const price = p.p == null || p.p === 0 ? null : Math.round(p.p * 100);
        const r = await c.query(`INSERT INTO products(sku,kind,section,brand,model,name,description,hsn_sac,gst_bps,list_price_paise,price_type,availability,warranty,active)
          VALUES($1,'product',$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,true)
          ON CONFLICT(sku) DO NOTHING`, [p.id,p.sec,p.br,p.m,p.n,p.d,p.hsn,Math.round(p.gst*10000),price,price===null?'quote_required':'indicative',p.av,p.w]);
        inserted += r.rowCount;
      }
    }
    await c.query(apply ? 'COMMIT' : 'ROLLBACK');
    const summary = { expected: catalogue.P.length, matchedBefore: report.matched, missingBefore: report.missing.length, inserted, inactive: report.inactive, identityConflicts: report.mismatched, extraActive: report.extraActive, missingSkus: report.missing.map(p => p.id) };
    log(JSON.stringify(summary, null, 2));
    log(apply ? 'APPLIED: inserted missing records only; existing rows untouched.' : 'READ-ONLY: no changes. Re-run with --apply to insert the missing records only.');
    return summary;
  } catch (e) { await c.query('ROLLBACK').catch(() => {}); throw e; }
  finally { c.release(); }
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { pool } = await import('../src/db.js');
  try { await reconcileMissingProducts(pool, { apply: process.argv.includes('--apply') }); }
  catch (err) { console.error(err.message); process.exitCode = 1; }
  finally { await pool.end(); }
}
