import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { STORE_ASSETS } from '../src/storefront.js';

const read = p => fs.readFileSync(new URL('../' + p, import.meta.url), 'utf8');

test('boot loader stylesheet is registered, shipped and hashed into the build id', () => {
  assert.equal(STORE_ASSETS['boot-loader.css'], 'text/css; charset=utf-8');
  assert.ok(fs.existsSync(new URL('../assets/store/boot-loader.css', import.meta.url)));
  assert.match(read('scripts/check-files.js'), /assets\/store\/boot-loader\.css/);
  assert.match(read('deploy/linux/lib/deployment.sh'), /boot-loader\.css/);
});

test('storefront, account and admin all use the shared branded loader', () => {
  for (const f of ['sri-ranga-emarket.html', 'account/index.html', 'admin/index.html']) {
    const html = read(f);
    assert.match(html, /boot-loader\.css/, f + ' links the loader css');
    assert.match(html, /class="sr-boot"|class="[^"]*\bsr-boot\b/, f + ' renders the loader element');
  }
});

test('loader css honours reduced motion and hides once the app is shown', () => {
  const css = read('assets/store/boot-loader.css');
  assert.match(css, /prefers-reduced-motion/);
  assert.match(css, /\.sr-boot/);
  assert.match(css, /#app:not\(\[hidden\]\)~\.sr-boot/);
});

test('storefront first-load delay is guarded and shorter for reduced motion', () => {
  const js = read('assets/store/store.js');
  assert.match(js, /typeof matchMedia==="function"&&matchMedia\("\(prefers-reduced-motion:reduce\)"\)\.matches\?600:1800/);
  assert.match(js, /performance\.now\(\)/);
});
