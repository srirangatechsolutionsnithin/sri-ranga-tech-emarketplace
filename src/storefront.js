// Storefront: the public single-page site (sri-ranga-emarket.html). In production Nginx serves it at "/", but the Node app also
// serves it so that `node src/server.js` / Docker on its own opens the website instead of answering {"error":"not_found"}.
// Same origin as /account, /admin and /api. Its CSP differs from those pages because the storefront uses inline script/style.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { withSeo, robotsTxt, sitemapXml } from './seo.js';

const FILE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'sri-ranga-emarket.html');
export const STORE_PATHS = ['/', '/marketplace', '/marketplace/']; // /marketplace/ is where earlier deployments published it
export const STORE_CSP = "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self' data:; connect-src 'self' https://formspree.io; frame-ancestors 'none'; base-uri 'none'";

let cache = null;
// Reads the page once. The account link meta is filled in so "Continue in my account" works on this origin.
export function storefrontHtml(file = FILE) {
  if (cache && cache.file === file) return cache.html;
  const html = fs.readFileSync(file, 'utf8').replace('name="emarket-account" content=""', 'name="emarket-account" content="/account/"');
  cache = { file, html };
  return html;
}

// Policy pages (legal/*.html). Nginx serves them in production; this lets `node src/server.js` / Docker alone serve them too, so the
// footer and consent links never 404. Only these six names are served (no path from the URL ever reaches the filesystem).
const LEGAL_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'legal');
export const LEGAL_PAGES = ['terms', 'privacy', 'refund-cancellation', 'shipping', 'pricing', 'contact'];
export const LEGAL_CSP = "default-src 'none'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
export function mountLegal(app, dir = LEGAL_DIR, base = '') {
  app.get('/legal/:name', (req, res, next) => {
    const name = String(req.params.name).replace(/\.html$/, '');
    if (!LEGAL_PAGES.includes(name)) return next();
    let html; try { html = fs.readFileSync(path.join(dir, name + '.html'), 'utf8'); } catch { return next(); }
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
const day = f => { try { return fs.statSync(f).mtime.toISOString().slice(0, 10); } catch { return undefined; } };
// sitemap.xml lists the public pages that really exist (storefront and policy pages) with their real file dates; the storefront is one page with
// #-routes, which search engines treat as a single URL. /assets/logo.png is the only file served from assets/ (for sharing previews and structured data).
export function mountSeo(app, { base, file = FILE, legalDir = LEGAL_DIR, logo = LOGO }) {
  app.get('/sitemap.xml', (_q, res) => {
    const pages = [{ path: '/', lastmod: day(file) }, ...LEGAL_PAGES.filter(n => fs.existsSync(path.join(legalDir, n + '.html'))).map(n => ({ path: `/legal/${n}`, lastmod: day(path.join(legalDir, n + '.html')) }))];
    res.set({ 'Content-Type': 'application/xml; charset=utf-8', 'Cache-Control': 'public, max-age=3600', 'X-Content-Type-Options': 'nosniff' }); res.send(sitemapXml(base, pages));
  });
  app.get('/assets/logo.png', (_q, res, next) => { if (!fs.existsSync(logo)) return next(); res.set({ 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=86400', 'X-Content-Type-Options': 'nosniff' }); res.sendFile(logo, { dotfiles: 'deny' }); });
}

const seoCache = new Map(); // storefront page with its sharing tags added, built once per host
const seoHtml = (html, base) => { const k = base + '|' + html.length; if (!seoCache.has(k)) seoCache.set(k, withSeo(html, { base, path: '/', ld: true })); return seoCache.get(k); };

export function mountStorefront(app, file = FILE, wellKnown = null) {
  mountLegal(app, undefined, wellKnown?.base);
  if (wellKnown) mountWellKnown(app, wellKnown);
  if (wellKnown?.base) mountSeo(app, { base: wellKnown.base, file });
  app.get(STORE_PATHS, (_q, res, next) => {
    let html; try { html = storefrontHtml(file); } catch { return next(); } // file not present in this build: fall through to the normal 404
    if (wellKnown?.base) html = seoHtml(html, wellKnown.base);
    res.set({ 'Content-Type': 'text/html; charset=utf-8', 'Content-Security-Policy': STORE_CSP, 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff' });
    res.send(html);
  });
}
