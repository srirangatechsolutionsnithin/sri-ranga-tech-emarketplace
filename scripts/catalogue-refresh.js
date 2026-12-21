// Replaces the live product catalogue with db/catalogue.json (research snapshot 2026-12-21) on an EXISTING database, without losing history.
//   node scripts/catalogue-refresh.js           dry run: does everything inside a transaction, prints the report, rolls back
//   node scripts/catalogue-refresh.js --apply   same, then commits
// Rules (history and manually confirmed data are never destroyed):
//  * Products are upserted by SKU: section, brand, model, name, details, HSN, GST, availability and warranty come from the catalogue and the product is made active.
//  * Price: a product whose price was confirmed in the admin console (price_verified_on is set) keeps its price, type and date. Every other product takes the
//    catalogue value: an indicative price excluding GST, or no price (Request a quote). price_verified_on is never set here.
//  * The 23 old combined Cisco rows listed in db/catalogue-legacy-map.json are DEACTIVATED, not deleted: quotations, orders, RFQs and baskets keep pointing at them.
//  * Nothing else is touched: services, stock, minimum order quantities, datasheets, customers, RFQs, orders and products an admin added are left alone.
//  * --apply first copies the current products table to products_backup_<timestamp>, so the change can be reversed with plain SQL.
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
import { pool } from '../src/db.js';
import { validate } from './catalogue-validate.js';
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const readJson = f => JSON.parse(fs.readFileSync(path.join(root, f), 'utf8'));

export async function refreshCatalogue({ apply = false, log = console.log } = {}) {
  const cat = readJson('db/catalogue.json'), map = readJson('db/catalogue-legacy-map.json'), errs = validate(cat, map);
  if (errs.length) throw new Error('catalogue file is not valid:\n - ' + errs.join('\n - '));
  const c = await pool.connect(), rep = { inserted: 0, updated: 0, price_kept: 0, priced: 0, quote_only: 0, deactivated: 0, legacy_missing: 0, price_changes: [], backup: null };
  try {
    await c.query('BEGIN');
    if (apply) { rep.backup = 'products_backup_' + new Date().toISOString().replace(/\D/g, '').slice(0, 14); await c.query(`CREATE TABLE ${rep.backup} AS SELECT * FROM products`); }
    const have = new Map((await c.query('SELECT sku,list_price_paise,price_type,price_verified_on FROM products')).rows.map(r => [r.sku, r]));
    for (const p of cat.P) {
      const old = have.get(p.id), keep = !!(old && old.price_verified_on), paise = p.p == null ? null : Math.round(p.p * 100);
      const price = keep ? old.list_price_paise : paise, type = price != null ? 'indicative' : (keep ? old.price_type : 'quote_required');
      if (keep) rep.price_kept++; price != null ? rep.priced++ : rep.quote_only++;
      if (old && String(old.list_price_paise ?? '') !== String(price ?? '')) rep.price_changes.push({ sku: p.id, from: old.list_price_paise == null ? null : Number(old.list_price_paise) / 100, to: price == null ? null : Number(price) / 100 });
      const r = await c.query(`INSERT INTO products(sku,kind,section,brand,model,name,description,hsn_sac,gst_bps,list_price_paise,price_type,availability,warranty,active)
        VALUES($1,'product',$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,true)
        ON CONFLICT(sku) DO UPDATE SET kind='product', section=EXCLUDED.section, brand=EXCLUDED.brand, model=EXCLUDED.model, name=EXCLUDED.name, description=EXCLUDED.description,
          hsn_sac=EXCLUDED.hsn_sac, gst_bps=EXCLUDED.gst_bps, list_price_paise=EXCLUDED.list_price_paise, price_type=EXCLUDED.price_type,
          availability=EXCLUDED.availability, warranty=EXCLUDED.warranty, active=true RETURNING (xmax = 0) AS inserted`,
        [p.id, p.sec, p.br, p.m, p.n, p.d, p.hsn, Math.round(p.gst * 10000), price, type, p.av, p.w]);
      r.rows[0].inserted ? rep.inserted++ : rep.updated++;
    }
    for (const r of map.records) {
      const x = await c.query('UPDATE products SET active=false WHERE sku=$1 AND active RETURNING sku', [r.sku]);
      if (x.rowCount) rep.deactivated++; else if (!have.has(r.sku)) rep.legacy_missing++;
    }
    const n = (await c.query(`SELECT count(*) FILTER (WHERE active AND kind='product')::int products, count(*) FILTER (WHERE active AND kind='product' AND list_price_paise IS NOT NULL)::int priced, count(*) FILTER (WHERE active AND kind='service')::int services FROM products`)).rows[0];
    rep.after = n;
    await c.query(apply ? 'COMMIT' : 'ROLLBACK');
  } catch (e) { await c.query('ROLLBACK').catch(() => {}); throw e; } finally { c.release(); }
  log(`${apply ? 'APPLIED' : 'DRY RUN (nothing was written)'}: ${rep.inserted} added, ${rep.updated} updated, ${rep.deactivated} legacy rows deactivated (${rep.legacy_missing} not present), ${rep.price_kept} confirmed prices kept`);
  log(`Catalogue after: ${rep.after.products} active products (${rep.after.priced} with an indicative price, the rest Request a quote), ${rep.after.services} active services`);
  if (rep.price_changes.length) log('Price changes:\n' + rep.price_changes.map(x => `  ${x.sku}: ${x.from ?? 'quote'} -> ${x.to ?? 'quote'}`).join('\n'));
  if (rep.backup) log(`Backup of the previous table: ${rep.backup}`);
  return rep;
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try { await refreshCatalogue({ apply: process.argv.includes('--apply') }); } catch (e) { console.error(e.message); process.exitCode = 1; } finally { await pool.end(); }
}
