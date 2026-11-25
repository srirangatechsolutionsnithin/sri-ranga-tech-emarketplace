// The website must open at "/" when the Node app runs on its own (it used to answer {"error":"not_found"}).
import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { mountStorefront, mountLegal, storefrontHtml, STORE_PATHS, STORE_CSP, LEGAL_PAGES, LEGAL_CSP } from '../src/storefront.js';
const fakeApp = () => { const routes = []; return { routes, get(p, ...h) { routes.push({ p, h }); } }; };
const fakeRes = () => { const r = { headers: {}, body: undefined, set(h) { Object.assign(r.headers, h); return r; }, send(b) { r.body = b; return r; } }; return r; };

test('serves the real storefront page at /, /marketplace and /marketplace/', () => {
  const app = fakeApp(); mountStorefront(app); const sf = app.routes.find(r => Array.isArray(r.p)); assert.deepEqual(sf.p, ['/', '/marketplace', '/marketplace/']); assert.deepEqual(STORE_PATHS, sf.p);
  const res = fakeRes(); let called = false; sf.h[0]({}, res, () => { called = true; });
  assert.equal(called, false); assert.match(res.body, /<!doctype html>/i); assert.match(res.body, /Sri Ranga/); assert.match(res.headers['Content-Type'], /text\/html/);
  assert.equal(res.headers['Content-Security-Policy'], STORE_CSP); assert.equal(res.headers['X-Content-Type-Options'], 'nosniff');
});
test('fills the account link and links to the portal', () => {
  const html = storefrontHtml(); assert.match(html, /name="emarket-account" content="\/account\/"/); assert.match(html, /<a href="\/account\/" id="nav-login">Login<\/a>/);
});
test('CSP allows only what the page needs (inline script for this page only, same-origin API, no framing)', () => {
  assert.match(STORE_CSP, /connect-src 'self' https:\/\/formspree\.io/); assert.match(STORE_CSP, /frame-ancestors 'none'/); assert.match(STORE_CSP, /base-uri 'none'/); assert.doesNotMatch(STORE_CSP, /\*|http:/);
});
test('a build without the file falls through to the normal 404 instead of a 500', () => {
  const app = fakeApp(); mountStorefront(app, path.join(os.tmpdir(), 'no-such-storefront.html')); let called = false; const res = fakeRes(); const sf = app.routes.find(r => Array.isArray(r.p));
  sf.h[0]({}, res, () => { called = true; }); assert.equal(called, true); assert.equal(res.body, undefined);
});
test('wiring: app.js mounts the storefront before the catch-all 404, and the Docker image contains the page', () => {
  const src = fs.readFileSync(new URL('../src/app.js', import.meta.url), 'utf8'); const i = src.indexOf('mountStorefront(app)'), j = src.indexOf("fail(res, 404, 'not_found'));", src.lastIndexOf('app.use((_q'));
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
