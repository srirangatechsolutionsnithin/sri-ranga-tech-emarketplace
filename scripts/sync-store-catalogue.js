// Regenerates the catalogue embedded in assets/store/store.js (the storefront's instant/offline copy) from db/catalogue.json,
// so the two can never drift. `--check` fails (exit 1) when they differ and writes nothing.
// Long text that repeats across products (price basis, availability, warranty, shared descriptions) is stored once in a lookup table
// `T` and referenced by index, which keeps store.js inside its size budget; store.js expands the references on load.
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const seed = JSON.parse(fs.readFileSync(path.join(root, 'db', 'catalogue.json'), 'utf8'));
const FIELDS = ['pb', 'av', 'w', 'd', 'sec', 'br'];
// Common exact values are omitted from the embedded copy and restored on load.
// Keep the public payload below its performance budget as the catalogue grows.
const DEFAULTS = { hsn: '8517', gst: 0.18, p: null,
  pb: 'Quotation required; reference offers are not Sri Ranga prices',
  av: 'Procure to order; stock and lead time to be confirmed',
  w: 'OEM warranty and local entitlement to be confirmed',
  sec: 'Switches' };
export function build(cat) {
  const count = new Map();
  for (const p of cat.P) for (const k of FIELDS) if (typeof p[k] === 'string' && p[k] !== DEFAULTS[k] && p[k].length > 6) count.set(p[k], (count.get(p[k]) || 0) + 1);
  const T = [...count].filter(([, n]) => n > 1).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).map(([s]) => s), idx = new Map(T.map((s, i) => [s, i]));
  const P = cat.P.map(p => { const o = { ...p }; for (const [k, v] of Object.entries(DEFAULTS)) if (o[k] === v) delete o[k]; for (const k of FIELDS) if (idx.has(o[k])) o[k] = idx.get(o[k]); return o; });
  return `const CT=${JSON.stringify(T)};\nconst D=${JSON.stringify({ P, S: cat.S })},P=D.P,S=D.S,ALL=[...P,...S],byId=Object.fromEntries(ALL.map(x=>[x.id,x]));\nP.forEach(x=>{for(const k of ${JSON.stringify(FIELDS)})if(typeof x[k]==='number')x[k]=CT[x[k]];for(const [k,v] of Object.entries(${JSON.stringify(DEFAULTS)}))if(!Object.hasOwn(x,k))x[k]=v});`;
}
const file = path.join(root, 'assets', 'store', 'store.js'), src = fs.readFileSync(file, 'utf8');
// the embedded block is everything before the first line that is not part of it
const START = /^(const C?T=\[.*\];\n)?const D=\{.*\},P=D\.P,S=D\.S,ALL=\[\.\.\.P,\.\.\.S\],byId=Object\.fromEntries\(ALL\.map\(x=>\[x\.id,x\]\)\);\n(P\.forEach\(x=>\{.*\}\);)?/;
if (!START.test(src)) { console.error('store.js: embedded catalogue block not found'); process.exit(2); }
const next = src.replace(START, () => build(seed));
if (process.argv.includes('--check')) { if (next !== src) { console.error('assets/store/store.js is out of date with db/catalogue.json: run `node scripts/sync-store-catalogue.js`'); process.exit(1); } console.log('storefront catalogue in sync'); }
else { fs.writeFileSync(file, next); console.log('storefront catalogue written:', seed.P.length, 'products,', seed.S.length, 'services,', (next.length / 1024).toFixed(1), 'KB total store.js'); }
