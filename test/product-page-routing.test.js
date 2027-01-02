// Regression for real public Nginx routing: upstream must receive the complete /products URL.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import express from 'express';
import { mountProductPages, PRODUCT_CSP } from '../src/productPages.js';
import { mountStoreAssets, storefrontHtml } from '../src/storefront.js';

const read = name => fs.readFileSync(new URL('../' + name, import.meta.url), 'utf8');
test('both Nginx deployment templates proxy the exact index and product subtree without URI stripping or static fallback', () => {
  for (const [file, port] of [['deploy/linux/nginx/emarket.conf', '@APP_PORT@'], ['deploy/nginx-marketplace.conf', '4000']]) {
    const config = read(file);
    for (const route of ['location = /products', 'location /products/']) {
      const block = config.split(route + ' {')[1]?.split('}')[0];
      assert.ok(block, file + ': ' + route);
      assert.ok(block.includes('proxy_pass http://127.0.0.1:' + port + ';'), file + ': original path preserved');
      assert.match(block, /proxy_intercept_errors off;/);
      assert.doesNotMatch(block, /try_files|rewrite|return\s+200/);
      assert.ok(block.includes('emarket-proxy.conf') || block.includes('proxy_set_header Host $host;'));
    }
    assert.doesNotMatch(config, /location\s+\/products\s*\{/);
  }
  const health = read('deploy/linux/lib/health.sh');
  assert.match(health, /for route in \/products \/products\/static\/page\.css/);
  assert.match(read('deploy/linux/lib/deployment.sh'), /\binstall_nginx_conf\b/);
});

test('public product route, index, CSS, missing SKU and versioned dialog stylesheet use their correct response types', async t => {
  const x = JSON.parse(read('db/catalogue.json')).P.find(p => p.id === 'SRTS-AP-CIS-CW9163E');
  const row = { sku: x.id, kind: 'product', section: x.sec, brand: x.br, model: x.m, name: x.n, description: x.d, hsn_sac: x.hsn, gst_bps: 1800, price_type: 'quote_required', warranty: x.w, min_order_qty: 1 };
  const pool = { query: async (sql, args) => {
    assert.match(sql, /WHERE active/);
    if (/AND sku=\$1/.test(sql)) return { rows: args[0] === row.sku ? [row] : [] };
    if (/sku<>\$2/.test(sql)) return { rows: [] };
    return { rows: [row] };
  }};
  const app = express();
  mountStoreAssets(app);
  mountProductPages(app, { pool, base: 'https://emarket.sri-ranga.com' });
  const server = app.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const get = route => fetch('http://127.0.0.1:' + server.address().port + route);
  const product = await get('/products/' + row.sku);
  assert.equal(product.status, 200);
  assert.equal(product.headers.get('content-security-policy'), PRODUCT_CSP);
  assert.match(await product.text(), /Cisco Catalyst CW9163E/);
  const index = await get('/products');
  assert.equal(index.status, 200);
  assert.match(await index.text(), new RegExp('/products/' + row.sku));
  const css = await get('/products/static/page.css');
  assert.equal(css.status, 200); assert.match(css.headers.get('content-type'), /text\/css/);
  const missing = await get('/products/UNKNOWN-OR-WITHDRAWN');
  assert.equal(missing.status, 404); assert.equal(missing.headers.get('x-robots-tag'), 'noindex');
  assert.equal((await get('/products-unrelated')).status, 404);
  const match = storefrontHtml().match(/href="(\/assets\/store\/product-details\.css\?v=[a-f0-9]{10})"/);
  assert.ok(match);
  const style = await get(match[1]);
  assert.equal(style.status, 200); assert.match(style.headers.get('content-type'), /text\/css/);
});

test('standalone product shell reuses the official logo, shared typography, secure theme bootstrap, navigation and section anchors', async () => {
  const { JSDOM } = await import('jsdom');
  const { createHash } = await import('node:crypto');
  const { renderProduct, renderIndex } = await import('../src/productPages.js');
  const c = JSON.parse(read('db/catalogue.json')).P;
  const x = c.find(p => p.id === 'SRTS-FW-CIS-SECURE-FIREWALL-1210CE');
  const row = { sku: x.id, kind: 'product', section: x.sec, brand: x.br, model: x.m, name: x.n, description: x.d, hsn_sac: x.hsn, gst_bps: 1800, price_type: 'quote_required', has_datasheet: true, warranty: x.w };
  const expected = 'sha256-' + createHash('sha256').update(read('assets/store/store-theme.js')).digest('base64');
  for (const html of [renderProduct(row, [], 'https://shop.test', {url: '/assets/store/product-images/cisco.png', w: 500, h: 300}, []), renderIndex([row], 'https://shop.test')]) {
    const d = new JSDOM(html).window.document;
    assert.equal(d.querySelectorAll('h1').length, 1);
    const logo = d.querySelector('header .brand img'); assert.match(logo.getAttribute('src'), /^\/assets\/store\/logo\.png\?v=[0-9a-f]{12}$/);
    assert.equal(logo.alt, 'Sri Ranga Tech Solutions logo');
    assert.equal(d.querySelector('header .brand').getAttribute('href'), '/');
    for (const href of ['/products','/catalogue','/planning-tools','/services','/planning-tools','/account/','/quote']) assert.ok(d.querySelector('header a[href="'+href+'"]'), href);
    const scripts = [...d.querySelectorAll('script:not([type="application/ld+json"])')];
    const helper = 'sha256-' + createHash('sha256').update(read('assets/store/table-pages.js')).digest('base64');
    assert.equal(scripts.length, 2); assert.equal(scripts[0].getAttribute('src'), '/assets/store/store-theme.js');
    assert.equal(scripts[0].getAttribute('integrity'), expected);
    assert.match(scripts[1].getAttribute('src'), /^\/assets\/store\/table-pages\.js\?v=[0-9a-f]{12}$/); assert.equal(scripts[1].getAttribute('integrity'), helper);
    assert.ok(PRODUCT_CSP.includes("script-src '"+expected+"' '"+helper+"';")); assert.doesNotMatch(PRODUCT_CSP, /unsafe-inline|unsafe-eval|script-src 'self'/);
    for (const a of d.querySelectorAll('.pp-jumps a, .sections a')) assert.ok(d.getElementById(a.hash.slice(1)), a.hash);
    if (d.querySelector('.pp-product')) {
      assert.ok(d.querySelector('.pp-photos .shot img'));
      assert.ok(d.querySelector('.facts').textContent.includes(row.sku));
      assert.ok(d.querySelector('a[href="/account/request-quote"]'));
      assert.ok(d.querySelector('a[href="/api/v1/catalogue/'+row.sku+'/datasheet"]'));
      assert.ok(d.querySelector('#documents') && d.querySelector('#ordering') && d.querySelector('#tech'));
    }
    d.defaultView.close();
  }
  // Keep the shared header's absolute glass backdrop inside its own box on mobile.
  assert.match(read('assets/store/product-page.css'), /@media \(max-width: 48rem\) \{\s*\.pp-page \.pp-site \{ position: relative; \}/);
  const css = read('assets/store/product-details.css');
  assert.equal([...css.matchAll(/\.pd-overview-hero\s*\{([^}]+)\}/g)].length, 1, 'no breakpoint overrides the single column');
  assert.match(css, /\.pd-overview-hero\s*\{[^}]*grid-template-columns:\s*minmax\(0, 1fr\)/);
  assert.match(css, /\.pd-vis \.pc-photo\s*\{[^}]*object-fit:\s*contain/);
});
