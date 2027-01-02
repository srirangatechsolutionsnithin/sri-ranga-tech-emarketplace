// Storefront: the public single-page site (sri-ranga-emarket.html). In production Nginx serves it at "/", but the Node app also
// serves it so that `node src/server.js` / Docker on its own opens the website instead of answering {"error":"not_found"}.
// Same origin as /account, /admin and /api. Its script and style live in assets/store/*, so the CSP needs no 'unsafe-inline' (F-10).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import crypto from 'node:crypto';
import { withSeo, robotsTxt, sitemapXml } from './seo.js';
import { NAME as IMAGE_NAME, MIME as IMAGE_MIME } from '../scripts/product-images.js';
import { cdnManifest, cdnOrigin } from './cdn.js';
import { SPECIFICATION_SHARDS } from './productSpecifications.js';

const FILE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'sri-ranga-emarket.html');
export const STORE_PATHS = ['/', '/marketplace', '/marketplace/', '/catalogue', '/services', '/saved-items', '/planning-tools', '/network-audit', '/quote', '/solutions/network', '/solutions/wireless', '/solutions/server', '/solutions/cctv', '/solutions/firewall', '/solutions/small', '/solutions/growing', '/solutions/enterprise']; // /marketplace/ is where earlier deployments published it
export const STORE_CSP = "default-src 'self'; script-src 'self'; style-src 'self' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data:" + (cdnOrigin() ? ` ${cdnOrigin()}` : '') + "; connect-src 'self' https://formspree.io; frame-ancestors 'none'; base-uri 'none'";

