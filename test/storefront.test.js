// The website must open at "/" when the Node app runs on its own (it used to answer {"error":"not_found"}).
import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { mountStorefront, storefrontHtml, STORE_PATHS, STORE_CSP } from '../src/storefront.js';
const fakeApp = () => { const routes = []; return { routes, get(p, ...h) { routes.push({ p, h }); } }; };
const fakeRes = () => { const r = { headers: {}, body: undefined, set(h) { Object.assign(r.headers, h); return r; }, send(b) { r.body = b; return r; } }; return r; };

test('serves the real storefront page at /, /marketplace and /marketplace/', () => {
  const app = fakeApp(); mountStorefront(app); assert.deepEqual(app.routes[0].p, ['/', '/marketplace', '/marketplace/']); assert.deepEqual(STORE_PATHS, app.routes[0].p);
  const res = fakeRes(); let called = false; app.routes[0].h[0]({}, res, () => { called = true; });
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
  const app = fakeApp(); mountStorefront(app, path.join(os.tmpdir(), 'no-such-storefront.html')); let called = false; const res = fakeRes();
  app.routes[0].h[0]({}, res, () => { called = true; }); assert.equal(called, true); assert.equal(res.body, undefined);
});
test('wiring: app.js mounts the storefront before the catch-all 404, and the Docker image contains the page', () => {
  const src = fs.readFileSync(new URL('../src/app.js', import.meta.url), 'utf8'); const i = src.indexOf('mountStorefront(app)'), j = src.indexOf("fail(res, 404, 'not_found'));", src.lastIndexOf('app.use((_q'));
  assert.ok(i > 0 && j > i, 'mountStorefront must come before the 404 handler');
  assert.match(fs.readFileSync(new URL('../Dockerfile', import.meta.url), 'utf8'), /COPY sri-ranga-emarket\.html/);
});
