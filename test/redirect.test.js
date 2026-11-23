// Pure tests (no database, no server): post-login redirect validation.
import test from 'node:test'; import assert from 'node:assert/strict';
import { safeNext, homeFor } from '../src/redirect.js';

test('role decides the home page', () => {
  assert.equal(homeFor('customer'), '/account/');
  for (const r of ['super_admin', 'sales_manager', 'auditor', 'finance_manager']) assert.equal(homeFor(r), '/admin/');
});
test('no or empty next falls back to the role home', () => {
  assert.equal(safeNext(undefined, 'customer'), '/account/'); assert.equal(safeNext('', 'customer'), '/account/');
  assert.equal(safeNext(null, 'super_admin'), '/admin/'); assert.equal(safeNext(42, 'super_admin'), '/admin/');
});
test('same-area destinations are kept (path, query and hash)', () => {
  assert.equal(safeNext('/account/', 'customer'), '/account/'); assert.equal(safeNext('/account', 'customer'), '/account');
  assert.equal(safeNext('/account/?x=1#new', 'customer'), '/account/?x=1#new');
  assert.equal(safeNext('/admin/#orders', 'sales_manager'), '/admin/#orders');
});
test('a user can never be sent into the other role\'s area', () => {
  assert.equal(safeNext('/admin/', 'customer'), '/account/'); assert.equal(safeNext('/admin', 'customer'), '/account/');
  assert.equal(safeNext('/account/', 'super_admin'), '/admin/');
  assert.equal(safeNext('/administrator/', 'super_admin'), '/admin/');   // prefix lookalike
  assert.equal(safeNext('/accounting/', 'customer'), '/account/');
});
test('open-redirect and smuggling attempts fall back to home', () => {
  const bad = ['https://evil.example/account/', 'http://evil.example', '//evil.example/account/', '///evil.example', '/\\evil.example', '\\\\evil.example',
    'javascript:alert(1)', 'data:text/html,x', '/account/\r\nSet-Cookie: a=b', '/account/ evil', '/account/\u0000', '/account/../admin/', '/account/%2e%2e/admin/', '/account/%5c..', 'account/', '/ account/', 'x'.repeat(301)];
  for (const b of bad) assert.equal(safeNext(b, 'customer'), '/account/', JSON.stringify(b));
  for (const b of ['https://evil.example/admin/', '//evil.example/admin/', '/admin/../account/', '/admin/%2E%2E/x']) assert.equal(safeNext(b, 'super_admin'), '/admin/', JSON.stringify(b));
});
