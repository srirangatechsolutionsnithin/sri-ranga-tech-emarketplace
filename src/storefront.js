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

export function mountStorefront(app, file = FILE) {
  app.get(STORE_PATHS, (_q, res, next) => {
    let html; try { html = storefrontHtml(file); } catch { return next(); } // file not present in this build: fall through to the normal 404
    res.set({ 'Content-Type': 'text/html; charset=utf-8', 'Content-Security-Policy': STORE_CSP, 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff' });
    res.send(html);
  });
}
