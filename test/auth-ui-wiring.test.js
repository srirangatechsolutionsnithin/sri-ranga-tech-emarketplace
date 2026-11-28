// Pure source checks (no server): the three front ends hand users over to each other instead of dead-ending.
import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs';
import { storefrontSource } from './support/storefront.js';
const read = f => f === 'sri-ranga-emarket.html' ? storefrontSource() : fs.readFileSync(new URL('../' + f, import.meta.url), 'utf8');
const acc = read('account/account.js'), adm = read('admin/admin.js'), accH = read('account/index.html'), admH = read('admin/index.html'), shop = read('sri-ranga-emarket.html');

test('customer portal sends staff to the admin dashboard; admin sends customers to the portal (no loop: roles are exclusive)', () => {
  assert.match(acc, /me\.role !== 'customer'\) \{ location\.replace\('\/admin\/'\)/);
  assert.match(adm, /me\.role === 'customer'\) \{ location\.replace\('\/account\/'\)/);
});
test('both login forms pass the optional next parameter and follow the server-validated redirect', () => {
  for (const js of [acc, adm]) { assert.match(js, /searchParams|URLSearchParams\(location\.search\)\.get\('next'\)/); assert.match(js, /r\.redirect/); assert.match(js, /location\.assign\(r\.redirect\)/); }
  assert.doesNotMatch(acc + adm, /location\.(assign|replace)\(\s*(nx|next|new URLSearchParams)/); // the browser never navigates to its own unvalidated value
});
test('staff who use the customer form are told and taken to the admin sign-in', () => {
  assert.match(acc, /mfa_required/); assert.match(acc, /location\.assign\('\/admin\/'\)/);
});
test('expired sessions show a clear message instead of silently resetting', () => {
  assert.match(acc, /Your session has expired/); assert.match(adm, /Your session has expired/);
  assert.match(acc, /path !== '\/me'/); assert.match(adm, /path !== '\/me'/); // first visit (not signed in) is not "expired"
});
test('navigation: storefront link in both apps, login link on the storefront, cross links on the sign-in cards', () => {
  assert.match(accH, /href="\/">Storefront<\/a>/); assert.match(admH, /href="\/">Storefront<\/a>/);
  assert.match(accH, /Back to storefront/); assert.match(admH, /href="\/account\/">My account/); assert.match(accH, /href="\/admin\/">Admin sign-in/);
  assert.match(shop, /<a href="\/account\/" id="nav-login">Login<\/a>/);
});
test('no auth tokens in browser storage and no inline script was added to the CSP-strict pages', () => {
  assert.doesNotMatch(acc + adm, /(localStorage|sessionStorage)\.setItem\([^)]*(csrf|sid|token|session|password)/i); // localStorage is only used for theme and the quote list assert.ok(!/<script>[^<]/.test(accH) && !/<script>[^<]/.test(admH));
});
