// What Google and other crawlers need in order to show the site name and logo in results.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { STORE_ASSETS, mountSeo } from '../src/storefront.js';

const read = (p, enc = 'utf8') => fs.readFileSync(new URL('../' + p, import.meta.url), enc);

test('the declared favicon is square and a multiple of 48 px, as Google requires, and is the only rel=icon per page', () => {
  const png = read('assets/store/sri-ranga-favicon-48-v1.png', null), w = png.readUInt32BE(16), h = png.readUInt32BE(20);
  assert.equal(w, h); assert.equal(w % 48, 0); assert.equal(STORE_ASSETS['sri-ranga-favicon-48-v1.png'], 'image/png');
  for (const f of ['sri-ranga-emarket.html', 'legal/privacy.html', 'legal/terms.html']) {
    const html = read(f); assert.equal((html.match(/rel="icon"/g) || []).length, 1, f);
    assert.match(html, /<link rel="icon" type="image\/png" sizes="48x48" href="\/assets\/store\/sri-ranga-favicon-48-v1\.png">/, f);
  }
});

test('/favicon.ico is a real multi-size icon including 48 px, and is served by the app', () => {
  const ico = read('assets/favicon.ico', null);
  assert.equal(ico.readUInt16LE(0), 0); assert.equal(ico.readUInt16LE(2), 1); const n = ico.readUInt16LE(4); assert.ok(n >= 2);
  const sizes = Array.from({ length: n }, (_, i) => ico[6 + i * 16] || 256); assert.ok(sizes.includes(48) && sizes.includes(16), 'sizes ' + sizes);
  const routes = []; mountSeo({ get(p, h) { routes.push({ p, h }); } }, { base: 'https://example.test' });
  const h = routes.find(r => r.p === '/favicon.ico').h, res = { headers: {}, set(x) { Object.assign(this.headers, x); return this; }, sendFile(f) { this.file = f; } };
  h({}, res, () => assert.fail('falls through')); assert.equal(res.headers['Content-Type'], 'image/x-icon'); assert.match(res.file, /assets[\\/]favicon\.ico$/);
  let fell = false; const miss = []; mountSeo({ get(p, hh) { miss.push({ p, hh }); } }, { base: 'https://example.test', icon: '/no/such/icon.ico' });
  miss.find(r => r.p === '/favicon.ico').hh({}, {}, () => { fell = true; }); assert.ok(fell);
});

test('production nginx forwards the crawler files and the logo to the app (they were unreachable before)', () => {
  const conf = read('deploy/linux/nginx/emarket.conf');
  for (const p of ['/robots.txt', '/sitemap.xml', '/favicon.ico', '/assets/logo.png', '/.well-known/security.txt'])
    assert.match(conf, new RegExp('location = ' + p.replace(/[.]/g, '\\.') + ' \\{ proxy_pass http://127\\.0\\.0\\.1:@APP_PORT@;'), p);
});

test('the published storefront page gets canonical, sharing tags and Organization/WebSite data from PUBLIC_URL, in a sed-safe form', () => {
  const sh = read('deploy/linux/lib/deployment.sh'), i = sh.indexOf('Search and sharing tags'), block = sh.slice(i, sh.indexOf('Static deployment mirrors', i));
  assert.ok(i > 0); assert.match(block, /env_get "\$ENV_FILE" PUBLIC_URL/); assert.match(block, /rel=\\"canonical\\"/); assert.match(block, /\/assets\/logo\.png/);
  assert.match(block, /\\"@type\\":\\"Organization\\"/); assert.match(block, /\\"@type\\":\\"WebSite\\"/); assert.match(block, /Sri Ranga Tech Emarket/);
  const payload = block.split('\n').filter(l => l.includes('record_head+=')).join('\n'); assert.ok(!/[#&]/.test(payload), "'#' and '&' would break the sed replacement");
  assert.match(sh, /s#<\/head>#\$record_head<\/head>#/);
});
