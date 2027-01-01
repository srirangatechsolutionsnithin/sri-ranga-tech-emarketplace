// Server-rendered product pages: real catalogue data only, valid structured data without invented offers or stock claims, safe escaping, 404 for the rest.
import test, { before, after } from 'node:test'; import assert from 'node:assert/strict';
process.env.AUTH_RATE_MAX = '1000';
const { boot } = await import('./helpers.js'); const { config } = await import('../src/config.js'); const { pool } = await import('../src/db.js'); const { JSDOM } = await import('jsdom');
let app; before(async () => { app = await boot(); }); after(async () => { config.sitemapProductPages = false; await app.close(); });
const get = p => fetch(app.base + p); const dom = html => new JSDOM(html).window.document;
const ld = d => [...d.querySelectorAll('script[type="application/ld+json"]')].map(s => JSON.parse(s.textContent));
const mk = (sku, o = {}) => pool.query(`INSERT INTO products(sku,kind,section,brand,model,name,description,hsn_sac,gst_bps,list_price_paise,price_verified_on,warranty,active) VALUES($1,$2,$3,$4,$5,$6,$7,'85176290',1800,$8,$9,$10,$11)`, [sku, o.kind ?? 'product', o.section ?? 'Test Section', o.brand ?? 'TestBrand', o.model ?? 'TB-1', o.name ?? 'PP Test Switch ' + sku, o.description ?? 'A 24-port managed switch for small offices.', ('price' in o ? o.price : 250000), o.verified ?? null, o.warranty ?? '3 years', o.active ?? true]);

test('product page: real data, one h1, canonical, valid JSON-LD without Offer, indicative price wording, no stock claims', async () => {
  await mk('PP-1', { verified: '2026-11-20' }); await mk('PP-2', { price: null }); await mk('PP-3'); await pool.query(`UPDATE products SET price_type='contact_availability', list_price_paise=NULL WHERE sku='PP-3'`);
  const r = await get('/products/PP-1'); assert.equal(r.status, 200); assert.match(r.headers.get('content-type'), /text\/html/); assert.match(r.headers.get('content-security-policy'), /default-src 'none'/); assert.doesNotMatch(r.headers.get('content-security-policy'), /unsafe-inline|unsafe-eval/); assert.match(r.headers.get('content-security-policy'), /script-src 'sha256-[A-Za-z0-9+/=]+' 'sha256-[A-Za-z0-9+/=]+';/, 'only the exact theme bootstrap and reference helper are allowed');
  const html = await r.text(), d = dom(html);
  assert.equal(d.documentElement.lang, 'en'); assert.equal(d.querySelectorAll('h1').length, 1); assert.equal(d.querySelector('h1').textContent, 'PP Test Switch PP-1'); assert.ok(d.querySelector('main#main') && d.querySelector('a.skip'));
  assert.equal(d.querySelector('link[rel=canonical]').href, `${config.publicUrl}/products/PP-1`); assert.ok(d.querySelector('title').textContent.length <= 70); const desc = d.querySelector('meta[name=description]').content; assert.ok(desc.length > 40 && desc.length <= 160, desc.length);
  assert.ok(d.querySelector('meta[property="og:title"]') && d.querySelector('meta[property="og:url"]'));
  const [prod, crumbs] = ld(d).slice(-2); assert.equal(prod['@type'], 'Product'); assert.equal(prod.sku, 'PP-1'); assert.equal(prod.brand.name, 'TestBrand'); assert.equal(prod.mpn, 'TB-1'); assert.equal(prod.name, 'PP Test Switch PP-1'); assert.ok(!('offers' in prod) && !('aggregateRating' in prod) && !('review' in prod), 'nothing the catalogue cannot back up');
  assert.equal(crumbs['@type'], 'BreadcrumbList'); assert.deepEqual(crumbs.itemListElement.map(x => x.position), [1, 2, 3, 4]);
  const text = d.body.textContent; assert.match(text, /₹2,500/); assert.match(text, /indicative price, excluding GST \(18% GST is added on your quotation\)/); assert.match(text, /Price last checked on 20 Nov 2026/); assert.match(text, /Availability and delivery time are confirmed on your quotation/);
  assert.ok(!/in stock|instock|available now|limited stock|only \d+ left/i.test(html), 'unconfirmed stock is never advertised'); assert.ok(!/cost|margin|supplier|vendor|distributor/i.test(text), 'no internal terms');
  assert.ok(d.querySelector('.facts').textContent.includes('85176290') && d.querySelector('.facts').textContent.includes('3 years'));
  assert.ok([...d.querySelectorAll('a')].some(a => a.getAttribute('href') === '/products/PP-2'), 'links to related products in the same section');
  await mk('PP-NW', { warranty: 'Not stated on page' }); assert.ok(!dom(await (await get('/products/PP-NW')).text()).querySelector('.facts').textContent.includes('Warranty'), 'unknown warranty is not shown');
  const t2 = dom(await (await get('/products/PP-2')).text()).body.textContent; assert.match(t2, /Price on quotation/); assert.ok(!/₹|Price last checked/.test(t2));
  const t3 = dom(await (await get('/products/PP-3')).text()).body.textContent; assert.match(t3, /Contact us for availability/); assert.ok(!/₹/.test(t3));
  const t1b = dom(await (await get('/products/PP-2')).text()); assert.ok(!/Price last checked/.test(t1b.body.textContent), 'no verification date is shown unless one was recorded');
});

