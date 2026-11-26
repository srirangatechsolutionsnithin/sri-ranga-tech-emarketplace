// Storefront: the public single-page site (sri-ranga-emarket.html). In production Nginx serves it at "/", but the Node app also
// serves it so that `node src/server.js` / Docker on its own opens the website instead of answering {"error":"not_found"}.
// Same origin as /account, /admin and /api. Its CSP differs from those pages because the storefront uses inline script/style.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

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
export function mountLegal(app, dir = LEGAL_DIR) {
  app.get('/legal/:name', (req, res, next) => {
    const name = String(req.params.name).replace(/\.html$/, '');
    if (!LEGAL_PAGES.includes(name)) return next();
    let html; try { html = fs.readFileSync(path.join(dir, name + '.html'), 'utf8'); } catch { return next(); }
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
  app.get('/robots.txt', txt(() => ROBOTS));
  app.get('/.well-known/security.txt', txt(() => securityTxt({ contact, base })));
}

export function mountStorefront(app, file = FILE, wellKnown = null) {
  mountLegal(app);
  if (wellKnown) mountWellKnown(app, wellKnown);
  app.get(STORE_PATHS, (_q, res, next) => {
    let html; try { html = storefrontHtml(file); } catch { return next(); } // file not present in this build: fall through to the normal 404
    res.set({ 'Content-Type': 'text/html; charset=utf-8', 'Content-Security-Policy': STORE_CSP, 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff' });
    res.send(html);
  });
}
