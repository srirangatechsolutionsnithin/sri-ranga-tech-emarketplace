// Verifies the six legal pages exist, are linked from the storefront footer and portal, and reports unresolved [placeholders].
// Usage: node scripts/check-legal.js          (placeholders are reported as warnings)
//        node scripts/check-legal.js --strict  (placeholders fail the run: use before enabling live payments)
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..'), strict = process.argv.includes('--strict');
const pages = ['terms', 'privacy', 'refund-cancellation', 'shipping', 'pricing', 'contact'];
const errors = [], todos = [], read = f => fs.readFileSync(path.join(root, f), 'utf8');
for (const p of pages) {
  let h; try { h = read(`legal/${p}.html`); } catch { errors.push(`legal/${p}.html is missing`); continue; }
  if (!/<title>[^<]+<\/title>/.test(h)) errors.push(`${p}: no <title>`);
  if (!h.includes('29AVWPN4693B1ZW')) errors.push(`${p}: GSTIN not shown`);
  if (/<script/i.test(h)) errors.push(`${p}: policy pages must not contain scripts`);
  for (const m of h.matchAll(/href="(\/legal\/[a-z-]+)"/g)) if (!pages.includes(m[1].slice(7))) errors.push(`${p}: broken link ${m[1]}`);
  for (const m of h.matchAll(/<span class="todo">([^<]*)<\/span>/g)) todos.push(`${p}: ${m[1]}`);
}
const need = { 'sri-ranga-emarket.html': pages, 'account/index.html': ['terms', 'privacy', 'refund-cancellation'] };
for (const [f, ps] of Object.entries(need)) { const h = read(f); for (const p of ps) if (!h.includes(`href="/legal/${p}"`)) errors.push(`${f} does not link /legal/${p}`); }
if (todos.length) console.log(`${todos.length} placeholder(s) still to fill before go-live:\n  ` + todos.join('\n  '));
if (errors.length) { console.error('Legal page check FAILED:\n  ' + errors.join('\n  ')); process.exit(1); }
if (strict && todos.length) { console.error('--strict: placeholders remain.'); process.exit(1); }
console.log('Legal pages OK (' + pages.length + ' pages, links present).');