test('service pages use Service structured data; names and descriptions are escaped everywhere', async () => {
  await mk('PP-SVC', { kind: 'service', name: 'PP Support Plan', brand: null, model: null });
  const sv = ld(dom(await (await get('/products/PP-SVC')).text())).find(x => x['@type'] === 'Service'); assert.ok(sv && sv.provider.name && !('sku' in sv) && !('offers' in sv));
  const evil = '<script>alert(1)</script>"><img src=x onerror=alert(2)>'; await mk('PP-XSS', { name: evil, description: evil, brand: evil, section: evil });
  for (const p of ['/products/PP-XSS', '/products']) { const html = await (await get(p)).text(); assert.ok(!html.includes('<script>alert(1)</script>') && !html.includes('<img src=x'), p + ' escapes markup'); const d = dom(html); assert.equal(d.querySelectorAll('img[onerror],script:not([type="application/ld+json"]):not([src="/assets/store/store-theme.js"][integrity]):not([src^="/assets/store/table-pages.js?v="][integrity])').length, 0, p); for (const j of ld(d)) assert.ok(typeof j === 'object'); }
  const raw = await (await get('/products/PP-XSS')).text(); assert.ok(raw.includes('\\u003cscript>alert(1)'), 'JSON-LD escapes <');
});

test('missing, inactive and malformed products give 404 with noindex, never 500', async () => {
  await mk('PP-OFF', { active: false });
  for (const p of ['/products/PP-OFF', '/products/NOPE-123', '/products/..%2F..%2Fetc%2Fpasswd', '/products/%00', '/products/' + 'A'.repeat(200), '/products/a%20b', '/products/%E0%A4%A']) { const r = await get(p); assert.equal(r.status, 404, p); assert.match(r.headers.get('x-robots-tag') ?? '', /noindex/); const h = await r.text(); assert.match(h, /name="robots" content="noindex"/); assert.ok(!/PP-OFF/.test(h), 'a 404 page never names the inactive product'); }
  assert.ok(!(await (await get('/products')).text()).includes('PP-OFF'), 'inactive products are not listed');
});

test('index lists every active product by category with working links; stylesheet served; unknown static files refused', async () => {
  const html = await (await get('/products')).text(), d = dom(html), n = (await pool.query('SELECT count(*)::int n FROM products WHERE active')).rows[0].n;
  assert.equal(d.querySelectorAll('h1').length, 1); const links = [...d.querySelectorAll('ul.list a')]; assert.equal(links.length, n); assert.equal(new Set(links.map(a => a.getAttribute('href'))).size, n);
  for (const a of d.querySelectorAll('.sections a')) assert.ok(d.getElementById(a.getAttribute('href').slice(1)), 'category anchor exists: ' + a.getAttribute('href'));
  assert.equal((await get('/products/' + encodeURIComponent((await pool.query('SELECT sku FROM products WHERE active ORDER BY sku LIMIT 1')).rows[0].sku))).status, 200);
  const css = await get('/products/static/page.css'); assert.equal(css.status, 200); assert.match(css.headers.get('content-type'), /text\/css/); const body = await css.text(); assert.match(body, /var\(--lum-glass-2\)/, 'shared brand glass styling'); assert.ok(d.querySelector('link[href^="/assets/store/store.css?v="]'), 'same shared store stylesheet');
  assert.equal((await get('/products/static/other.css')).status, 404); assert.equal((await get('/products/static/')).status, 404);
});

test('sitemap: product pages are listed only when SITEMAP_PRODUCT_PAGES is on; existing entries unchanged', async () => {
  const off = await (await get('/sitemap.xml')).text(); assert.ok(!off.includes('/products'), 'default sitemap unchanged'); assert.ok(off.includes(`<loc>${config.publicUrl}/</loc>`) && off.includes('/legal/terms'));
  config.sitemapProductPages = true; try {
    const on = await (await get('/sitemap.xml')).text(), locs = [...on.matchAll(/<loc>([^<]*)<\/loc>/g)].map(m => m[1]); const skus = (await pool.query('SELECT sku FROM products WHERE active')).rows.map(r => r.sku);
    assert.ok(locs.includes(`${config.publicUrl}/products`)); for (const s of skus) assert.ok(locs.includes(`${config.publicUrl}/products/${encodeURIComponent(s)}`), s); assert.ok(!locs.some(l => l.includes('PP-OFF')), 'inactive excluded'); assert.ok(locs.includes(`${config.publicUrl}/legal/terms`) && locs.includes(`${config.publicUrl}/`)); assert.equal(new Set(locs).size, locs.length, 'no duplicates');
  } finally { config.sitemapProductPages = false; }
  const robots = await (await get('/robots.txt')).text(); assert.match(robots, /Allow: \//); assert.ok(!/Disallow: \/products/.test(robots));
});
