// Server-rendered public product pages: /products (index by category) and /products/:sku. They read the catalogue table, so a page exists only for
// a product that really is in the catalogue and active. Nothing is invented: no stock claims, no star ratings, and no schema.org Offer, because the
// listed price is indicative and the confirmed price is the quotation (a structured "price" would claim more than we promise).
import { withSeo, attr, ldScript, BUSINESS } from './seo.js';
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { LEGAL_PAGES } from './storefront.js';
import { productSpecifications, documentLabel } from './productSpecifications.js';
const IMG_MANIFEST = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'assets', 'store', 'product-images', 'manifest.json');
let imgCache = { t: -1, m: { i: {} } };
// SKU -> { url, w, h } from the verified manifest (scripts/product-images.js); absent file or SKU means the page simply has no photo.
export function productImage(sku, file) {
  const pub = process.env.ASSET_PUBLISHED_DIR;
  file ??= pub && fs.existsSync(path.join(pub, 'manifest.json')) ? path.join(pub, 'manifest.json') : IMG_MANIFEST;
  try { const t = fs.statSync(file).mtimeMs; if (file !== imgCache.f || t !== imgCache.t) imgCache = { f: file, t, m: JSON.parse(fs.readFileSync(file, 'utf8')) }; } catch { return null; }
  const r = imgCache.m.i?.[sku]; return r ? { url: `${imgCache.m.base}${r[0]}?v=${r[3]}`, w: r[1], h: r[2] } : null;
}
// Extra photos of a product: manifest ids "<SKU>.g2" .. ".g6" (see assets-worker/catalogue.js). Shown only when the main photo is also approved and live.
export function productGallery(sku, file) {
  if (!productImage(sku, file)) return [];
  const out = []; for (let n = 2; n <= 6; n++) { const g = productImage(`${sku}.g${n}`, file); if (g) out.push({ ...g, n }); }
  return out;
}
const STORE_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'assets', 'store');
const CSS = path.join(STORE_DIR, 'product-page.css');
// Share the actual storefront style and its saved light/dark preference. Only the
// exact theme and reference helpers may execute here (CSP hash + SRI); no storefront/cart JS.
const hashFile = (name, encoding) => createHash('sha256').update(fs.readFileSync(path.join(STORE_DIR, name))).digest(encoding);
const assetVersion = name => hashFile(name, 'hex').slice(0, 12);
const FONT_VERSION=assetVersion('google-sans.css'), COMMON_VERSION = assetVersion('store.css'), PAGE_VERSION = assetVersion('product-page.css'), LOGO_VERSION = assetVersion('logo.png');
const THEME_HASH = 'sha256-' + hashFile('store-theme.js', 'base64');
const REFERENCE_HASH = 'sha256-' + hashFile('table-pages.js', 'base64');
const REFERENCE_VERSION = assetVersion('table-pages.js'), RECORD_STYLE_VERSION = assetVersion('record-ui.css');
export const PRODUCT_CSP = `default-src 'none'; script-src '${THEME_HASH}' '${REFERENCE_HASH}'; style-src 'self' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; object-src 'none'`;
const SKU = /^[A-Za-z0-9._-]{1,60}$/;
const e = attr;
const inr = p => '₹' + (Number(p) / 100).toLocaleString('en-IN', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
const dayText = d => new Date(d + 'T00:00:00Z').toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const clip = (s, n) => { s = String(s).replace(/\s+/g, ' ').trim(); return s.length <= n ? s : s.slice(0, n - 1).replace(/\s+\S*$/, '') + '…'; };
const slug = s => String(s ?? 'other').toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'other';
const LEGAL_LABEL = { terms: 'Terms', privacy: 'Privacy', 'refund-cancellation': 'Refunds and cancellation', shipping: 'Shipping', pricing: 'Pricing', contact: 'Contact' };

const priceBlock = p => {
  if (p.price_type === 'indicative') return `<p class="price"><span class="amt">${e(inr(p.list_price_paise))}</span> <span class="note">indicative price, excluding GST (${e(p.gst_bps / 100)}% GST is added on your quotation)</span></p>` + (p.price_verified_on ? `<p class="fine">Price last checked on ${e(dayText(p.price_verified_on))}. The confirmed price is the one on your quotation.</p>` : '<p class="fine">The confirmed price is the one on your quotation.</p>');
  if (p.price_type === 'contact_availability') return '<p class="price"><span class="amt">Contact us for availability</span></p><p class="fine">We confirm availability and price before quoting.</p>';
  return '<p class="price"><span class="amt">Price on quotation</span></p><p class="fine">Send a request and we will quote this item with GST.</p>';
};
const shell = ({ title, description, body, robots = '' }) => `<!doctype html>
<html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="theme-color" content="#FFF8EA">
<title>${e(title)}</title><meta name="description" content="${e(description)}">${robots ? `<meta name="robots" content="${robots}">` : ''}
<link rel="icon" type="image/png" sizes="64x64" href="/assets/store/sri-ranga-favicon-64-v1.png">
<link rel="preload" as="font" type="font/woff2" href="/assets/store/fonts/google-sans/v77/normal-latin.woff2" crossorigin>
<link rel="stylesheet" href="/assets/store/google-sans.css?v=${FONT_VERSION}">
<link rel="stylesheet" href="/assets/store/store.css?v=${COMMON_VERSION}">
<link rel="stylesheet" href="/products/static/page.css?v=${PAGE_VERSION}">
<script src="/assets/store/store-theme.js" integrity="${THEME_HASH}"></script>
<link rel="stylesheet" href="/assets/store/record-ui.css?v=${RECORD_STYLE_VERSION}">
<script defer src="/assets/store/table-pages.js?v=${REFERENCE_VERSION}" integrity="${REFERENCE_HASH}"></script>
</head><body class="pp-page">
<a class="skip" href="#main">Skip to main content</a>
<header class="site pp-site">
  <div class="bar"><div class="wrap pp-bar">
    <a class="brand pp-brand" href="/" aria-label="Sri Ranga Tech Emarket home"><img src="/assets/store/logo.png?v=${LOGO_VERSION}" alt="Sri Ranga Tech Solutions logo" width="44" height="44"><span><b>Sri Ranga</b><small>Tech eMarket</small></span></a>
    <div class="pp-head-actions"><a class="btn o" href="/account/">My account</a><a class="btn" href="/quote">Quote basket</a></div>
  </div></div>
  <div class="pp-navstrip"><nav class="wrap pp-nav" aria-label="Main"><a href="/">Home</a><a href="/products" aria-current="page">Products</a><a href="/catalogue">Search &amp; compare</a><a href="/planning-tools">Solutions</a><a href="/services">Services</a><a href="/planning-tools">Planning tools</a></nav></div>
</header>
<main id="main" class="wrap pp-main">${body}</main>
<footer class="pp-foot"><div class="wrap pp-foot-inner"><div><div class="fbrand"><img src="/assets/store/logo.png?v=${LOGO_VERSION}" alt="" width="52" height="52"><span><b>Sri Ranga</b><small>Tech eMarket</small></span></div><p>${e(BUSINESS.name)}, ${e(BUSINESS.street)}, ${e(BUSINESS.locality)}, ${e(BUSINESS.region)} ${e(BUSINESS.postal)}. Phone ${e(BUSINESS.phone)}.</p></div><nav aria-label="Policies">${LEGAL_PAGES.map(n => `<a href="/legal/${n}">${e(LEGAL_LABEL[n] ?? n)}</a>`).join('')}</nav></div></footer>
</body></html>`;

function technicalBlock(p, t) {
  if (p.kind !== 'product') return '';
  const groups = new Map();
  for (const fact of t?.specifications || []) (groups.get(fact.group) ?? groups.set(fact.group, []).get(fact.group)).push(fact);
  const documents = [
    ...(p.has_datasheet ? [`<li><a href="/api/v1/catalogue/${encodeURIComponent(p.sku)}/datasheet">Attached datasheet (PDF)</a></li>`] : []),
    ...(t?.documents || []).map(d => `<li><a href="${e(d.url)}" target="_blank" rel="noopener noreferrer">${e(d.title)}</a> <span class="note">· ${e(documentLabel(d.kind))}</span></li>`),
  ];
  if (!t && !documents.length) return '';
  return `<section class="pp-panel" aria-labelledby="tech"><h2 id="tech">Technical specifications</h2>
${t ? `<p class="fine">Manufacturer documentation reviewed ${e(dayText(t.reviewedOn))}. Actual performance depends on configuration and test conditions.</p>${[...groups].map(([heading, facts]) => `<h3 class="tech-group">${e(heading)}</h3><dl class="tech-facts">${facts.map(({label,value}) => `<div><dt>${e(label)}</dt><dd>${e(value)}</dd></div>`).join('')}</dl>`).join('')}` : '<p class="fine">Detailed specifications are available on request.</p>'}
</section><section class="pp-panel" aria-labelledby="documents"><h2 id="documents">Manufacturer documentation</h2><ul class="list pp-docs">${documents.join('')}</ul></section>
${t ? `<section class="pp-panel" aria-labelledby="ordering"><h2 id="ordering">Confirm before ordering</h2><p class="fine">Check the exact hardware revision, regional options and licence or support terms. Unlisted measurements are not verified.</p><ul class="list">${t.checklist.map(v=>`<li>${e(v)}</li>`).join('')}</ul></section>` : ''}`;
}
export function renderProduct(p, related, base, img = productImage(p.sku), gallery = img ? productGallery(p.sku) : []) {
  const name = p.name, desc = p.description || [p.brand, p.model, p.section].filter(Boolean).join(' ');
  const meta = clip(`${name}${p.model && !name.includes(p.model) ? ' (' + p.model + ')' : ''}. ${desc}. Request a GST-ready quotation from ${BUSINESS.name}, ${BUSINESS.locality}.`, 158);
  const facts = [['Brand', p.brand], ['Model', p.model], ['Category', p.section], ['SKU', p.sku], ['HSN/SAC', p.hsn_sac], ['GST rate', p.gst_bps != null ? p.gst_bps / 100 + '%' : null], ['Warranty', /^not stated/i.test(p.warranty ?? '') ? null : p.warranty]].filter(([, v]) => v); // seed text meaning "unknown" is not shown as a fact
  const crumbs = [['Home', '/'], ['Products', '/products'], [p.section || 'Other', '/products#' + slug(p.section)], [name, `/products/${encodeURIComponent(p.sku)}`]];
  const t = productSpecifications(p);
  const hasTechnical = p.kind === 'product' && (t || p.has_datasheet);
  const photo = img ? `<div class="pp-photos"><figure class="shot"><img src="${e(img.url)}" width="${e(img.w)}" height="${e(img.h)}" alt="${e(name)} product photo" decoding="async"></figure>${gallery.length ? `<ul class="more-shots" aria-label="More photos of ${e(name)}">${gallery.map(g => `<li><a href="${e(g.url)}"><img src="${e(g.url)}" width="${e(g.w)}" height="${e(g.h)}" alt="${e(name)} photo ${e(g.n)}" loading="lazy" decoding="async"></a></li>`).join('')}</ul>` : ''}</div>` : '';
  const body = `<nav class="crumbs" aria-label="Breadcrumb">${crumbs.slice(0, 3).map(([label, href]) => `<a href="${e(href)}">${e(label)}</a>`).join(' / ')} / <span aria-current="page">${e(name)}</span></nav>
<article class="product pp-product">
  <div class="pp-panel pp-summary">
    <div class="pp-title"><p class="kicker">${e(p.section || 'Product catalogue')}</p><h1>${e(name)}</h1>${p.brand ? `<p class="by">${e(p.brand)}${p.model ? ' · ' + e(p.model) : ''}</p>` : ''}</div>
    <div class="pp-hero${img ? '' : ' pp-no-photo'}">${photo}<div class="pp-purchase"><section class="pp-overview" aria-labelledby="overview"><h2 id="overview">Product overview</h2><p class="desc">${e(desc)}</p></section>
    <div class="pp-price-block">${priceBlock(p)}${p.min_order_qty > 1 ? `<p class="fine">Minimum order: ${e(p.min_order_qty)} units.</p>` : ''}<p class="fine">Availability and delivery time are confirmed on your quotation.</p>
    <p class="cta"><a class="btn" href="/account/request-quote">Request a quotation</a> <a class="btn o" href="/catalogue">Compare other products</a></p></div></div></div>
  </div>
  <nav class="pp-jumps" aria-label="Product information"><a href="#overview">Overview</a><a href="#commercial">Details</a>${hasTechnical ? '<a href="#tech">Specifications</a><a href="#documents">Documents</a>' : ''}${t ? '<a href="#ordering">Ordering</a>' : ''}</nav>
  <section class="pp-panel" aria-labelledby="commercial"><h2 id="commercial">Commercial details</h2><dl class="facts">${facts.map(([k, v]) => `<div><dt>${e(k)}</dt><dd>${e(v)}</dd></div>`).join('')}</dl></section>${technicalBlock(p, t)}
</article>
${related.length ? `<section class="pp-panel pp-related" aria-labelledby="rel"><h2 id="rel">More in ${e(p.section || 'this catalogue')}</h2><ul class="list pp-links">${related.map(r => `<li><a href="/products/${encodeURIComponent(r.sku)}">${e(r.name)}</a></li>`).join('')}</ul></section>` : ''}`;
  let html = shell({ title: clip(`${name} | Sri Ranga Tech Emarketplace`, 70), description: meta, body });
  if (base) {
    const url = `${base}/products/${encodeURIComponent(p.sku)}`;
    const ld = [{ '@context': 'https://schema.org', '@type': p.kind === 'service' ? 'Service' : 'Product', name, description: desc, url, ...(p.kind === 'service' ? { provider: { '@type': 'Organization', name: BUSINESS.name, url: base } } : { sku: p.sku, ...(img ? { image: base + img.url } : {}), ...(p.brand ? { brand: { '@type': 'Brand', name: p.brand } } : {}), ...(p.model ? { mpn: p.model, model: p.model } : {}), ...(p.section ? { category: p.section } : {}) }) },
      { '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: crumbs.map(([t, h], i) => ({ '@type': 'ListItem', position: i + 1, name: t, item: base + h })) }];
    html = withSeo(html, { base, path: `/products/${encodeURIComponent(p.sku)}` }).replace('</head>', ld.map(ldScript).join('') + '</head>');
  }
  return html;
}
export function renderIndex(rows, base) {
  const by = new Map(); for (const r of rows) { const k = r.section || 'Other'; (by.get(k) ?? by.set(k, []).get(k)).push(r); }
  const body = `<div class="pp-panel pp-index-title"><h1>Networking, security and IT products</h1><p class="desc">Products and services available through ${e(BUSINESS.name)}. Prices shown are indicative; every order is confirmed by a GST-ready quotation.</p></div>
<nav class="sections" aria-label="Categories">${[...by.keys()].map(k => `<a href="#${e(slug(k))}">${e(k)}</a>`).join('')}</nav>
${[...by].map(([k, list]) => `<section class="pp-panel pp-index-section" aria-labelledby="s-${e(slug(k))}"><h2 id="${e(slug(k))}"><span id="s-${e(slug(k))}">${e(k)}</span></h2><ul class="list pp-links">${list.map(r => `<li><a href="/products/${encodeURIComponent(r.sku)}">${e(r.name)}</a>${r.price_type === 'indicative' ? ` <span class="note">from ${e(inr(r.list_price_paise))} (indicative)</span>` : ''}</li>`).join('')}</ul></section>`).join('')}`;
  const html = shell({ title: 'Products | Sri Ranga Tech Emarketplace', description: `Networking, wireless, security and IT products and services from ${BUSINESS.name}, ${BUSINESS.locality}. Request a GST-ready quotation.`, body });
  return base ? withSeo(html, { base, path: '/products' }) : html;
}

export function mountProductPages(app, { pool, base = '' }) {
  const send = (res, code, html) => { res.status(code).set({ 'Content-Type': 'text/html; charset=utf-8', 'Content-Security-Policy': PRODUCT_CSP, 'Cache-Control': 'public, max-age=300', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'strict-origin-when-cross-origin' }).send(html); };
  const gone = res => send(res.set('X-Robots-Tag', 'noindex'), 404, shell({ title: 'Product not found | Sri Ranga Tech Emarketplace', robots: 'noindex', description: 'This product is not in the catalogue.', body: '<section class="pp-panel"><h1>Product not found</h1><p class="desc">This product is not in our catalogue.</p><p class="cta"><a class="btn" href="/products">See all products</a></p></section>' }));
  const COLS = 'sku,kind,section,brand,model,name,description,hsn_sac,gst_bps,list_price_paise,price_type,price_verified_on::text AS price_verified_on,warranty,min_order_qty,(datasheet_file_id IS NOT NULL) AS has_datasheet';
  app.use('/products', (req, res, next) => { try { decodeURIComponent(req.path); } catch { return gone(res); } next(); }); // a malformed %-sequence is a missing page, not a server error
  app.get('/products/static/page.css', (_q, res, next) => { let css; try { css = fs.readFileSync(CSS); } catch { return next(); } res.set({ 'Content-Type': 'text/css; charset=utf-8', 'Cache-Control': 'public, max-age=3600', 'X-Content-Type-Options': 'nosniff' }).send(css); });
  app.get('/products', async (_q, res, next) => { try { send(res, 200, renderIndex((await pool.query(`SELECT ${COLS} FROM products WHERE active ORDER BY section NULLS LAST, name, sku LIMIT 1000`)).rows, base)); } catch (err) { next(err); } });
  app.get('/products/:sku', async (req, res, next) => {
    try {
      if (!SKU.test(req.params.sku)) return gone(res);
      const p = (await pool.query(`SELECT ${COLS} FROM products WHERE active AND sku=$1`, [req.params.sku])).rows[0]; if (!p) return gone(res);
      const related = p.section ? (await pool.query('SELECT sku,name FROM products WHERE active AND section=$1 AND sku<>$2 ORDER BY name, sku LIMIT 6', [p.section, p.sku])).rows : [];
      send(res, 200, renderProduct(p, related, base));
    } catch (err) { next(err); }
  });
  return async () => (await pool.query('SELECT sku FROM products WHERE active ORDER BY sku LIMIT 49000')).rows.map(r => ({ path: `/products/${encodeURIComponent(r.sku)}` })); // for the sitemap
}
