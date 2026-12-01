#!/usr/bin/env node
// Copies design/ui-base.css (the single source of the shared design system) between the BASE markers of the three
// stylesheets. `--check` only verifies (exit 1 on drift); used by the tests so the three UIs can never diverge.
import fs from 'node:fs';
const ROOT = new URL('../', import.meta.url);
const FILES = ['assets/store/store.css', 'account/account.css', 'admin/admin.css'];
const START = '/*@BASE:START*/', END = '/*@BASE:END*/';
const base = fs.readFileSync(new URL('design/ui-base.css', ROOT), 'utf8').trimEnd();
const wrapped = `${START}\n${base}\n${END}\n`;
let drift = 0;
for (const f of FILES) {
  const url = new URL(f, ROOT), css = fs.readFileSync(url, 'utf8');
  const a = css.indexOf(START), b = css.indexOf(END);
  if (a < 0 || b < a) { console.error(`${f}: BASE markers missing`); drift++; continue; }
  const next = css.slice(0, a) + wrapped + css.slice(b + END.length).replace(/^\n/, '');
  if (next !== css) { drift++; if (process.argv.includes('--check')) console.error(`${f}: shared base is out of sync`); else fs.writeFileSync(url, next); }
}
if (process.argv.includes('--check') && drift) process.exit(1);
console.log(drift ? 'synced' : 'in sync');
