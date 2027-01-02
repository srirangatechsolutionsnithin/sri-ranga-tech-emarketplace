// The website must open at "/" when the Node app runs on its own (it used to answer {"error":"not_found"}).
import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { robotsTxt } from '../src/seo.js';
import { mountStorefront, mountLegal, mountWellKnown, securityTxt, ROBOTS, storefrontHtml, STORE_PATHS, STORE_CSP, LEGAL_PAGES, LEGAL_CSP } from '../src/storefront.js';
const fakeApp = () => { const routes = [], mids = []; return { routes, mids, get(p, ...h) { routes.push({ p, h }); }, use(fn) { mids.push(fn); } }; };
const fakeRes = () => { const r = { headers: {}, body: undefined, set(h) { Object.assign(r.headers, h); return r; }, send(b) { r.body = b; return r; } }; return r; };

test('serves the real storefront page at /, /marketplace and /marketplace/', () => {
  const app = fakeApp(); mountStorefront(app); const sf = app.routes.find(r => Array.isArray(r.p)); assert.deepEqual(sf.p, ['/', '/marketplace', '/marketplace/']); assert.deepEqual(STORE_PATHS.slice(0, 3), sf.p);
  const res = fakeRes(); let called = false; sf.h[0]({}, res, () => { called = true; });
  assert.equal(called, false); assert.match(res.body, /<!doctype html>/i); assert.match(res.body, /Sri Ranga/); assert.match(res.headers['Content-Type'], /text\/html/);
  assert.equal(res.headers['Content-Security-Policy'], STORE_CSP); assert.equal(res.headers['X-Content-Type-Options'], 'nosniff');
});
test('clean page URLs (/catalogue, /quote, /solutions/wireless, with or without a trailing slash) serve the storefront; other paths and methods fall through', () => {
  const app = fakeApp(); mountStorefront(app); const mid = app.mids[0]; assert.equal(typeof mid, 'function');
  for (const path of STORE_PATHS.slice(3).flatMap(p => [p, p + '/'])) { const res = fakeRes(); let called = false; mid({ method: 'GET', path }, res, () => { called = true; }); assert.equal(called, false, path); assert.match(res.body, /<!doctype html>/i, path); assert.equal(res.headers['Content-Security-Policy'], STORE_CSP); }
  for (const [method, path] of [['GET', '/catalogue/x'], ['GET', '/admin/'], ['GET', '/api/v1/catalogue'], ['POST', '/catalogue'], ['GET', '/solutions']]) { const res = fakeRes(); let called = false; mid({ method, path }, res, () => { called = true; }); assert.equal(called, true, method + ' ' + path); assert.equal(res.body, undefined); }
});
test('fills the account link and links to the portal', () => {
  const html = storefrontHtml(); assert.match(html, /name="emarket-account" content="\/account\/"/); assert.match(html, /<a href="\/account\/" id="nav-login"[^>]*>/);
});
test('CSP allows only what the page needs (own script and styles only, same-origin API, no framing)', () => {
  assert.match(STORE_CSP, /connect-src 'self' https:\/\/formspree\.io/); assert.match(STORE_CSP, /frame-ancestors 'none'/); assert.match(STORE_CSP, /base-uri 'none'/); assert.doesNotMatch(STORE_CSP, /\*|http:|unsafe-inline|unsafe-eval/);
});
test('a build without the file falls through to the normal 404 instead of a 500', () => {
  const app = fakeApp(); mountStorefront(app, path.join(os.tmpdir(), 'no-such-storefront.html')); let called = false; const res = fakeRes(); const sf = app.routes.find(r => Array.isArray(r.p));
  sf.h[0]({}, res, () => { called = true; }); assert.equal(called, true); assert.equal(res.body, undefined);
});
test('wiring: app.js mounts the storefront before the catch-all 404, and the Docker image contains the page', () => {
  const src = fs.readFileSync(new URL('../src/app.js', import.meta.url), 'utf8'); const i = src.indexOf('mountStorefront(app'), j = src.indexOf("fail(res, 404, 'not_found'));", src.lastIndexOf('app.use((_q'));
  assert.ok(i > 0 && j > i, 'mountStorefront must come before the 404 handler');
  assert.match(fs.readFileSync(new URL('../Dockerfile', import.meta.url), 'utf8'), /COPY sri-ranga-emarket\.html/);
});

