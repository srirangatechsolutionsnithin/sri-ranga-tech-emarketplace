import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
import { pool } from '../src/db.js';
const file = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'db', 'catalogue.json');
// missingOnly: insert SKUs that are absent and leave every existing row untouched (keeps admin-edited prices and availability).
export async function seedCatalogue({ missingOnly = false } = {}) {
  const d = JSON.parse(fs.readFileSync(file, 'utf8')); let n = 0;
  let q = `INSERT INTO products(sku,kind,section,brand,model,name,description,hsn_sac,gst_bps,list_price_paise,availability,warranty) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
   ON CONFLICT(sku) DO UPDATE SET section=EXCLUDED.section, brand=EXCLUDED.brand, model=EXCLUDED.model, warranty=EXCLUDED.warranty, name=EXCLUDED.name, description=EXCLUDED.description, hsn_sac=EXCLUDED.hsn_sac, gst_bps=EXCLUDED.gst_bps, list_price_paise=EXCLUDED.list_price_paise, availability=EXCLUDED.availability`;
  if (missingOnly) q = q.slice(0, q.indexOf('ON CONFLICT')) + 'ON CONFLICT(sku) DO NOTHING';
  for (const p of d.P) { n += (await pool.query(q, [p.id, 'product', p.sec, p.br, p.m, p.n, p.d, p.hsn, Math.round(p.gst * 10000), p.p ? Math.round(p.p * 100) : null, p.av, p.w])).rowCount; }
  for (const s of d.S) { n += (await pool.query(q, [s.id, 'service', s.sec, null, null, s.n, s.d, s.sac, Math.round(s.gst * 10000), null, null, null])).rowCount; }
  return n;
}
if (process.argv[1] === fileURLToPath(import.meta.url)) { const missingOnly = process.argv.includes('--missing'); console.log(missingOnly ? 'added missing' : 'seeded', await seedCatalogue({ missingOnly })); await pool.end(); }
