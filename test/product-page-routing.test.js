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