test('policy pages: the six names are served with a strict CSP, with or without .html; anything else falls through', () => {
  const app = fakeApp(); mountLegal(app); const h = app.routes[0].h[0]; assert.equal(app.routes[0].p, '/legal/:name');
  for (const n of LEGAL_PAGES) for (const sfx of ['', '.html']) {
    const res = fakeRes(); let called = false; h({ params: { name: n + sfx } }, res, () => { called = true; });
    assert.equal(called, false, n + sfx); assert.match(res.body, /<!doctype html>/i); assert.equal(res.headers['Content-Security-Policy'], LEGAL_CSP);
  }
  for (const bad of ['..', '..%2fpackage.json', 'package.json', 'terms.txt', 'index', '', 'admin']) { const res = fakeRes(); let called = false; h({ params: { name: bad } }, res, () => { called = true; }); assert.equal(called, true, bad); assert.equal(res.body, undefined); }
  assert.doesNotMatch(LEGAL_CSP, /script-src|\*|http:/); assert.match(LEGAL_CSP, /default-src 'none'/);
});
test('wiring: the Docker image contains legal/ and every page the links point to exists', () => {
  assert.match(fs.readFileSync(new URL('../Dockerfile', import.meta.url), 'utf8'), /COPY legal legal/);
  for (const n of LEGAL_PAGES) assert.ok(fs.existsSync(new URL(`../legal/${n}.html`, import.meta.url)), n);
});

test('robots.txt keeps private areas out of indexes; security.txt is valid RFC 9116 with a fresh Expires', () => {
  const app = fakeApp(); mountWellKnown(app, { base: 'https://shop.example.test', contact: 'mailto:security@example.test' });
  const [r, s] = app.routes; assert.equal(r.p, '/robots.txt'); assert.equal(s.p, '/.well-known/security.txt');
  const a = fakeRes(); r.h[0]({}, a); assert.equal(a.body, robotsTxt(ROBOTS, 'https://shop.example.test')); assert.ok(a.body.startsWith(ROBOTS) && a.body.endsWith('Sitemap: https://shop.example.test/sitemap.xml\n')); for (const p of ['/admin/', '/account/', '/api/']) assert.match(a.body, new RegExp('Disallow: ' + p)); assert.match(a.headers['Content-Type'], /text\/plain/);
  const b = fakeRes(); s.h[0]({}, b); assert.match(b.body, /^Contact: mailto:security@example\.test$/m); assert.match(b.body, /^Canonical: https:\/\/shop\.example\.test\/\.well-known\/security\.txt$/m);
  const exp = new Date(/^Expires: (.+)$/m.exec(b.body)[1]).getTime(), days = (exp - Date.now()) / 864e5; assert.ok(days > 170 && days < 190, 'Expires is about 180 days away: ' + days);
  assert.equal(securityTxt({ now: new Date('2030-01-01T00:00:00.000Z'), contact: 'mailto:a@b.test' }).match(/Expires: (.+)/)[1], '2030-06-30T00:00:00Z');
});
test('security.txt is not served without a contact, and the app wires the support address in', () => {
  const app = fakeApp(); mountWellKnown(app, {}); assert.equal(app.routes.length, 0);
  const src = fs.readFileSync(new URL('../src/app.js', import.meta.url), 'utf8'); assert.match(src, /mountStorefront\(app, undefined, \{ base: config\.publicUrl, contact: `mailto:\$\{config\.supportEmail\}` \}\)/);
});
