import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
import { pool } from '../src/db.js';
const file = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'db', 'catalogue.json');
export async function seedCatalogue() {
  const d = JSON.parse(fs.readFileSync(file, 'utf8')); let n = 0;
  const q = `INSERT INTO products(sku,kind,section,brand,model,name,description,hsn_sac,gst_bps,list_price_paise,availability,warranty) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
   ON CONFLICT(sku) DO UPDATE SET name=EXCLUDED.name, description=EXCLUDED.description, hsn_sac=EXCLUDED.hsn_sac, gst_bps=EXCLUDED.gst_bps, list_price_paise=EXCLUDED.list_price_paise, availability=EXCLUDED.availability`;
  for (const p of d.P) { await pool.query(q, [p.id, 'product', p.sec, p.br, p.m, p.n, p.d, p.hsn, Math.round(p.gst * 10000), p.p ? Math.round(p.p * 100) : null, p.av, p.w]); n++; }
  for (const s of d.S) { await pool.query(q, [s.id, 'service', s.sec, null, null, s.n, s.d, s.sac, Math.round(s.gst * 10000), null, null, null]); n++; }
  return n;
}
if (process.argv[1] === fileURLToPath(import.meta.url)) { console.log('seeded', await seedCatalogue()); await pool.end(); }
