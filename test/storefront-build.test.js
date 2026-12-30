// The page is stamped with a build id (meta + ?v= on asset links) so a stale cached stylesheet cannot survive a deploy and the live build is visible.
import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { buildId, stampBuild, storefrontHtml, STORE_ASSETS, SPECIFICATION_ASSETS } from '../src/storefront.js';
const raw = fs.readFileSync(new URL('../sri-ranga-emarket.html', import.meta.url), 'utf8');

test('the source page has an empty build meta and unversioned asset links', () => {
  assert.match(raw, /<meta name="emarket-build" content="">/);
  assert.equal(/\/assets\/store\/[\w.-]+\?v=/.test(raw), false);
});
test('stampBuild sets the id once and versions exactly the known asset links', () => {
  const out = stampBuild(raw, 'abc1234567');
  assert.match(out, /<meta name="emarket-build" content="abc1234567">/);
  const links = [...out.matchAll(/\/assets\/store\/([\w.-]+)\?v=abc1234567"/g)].map(m => m[1]);
  assert.deepEqual(links.sort(), Object.keys(STORE_ASSETS).sort());
  assert.equal((out.match(/\?v=abc1234567/g) || []).length, Object.keys(STORE_ASSETS).length);
});
test('the served page carries a 10-hex build id that matches buildId()', () => {
  const html = storefrontHtml(); const id = buildId(raw);
  assert.match(id, /^[0-9a-f]{10}$/); assert.ok(html.includes(`name="emarket-build" content="${id}"`));
});
test('build id changes when a stylesheet changes and is stable otherwise', () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'bid-'));
  for (const n of Object.keys({ ...STORE_ASSETS, ...SPECIFICATION_ASSETS })) fs.writeFileSync(path.join(d, n), 'x ' + n);
  const a = buildId(raw, d); assert.equal(buildId(raw, d), a);
  fs.writeFileSync(path.join(d, 'store.css'), 'html{font-size:100%}'); assert.notEqual(buildId(raw, d), a);
  assert.notEqual(buildId(raw + ' ', d), buildId(raw, d));
  const b = buildId(raw, d); fs.writeFileSync(path.join(d, 'product-details.css'), '.pd-panel{display:grid}');
  assert.notEqual(buildId(raw, d), b, 'dialog stylesheet changes invalidate the build');
  const c = buildId(raw, d); fs.writeFileSync(path.join(d, 'scroll-rails.css'), '.sr-rail-track{gap:1rem}'); assert.notEqual(buildId(raw, d), c, 'rail stylesheet changes invalidate the build');
  const e = buildId(raw, d); fs.writeFileSync(path.join(d, 'scroll-rails.js'), '/* changed rail controller */'); assert.notEqual(buildId(raw, d), e, 'rail controller changes invalidate the build');
  const f = buildId(raw,d);fs.writeFileSync(path.join(d,'google-sans.css'),'/* changed font stylesheet */');assert.notEqual(buildId(raw,d),f,'font stylesheet changes invalidate the build');
});
