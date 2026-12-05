#!/usr/bin/env node
// Copies the shared design sources between marker pairs in the stylesheets. `--check` only verifies (exit 1 on drift); used by the tests
// so the UIs can never diverge.  design/ui-base.css -> BASE block of store, account and admin.  design/ui-app.css -> APP block (end of file)
// of the account and admin stylesheets, which share one application-surface layer.
import fs from 'node:fs';
const ROOT = new URL('../', import.meta.url);
const SETS = [
  { src: 'design/ui-base.css', files: ['assets/store/store.css', 'account/account.css', 'admin/admin.css'], tag: 'BASE', append: false },
  { src: 'design/ui-app.css', files: ['account/account.css', 'admin/admin.css'], tag: 'APP', append: true }
];
let drift = 0;
for (const set of SETS) {
  const START = `/*@${set.tag}:START*/`, END = `/*@${set.tag}:END*/`;
  const wrapped = `${START}\n${fs.readFileSync(new URL(set.src, ROOT), 'utf8').trimEnd()}\n${END}\n`;
  for (const f of set.files) {
    const url = new URL(f, ROOT), css = fs.readFileSync(url, 'utf8');
    const a = css.indexOf(START), b = css.indexOf(END);
    let next;
    if (a < 0 || b < a) { if (!set.append) { console.error(`${f}: ${set.tag} markers missing`); drift++; continue; } next = css.trimEnd() + '\n\n' + wrapped; }
    else next = css.slice(0, a) + wrapped + css.slice(b + END.length).replace(/^\n/, '');
    if (next !== css) { drift++; if (process.argv.includes('--check')) console.error(`${f}: shared ${set.tag} block is out of sync`); else fs.writeFileSync(url, next); }
  }
}
if (process.argv.includes('--check') && drift) process.exit(1);
console.log(drift ? 'synced' : 'in sync');