// The page's own script and stylesheet. Only these names are served (no path from the URL reaches the filesystem).
const STORE_ASSET_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'assets', 'store');
export const STORE_ASSETS = { 'store.css': 'text/css; charset=utf-8', 'boot-loader.css': 'text/css; charset=utf-8', 'shortlist.css': 'text/css; charset=utf-8', 'shortlist.js': 'text/javascript; charset=utf-8', 'product-details.css': 'text/css; charset=utf-8', 'store-theme.js': 'text/javascript; charset=utf-8', 'page-routes.js': 'text/javascript; charset=utf-8', 'product-details.js': 'text/javascript; charset=utf-8', 'store.js': 'text/javascript; charset=utf-8', 'store-nav.js': 'text/javascript; charset=utf-8', 'store-live.js': 'text/javascript; charset=utf-8', 'logo.png': 'image/png', 'sri-ranga-favicon-48-v1.png': 'image/png', 'solution-workspace.css': 'text/css; charset=utf-8', 'solution-engine.js': 'text/javascript; charset=utf-8', 'solution-network.js': 'text/javascript; charset=utf-8', 'solution-advanced-network.js': 'text/javascript; charset=utf-8', 'solution-advanced-network-ui.js': 'text/javascript; charset=utf-8', 'solution-export.js': 'text/javascript; charset=utf-8', 'solution-systems-ui.js': 'text/javascript; charset=utf-8', 'solution-selection.js': 'text/javascript; charset=utf-8', 'solution-ux.js': 'text/javascript; charset=utf-8', 'solution-render.js': 'text/javascript; charset=utf-8', 'solution-workspace.js': 'text/javascript; charset=utf-8', 'scroll-rails.css': 'text/css; charset=utf-8', 'scroll-rails.js': 'text/javascript; charset=utf-8', 'table-pages.js': 'text/javascript; charset=utf-8', 'record-ui.css': 'text/css; charset=utf-8', 'google-sans.css': 'text/css; charset=utf-8' };
// Lazily requested, public OEM snapshots are not page script/style references.
export const SPECIFICATION_ASSETS = Object.freeze(Object.fromEntries(Array.from({ length: SPECIFICATION_SHARDS }, (_, i) => ['product-specifications-' + i + '.json', 'application/json; charset=utf-8'])));
// Reuse the repository's commercial-document fonts; requested only on PDF export.
export const REPORT_FONTS = Object.freeze({'Carlito-Regular.ttf':'font/ttf','Carlito-Bold.ttf':'font/ttf','Caladea-Bold.ttf':'font/ttf'});
// Round Sri Ranga logo used on the cover of the exported PDF/Word plans (loaded by assets/store/solution-export.js; not linked from the page).
export const REPORT_IMAGES = Object.freeze({'report-logo.png':'image/png'});
// The OCR model is loaded only on explicit request. Keep the page CSP
// unchanged: WebAssembly compilation is permitted solely in the dedicated
// same-origin worker response, never in the storefront HTML.
export const OCR_WORKER = 'planner-ocr-worker-v7.js';
export const OCR_WORKER_CSP = "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'";
export const OCR_ASSETS = Object.freeze({
  [OCR_WORKER]: 'text/javascript; charset=utf-8',
  'tesseract-core-lstm.js': 'text/javascript; charset=utf-8',
  'tesseract-core-lstm.wasm': 'application/wasm',
  'eng.traineddata.gz': 'application/gzip',
  'kan.traineddata.gz': 'application/gzip',
  'hin.traineddata.gz': 'application/gzip',
  'planner-ocr-indic-NOTICE.txt': 'text/plain; charset=utf-8',
  'planner-ocr-worker-v7.js.LICENSE.txt': 'text/plain; charset=utf-8',
  'planner-ocr-LICENSE.txt': 'text/plain; charset=utf-8',
  'planner-ocr-core-LICENSE.txt': 'text/plain; charset=utf-8',
  'planner-ocr-eng-NOTICE.txt': 'text/plain; charset=utf-8',
});
// Only the pinned Google Fonts v77 web subsets and their license are public.
export const UI_FONT_FILES=Object.freeze(['italic-arabic.woff2', 'italic-armenian.woff2', 'italic-bengali.woff2', 'italic-canadian-aboriginal.woff2', 'italic-cyrillic-ext.woff2', 'italic-cyrillic.woff2', 'italic-devanagari.woff2', 'italic-ethiopic.woff2', 'italic-georgian.woff2', 'italic-greek-ext.woff2', 'italic-greek.woff2', 'italic-gujarati.woff2', 'italic-gurmukhi.woff2', 'italic-hebrew.woff2', 'italic-kannada.woff2', 'italic-khmer.woff2', 'italic-lao.woff2', 'italic-latin-ext.woff2', 'italic-latin.woff2', 'italic-malayalam.woff2', 'italic-oriya.woff2', 'italic-sinhala.woff2', 'italic-symbols.woff2', 'italic-tamil.woff2', 'italic-telugu.woff2', 'italic-thai.woff2', 'italic-vietnamese.woff2', 'normal-arabic.woff2', 'normal-armenian.woff2', 'normal-bengali.woff2', 'normal-canadian-aboriginal.woff2', 'normal-cyrillic-ext.woff2', 'normal-cyrillic.woff2', 'normal-devanagari.woff2', 'normal-ethiopic.woff2', 'normal-georgian.woff2', 'normal-greek-ext.woff2', 'normal-greek.woff2', 'normal-gujarati.woff2', 'normal-gurmukhi.woff2', 'normal-hebrew.woff2', 'normal-kannada.woff2', 'normal-khmer.woff2', 'normal-lao.woff2', 'normal-latin-ext.woff2', 'normal-latin.woff2', 'normal-malayalam.woff2', 'normal-oriya.woff2', 'normal-sinhala.woff2', 'normal-symbols.woff2', 'normal-tamil.woff2', 'normal-telugu.woff2', 'normal-thai.woff2', 'normal-vietnamese.woff2']);
const UI_FONT_NAMES=new Set(UI_FONT_FILES);
// Public, versioned catalogue brand marks: only the bundled filenames are served.
export const BRAND_LOGOS=Object.freeze(['aruba','cisco','dell','dlink','fortinet','microsoft','mikrotik','netgear','sonicwall','sophos','teltonika','tplink','ubiquiti'].map(n=>n+'.png'));
const BRAND_LOGO_NAMES=new Set(BRAND_LOGOS);
export function mountStoreAssets(app, dir = STORE_ASSET_DIR) {
  app.get('/assets/store/:name', (req, res, next) => {
    const type = Object.hasOwn(STORE_ASSETS, req.params.name) ? STORE_ASSETS[req.params.name] : Object.hasOwn(SPECIFICATION_ASSETS, req.params.name) ? SPECIFICATION_ASSETS[req.params.name] : Object.hasOwn(OCR_ASSETS, req.params.name) ? OCR_ASSETS[req.params.name] : Object.hasOwn(REPORT_FONTS, req.params.name) ? REPORT_FONTS[req.params.name] : Object.hasOwn(REPORT_IMAGES, req.params.name) ? REPORT_IMAGES[req.params.name] : null; if (!type) return next();
    let body; try { body = fs.readFileSync(path.join(Object.hasOwn(REPORT_FONTS, req.params.name) ? path.join(dir, '..', 'fonts') : dir, req.params.name)); } catch { return next(); }
    res.set({ 'Content-Type': type, 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff', ...(req.params.name === OCR_WORKER ? { 'Content-Security-Policy': OCR_WORKER_CSP } : {}) }); res.send(body);
  });
  // The portals are served by Node while nginx publishes /assets/store from a
  // separate directory. Keep record controls on the same release as their API.
  for (const portal of ['account', 'admin']) app.get('/' + portal + '/_record-ui/:name', (req, res, next) => {
    const name = req.params.name;
    if (!['table-pages.js', 'record-ui.css'].includes(name)) return next();
    let body; try { body = fs.readFileSync(path.join(dir, name)); } catch { return next(); }
    res.set({ 'Content-Type': STORE_ASSETS[name], 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
    res.send(body);
  });
  app.get('/assets/store/fonts/google-sans/v77/:name', (req,res,next)=>{
    if(!UI_FONT_NAMES.has(req.params.name))return next();
    let body;try{body=fs.readFileSync(path.join(dir,'fonts','google-sans','v77',req.params.name));}catch{return next();}
    res.set({'Content-Type':'font/woff2','Cache-Control':'public, max-age=31536000, immutable','X-Content-Type-Options':'nosniff'}).send(body);
  });
  app.get('/assets/store/fonts/google-sans/:name',(req,res,next)=>{
    if(!['OFL.txt','TRADEMARKS.md'].includes(req.params.name))return next();
    let body;try{body=fs.readFileSync(path.join(dir,'fonts','google-sans',req.params.name));}catch{return next();}
    res.set({'Content-Type':'text/plain; charset=utf-8','Cache-Control':'no-cache','X-Content-Type-Options':'nosniff'}).send(body);
  });
  app.get('/assets/store/brand-logos/v1/:name',(req,res,next)=>{
    if(!BRAND_LOGO_NAMES.has(req.params.name))return next();
    let body;try{body=fs.readFileSync(path.join(dir,'brand-logos','v1',req.params.name));}catch{return next();}
    res.set({'Content-Type':'image/png','Cache-Control':'public, max-age=31536000, immutable','X-Content-Type-Options':'nosniff'}).send(body);
  });
}

// Product photos: assets/store/product-images/<brand>__<model>.<ext> plus manifest.json (built by scripts/product-images.js).
// Fixed, validated names only; the ?v=<sha8> in the URL changes whenever the file does, so images are cached for a year.
export function mountProductImages(app, dir = path.join(STORE_ASSET_DIR, 'product-images'), pubDir = () => process.env.ASSET_PUBLISHED_DIR) {
  // Photos come from the persistent published folder (written by the separate assets worker, mounted read-only here) when ASSET_PUBLISHED_DIR is set,
  // otherwise or when a file is not there from the copy bundled in the image, so existing URLs keep working and a worker outage changes nothing.
  // Only files named by the ACTIVE manifest are served (the published one when present, else the bundled one), so a photo that has not been
  // approved for storefront use cannot be fetched by URL either, even if the file is sitting in the folder.
  const refCache = new Map();
  const refs = (mf) => {
    let t; try { t = fs.statSync(mf).mtimeMs; } catch { return null; }
    const c = refCache.get(mf); if (c && c.t === t) return c.set;
    const set = new Set(); try { const m = JSON.parse(fs.readFileSync(mf, 'utf8')); for (const r of Object.values(m.i || {})) set.add(r[0]); for (const l of Object.values(m.s || {})) for (const r of l) set.add(r[1]); } catch { /* unreadable manifest = nothing is served */ }
    refCache.set(mf, { t, set }); return set;
  };
  const read = (n, isManifest) => {
    const pub = pubDir(), pm = pub && path.join(pub, 'manifest.json');
    const active = pm && refs(pm) ? pm : path.join(dir, 'manifest.json');
    if (isManifest) { try { const buf = fs.readFileSync(active); const t = active === pm ? cdnManifest(buf, pub) : null; return t ? Buffer.from(t) : buf; } catch { return null; } }
    if (!refs(active)?.has(n)) return null;
    for (const f of pub ? [path.join(pub, 'files', n), path.join(dir, n)] : [path.join(dir, n)]) { try { return fs.readFileSync(f); } catch { /* next */ } }
    return null;
  };
  app.get('/assets/store/product-images/:name', (req, res, next) => {
    const n = String(req.params.name), isManifest = n === 'manifest.json';
    if (!isManifest && !IMAGE_NAME.test(n)) return next();
    const body = read(n, isManifest); if (!body) return next();
    res.set({ 'Content-Type': isManifest ? 'application/json; charset=utf-8' : IMAGE_MIME[n.split('.').pop()], 'Cache-Control': isManifest ? 'no-cache' : 'public, max-age=31536000, immutable', 'X-Content-Type-Options': 'nosniff' }); res.send(body);
  });
}

// Build id: a short hash of the page and its script/style files. It is written into <meta name="emarket-build"> and appended
// as ?v=<id> to the asset links, so (a) a browser can never keep using an old stylesheet after a deploy and (b) anyone can see
// which build is live (view-source, or document.querySelector('meta[name=emarket-build]').content).
export function buildId(rawHtml, dir = STORE_ASSET_DIR) {
  const h = crypto.createHash('sha256').update(rawHtml);
  for (const n of [...Object.keys(STORE_ASSETS), ...Object.keys(SPECIFICATION_ASSETS)]) { try { h.update(fs.readFileSync(path.join(dir, n))); } catch { h.update('missing:' + n); } }
  for (const n of Object.keys(REPORT_FONTS)) { try { h.update(fs.readFileSync(path.join(dir, '..', 'fonts', n))); } catch { h.update('missing:' + n); } }
  for (const n of Object.keys(REPORT_IMAGES)) { try { h.update(fs.readFileSync(path.join(dir, n))); } catch { h.update('missing:' + n); } }
  return h.digest('hex').slice(0, 10);
}
// Apply presentation at render time rather than rewriting business/policy source text.
const UI_FONT_HEAD = '<link rel="preload" as="font" type="font/woff2" href="/assets/store/fonts/google-sans/v77/normal-latin.woff2" crossorigin><link rel="stylesheet" href="/assets/store/google-sans.css">';
export function withUiFont(html,{policy=false}={}) {
  if(html.includes('/assets/store/google-sans.css')) return html;
  if(policy) return html.replace('</head>',UI_FONT_HEAD+'</head>');
  return html.replace(/<link rel="preconnect" href="https:\/\/fonts\.googleapis\.com"><link rel="preconnect" href="https:\/\/fonts\.gstatic\.com" crossorigin>\s*/,'')
    .replace(/<link href="https:\/\/fonts\.googleapis\.com\/css2\?[^"]+" rel="stylesheet">/,UI_FONT_HEAD);
}
// Inject shared record controls at render time: keep the existing business
// template unchanged. Both asset URLs receive the same build fingerprint.
const UI_RECORD_HEAD = '<link rel="stylesheet" href="/assets/store/record-ui.css"><script src="/assets/store/table-pages.js"></script>';
const withRecordUi = html => html.includes('/assets/store/record-ui.css') ? html : html.replace('</head>', UI_RECORD_HEAD + '</head>');
// Keep the business template unchanged; only recognized page links are rewritten.
// The deployment publisher applies the same mapping before adding build versions.
const PAGE_LINKS = Object.freeze({"home": "/", "products": "/catalogue", "services": "/services", "saved": "/saved-items", "tools": "/planning-tools", "solutions": "/planning-tools", "audit": "/network-audit", "quote": "/quote", "solution-network": "/solutions/network", "solution-wireless": "/solutions/wireless", "solution-server": "/solutions/server", "solution-cctv": "/solutions/cctv", "solution-firewall": "/solutions/firewall", "solution-small": "/solutions/small", "solution-growing": "/solutions/growing", "solution-enterprise": "/solutions/enterprise"});
export function withPageRoutes(html) {
  if (!html.includes('/assets/store/page-routes.js')) html = html.replace('<script src="/assets/store/store-theme.js"></script>', '$&<script src="/assets/store/page-routes.js"></script>');
  return html.replace(/href="#([a-z-]+)"/g, (match, key) => Object.hasOwn(PAGE_LINKS, key) ? 'href="' + PAGE_LINKS[key] + '"' : match);
}
export const stampBuild = (html, id) => withRecordUi(withUiFont(withPageRoutes(html))).replace('name="emarket-build" content=""', `name="emarket-build" content="${id}"`).replace(/(\/assets\/store\/[\w.-]+)"/g, `$1?v=${id}"`);

let cache = null;
// Reads the page once. The account link meta is filled in so "Continue in my account" works on this origin.
export function storefrontHtml(file = FILE) {
  if (cache && cache.file === file) return cache.html;
  const raw = fs.readFileSync(file, 'utf8');
  const html = stampBuild(raw, buildId(raw)).replace('name="emarket-account" content=""', 'name="emarket-account" content="/account/"');
  cache = { file, html };
  return html;
}

// Policy pages (legal/*.html). Nginx serves them in production; this lets `node src/server.js` / Docker alone serve them too, so the
// footer and consent links never 404. Only these six names are served (no path from the URL ever reaches the filesystem).
const LEGAL_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'legal');
export const LEGAL_PAGES = ['terms', 'privacy', 'refund-cancellation', 'shipping', 'pricing', 'contact'];
export const LEGAL_CSP = "default-src 'none'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
export function mountLegal(app, dir = LEGAL_DIR, base = '') {
  app.get('/legal/:name', (req, res, next) => {
    const name = String(req.params.name).replace(/\.html$/, '');
    if (!LEGAL_PAGES.includes(name)) return next();
    let html; try { html = fs.readFileSync(path.join(dir, name + '.html'), 'utf8'); } catch { return next(); }
    html = withUiFont(html,{policy:true});
    if (base) html = withSeo(html, { base, path: `/legal/${name}` });
    res.set({ 'Content-Type': 'text/html; charset=utf-8', 'Content-Security-Policy': LEGAL_CSP, 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'strict-origin-when-cross-origin' });
    res.send(html);
  });
}

// Crawler and security-contact files. robots.txt keeps private areas out of search indexes (they are also noindex and need a sign-in); it is not an access control.
export const ROBOTS = 'User-agent: *\nAllow: /\nDisallow: /admin/\nDisallow: /account/\nDisallow: /api/\n';
// RFC 9116: Expires is required and must be under a year away, so it is computed per request (never stale, never missing).
export const securityTxt = ({ now = new Date(), contact, base = '' }) => `Contact: ${contact}\nExpires: ${new Date(now.getTime() + 180 * 864e5).toISOString().replace(/\.\d+Z$/, 'Z')}\nPreferred-Languages: en\nCanonical: ${base}/.well-known/security.txt\n`;
export function mountWellKnown(app, { base = '', contact }) {
  if (!contact) return; // security.txt without a Contact line is invalid, so serve nothing rather than a broken file
  const txt = body => (_q, res) => { res.set({ 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'public, max-age=3600', 'X-Content-Type-Options': 'nosniff' }); res.send(body()); };
  app.get('/robots.txt', txt(() => robotsTxt(ROBOTS, base)));
  app.get('/.well-known/security.txt', txt(() => securityTxt({ contact, base })));
}

const LOGO = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'assets', 'logo.png');
const ICON = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'assets', 'favicon.ico');
const day = f => { try { return fs.statSync(f).mtime.toISOString().slice(0, 10); } catch { return undefined; } };
// sitemap.xml lists the public pages that really exist (storefront and policy pages) with their real file dates; the storefront is one page with
// multiple interactive views of one canonical storefront document. Only its canonical root is listed, not duplicate interactive views.
export function mountSeo(app, { base, file = FILE, legalDir = LEGAL_DIR, logo = LOGO, icon = ICON }) {
  app.get('/sitemap.xml', async (req, res, next) => {
    let extra = []; try { extra = req.app.locals.sitemapExtra ? await req.app.locals.sitemapExtra() : []; } catch (err) { return next(err); } // other modules (product pages) add their URLs here
    const pages = [{ path: '/', lastmod: day(file) }, ...LEGAL_PAGES.filter(n => fs.existsSync(path.join(legalDir, n + '.html'))).map(n => ({ path: `/legal/${n}`, lastmod: day(path.join(legalDir, n + '.html')) })), ...extra];
    res.set({ 'Content-Type': 'application/xml; charset=utf-8', 'Cache-Control': 'public, max-age=3600', 'X-Content-Type-Options': 'nosniff' }); res.send(sitemapXml(base, pages));
  });
  // Crawlers and browsers ask for /favicon.ico with no page context; Google also uses it when a page declares no usable icon.
  app.get('/favicon.ico', (_q, res, next) => { if (!fs.existsSync(icon)) return next(); res.set({ 'Content-Type': 'image/x-icon', 'Cache-Control': 'public, max-age=86400', 'X-Content-Type-Options': 'nosniff' }); res.sendFile(icon, { dotfiles: 'deny' }); });
  app.get('/assets/logo.png', (_q, res, next) => { if (!fs.existsSync(logo)) return next(); res.set({ 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=86400', 'X-Content-Type-Options': 'nosniff' }); res.sendFile(logo, { dotfiles: 'deny' }); });
}

const seoCache = new Map(); // storefront page with its sharing tags added, built once per host
const seoHtml = (html, base) => { const k = base + '|' + html.length; if (!seoCache.has(k)) seoCache.set(k, withSeo(html, { base, path: '/', ld: true })); return seoCache.get(k); };


// Exact frontend shells only. The caller installs portal-specific CSP, no-store and noindex first.
export const PORTAL_PAGE_PATHS = Object.freeze({
  account: Object.freeze(['/account/home', '/account/notifications', '/account/request-quote', '/account/requests', '/account/quotations', '/account/orders', '/account/invoices', '/account/requirements', '/account/network-assessment', '/account/support', '/account/warranty-amc', '/account/team', '/account/profile', '/account/verification', '/account/agreements', '/account/privacy']),
  admin: Object.freeze(['/admin/overview', '/admin/rfqs-quotations', '/admin/orders-invoices', '/admin/customers', '/admin/organisations', '/admin/assessments', '/admin/payments', '/admin/products', '/admin/vendors', '/admin/stock', '/admin/supplier-prices', '/admin/photos', '/admin/goods-receipts', '/admin/support', '/admin/warranty-amc', '/admin/solution-engineering', '/admin/framework', '/admin/reports', '/admin/audit-log', '/admin/gst-review', '/admin/agreements', '/admin/audit-log-requests', '/admin/compliance'])
});
export function mountPortalPages(app, adminDir) {
  // These are static document routes, not data endpoints. Use the same
  // middleware model as express.static, with an explicit path allowlist.
  app.use((req, res, next) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return next();
    const clean = req.path.replace(/\/$/, '');
    const area = Object.keys(PORTAL_PAGE_PATHS).find(k => PORTAL_PAGE_PATHS[k].includes(clean));
    if (!area) return next();
    if (req.path !== clean) {
      const query = req.originalUrl.indexOf('?');
      return res.redirect(308, clean + (query < 0 ? '' : req.originalUrl.slice(query)));
    }
    const directory = area === 'admin' ? adminDir : path.join(adminDir, '..', 'account');
    res.sendFile(path.join(directory, 'index.html'), { dotfiles: 'deny' });
  });
}

export function mountStorefront(app, file = FILE, wellKnown = null) {
  mountLegal(app, undefined, wellKnown?.base);
  mountStoreAssets(app);
  mountProductImages(app);
  if (wellKnown) mountWellKnown(app, wellKnown);
  if (wellKnown?.base) mountSeo(app, { base: wellKnown.base, file });
  const shell = (_q, res, next) => {
    let html; try { html = storefrontHtml(file); } catch { return next(); } // file not present in this build: fall through to the normal 404
    if (wellKnown?.base) html = seoHtml(html, wellKnown.base);
    res.set({ 'Content-Type': 'text/html; charset=utf-8', 'Content-Security-Policy': STORE_CSP, 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff' });
    res.send(html);
  };
  app.get(STORE_PATHS.slice(0, 3), shell);
  const cleanPages = new Set(STORE_PATHS.slice(3));
  app.use((req, res, next) => {
    if ((req.method === 'GET' || req.method === 'HEAD') && cleanPages.has(req.path.replace(/\/$/, ''))) return shell(req,res,next);
    next();
  });
}
