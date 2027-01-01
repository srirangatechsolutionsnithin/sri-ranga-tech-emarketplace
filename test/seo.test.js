// Search and sharing metadata: canonical URLs, Open Graph, structured data, robots.txt, sitemap.xml, noindex on private areas.
import test, { before, after } from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs';
process.env.AUTH_RATE_MAX = '1000';
const { boot } = await import('./helpers.js'); const { config } = await import('../src/config.js');
const { seoTags, withSeo, organizationLd, BUSINESS } = await import('../src/seo.js'); const { LEGAL_PAGES, stampBuild, buildId, withUiFont } = await import('../src/storefront.js');
let app; before(async () => { app = await boot(); }); after(async () => { await app.close(); });
const base = config.publicUrl, read = p => fs.readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const get = p => fetch(app.base + p);

test('storefront carries one canonical URL, Open Graph tags and real-data structured data; its content is otherwise unchanged', async () => {
  const file = read('sri-ranga-emarket.html');
  for (const p of ['/', '/marketplace/']) {
    const r = await get(p), html = await r.text(); assert.equal(r.status, 200); assert.match(r.headers.get('content-security-policy'), /script-src 'self';/); assert.doesNotMatch(r.headers.get('content-security-policy'), /unsafe-inline/);
    assert.equal((html.match(/rel="canonical"/g) || []).length, 1); assert.ok(html.includes(`<link rel="canonical" href="${base}/">`), `${p} canonical is the one home URL`);
    for (const t of ['og:type', 'og:site_name', 'og:url', 'og:title', 'og:description', 'og:image']) assert.ok(html.includes(`property="${t}"`), t); assert.ok(html.includes('name="twitter:card"'));
    assert.ok(html.includes(`property="og:image" content="${base}/assets/logo.png"`)); assert.equal(/<meta name="description" content="([^"]*)"/.exec(html)[1], /property="og:description" content="([^"]*)"/.exec(html)[1]);
    const served = stampBuild(file, buildId(file)).replace('name="emarket-account" content=""', 'name="emarket-account" content="/account/"'); // the server also stamps the build id; the SEO step adds only its own tags on top
    assert.equal(html.replace(seoTags(served, { base, path: '/', ld: true }), ''), served, 'only the new tags were added');
  }
  const html = await (await get('/')).text(), ld = JSON.parse(/<script type="application\/ld\+json">(.*?)<\/script>/s.exec(html)[1]), org = ld['@graph'].find(x => x['@type'] === 'Organization');
  assert.equal(org.name, 'Sri Ranga Tech Solutions'); assert.equal(org.url, `${base}/`); assert.equal(org.logo, `${base}/assets/logo.png`);
  // every fact in the structured data is also on the visible page footer, and nothing invented is present
  for (const v of [BUSINESS.phone, BUSINESS.postal, 'Sahakaranagar', BUSINESS.street]) assert.ok(file.includes(v), `footer shows: ${v}`);
  const raw = JSON.stringify(ld); for (const bad of ['aggregateRating', 'review', 'offers', 'priceRange', 'sameAs', 'award', 'ratingValue', 'foundingDate', 'employee']) assert.ok(!raw.includes(bad), bad);
});

test('seo tags are idempotent, escaped, and cannot break out of the page', () => {
  const page = '<html><head><title>A "quoted" <b> & title</title><meta name="description" content="x &amp; y"></head><body></body></html>';
  const once = withSeo(page, { base: 'https://x.test', path: '/' }); assert.equal(withSeo(once, { base: 'https://x.test', path: '/' }), once); assert.equal(withSeo('<html><head><link rel="canonical" href="https://own.test/"></head></html>', { base: 'https://x.test', path: '/' }).includes('og:url'), false);
  assert.ok(once.includes('content="x &amp; y"') && !/content="[^"]*"[^>]*"[^"]*<b>/.test(once));
  const evil = seoTags(page, { base: 'https://x.test/"><script>alert(1)</script>', path: '/', ld: true }); assert.equal((evil.match(/<\/script>/g) || []).length, 1, 'only the structured-data block closes a script'); assert.ok(!evil.includes('"><script>'));
  assert.ok(!JSON.stringify(organizationLd('https://x.test')).includes('<'));
});

test('robots.txt points to the sitemap; every sitemap URL exists, is on this host and is public', async () => {
  const robots = await (await get('/robots.txt')).text(); assert.ok(robots.endsWith(`Sitemap: ${base}/sitemap.xml\n`)); for (const p of ['/admin/', '/account/', '/api/']) assert.ok(robots.includes('Disallow: ' + p));
  const r = await get('/sitemap.xml'); assert.equal(r.status, 200); assert.match(r.headers.get('content-type'), /application\/xml/); const xml = await r.text();
  assert.match(xml, /^<\?xml version="1.0" encoding="UTF-8"\?>\n<urlset xmlns="http:\/\/www.sitemaps.org\/schemas\/sitemap\/0.9">/); assert.ok(xml.trimEnd().endsWith('</urlset>'));
  const locs = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map(m => m[1]); assert.deepEqual(locs, [`${base}/`, ...LEGAL_PAGES.map(n => `${base}/legal/${n}`)]);
  for (const l of locs) { assert.ok(!/\/(admin|account|api)\b/.test(l)); const s = await get(l.slice(base.length)); assert.equal(s.status, 200, l); }
  for (const m of xml.matchAll(/<lastmod>([^<]+)<\/lastmod>/g)) assert.match(m[1], /^\d{4}-\d{2}-\d{2}$/);
});

test('policy pages get a canonical URL and nothing else changes in them', async () => {
  for (const n of LEGAL_PAGES) {
    const file = read(`legal/${n}.html`), html = await (await get(`/legal/${n}`)).text();
    assert.ok(html.includes(`<link rel="canonical" href="${base}/legal/${n}">`), n); assert.equal(html.replace(seoTags(file, { base, path: `/legal/${n}` }), ''), withUiFont(file, { policy: true }), `${n}: content unchanged apart from the shared typography link (placeholders stay as the owner left them)`);
  }
});

test('only the logo is served from assets/; private areas are marked noindex', async () => {
  const logo = await get('/assets/logo.png'); assert.equal(logo.status, 200); assert.equal(logo.headers.get('content-type'), 'image/png'); assert.ok(Buffer.from(await logo.arrayBuffer()).equals(fs.readFileSync(new URL('../assets/logo.png', import.meta.url))));
  for (const p of ['/assets/', '/assets/fonts/', '/assets/logo-email.png', '/assets/%2e%2e/.env', '/assets/../package.json', '/assets/logo.png/x']) assert.equal((await get(p)).status, 404, p);
  for (const p of ['/api/v1/catalogue?limit=1', '/admin/', '/account/', '/api/v1/me']) assert.equal((await get(p)).headers.get('x-robots-tag'), 'noindex, nofollow', p);
  for (const p of ['/', '/sitemap.xml', '/robots.txt', '/legal/terms']) assert.equal((await get(p)).headers.get('x-robots-tag'), null, p);
});
