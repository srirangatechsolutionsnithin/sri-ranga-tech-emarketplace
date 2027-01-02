// The production storefront is static nginx HTML, not the Express storefront.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const CDN = 'https://assets.sri-ranga.com';
const read = path => fs.readFileSync(new URL('../' + path, import.meta.url), 'utf8');

// These are simple, non-nested location blocks in the checked-in templates.
// Find the location by its own declaration, not by an unrelated CSP line.
function policyAt(config, location) {
  const lines = config.split(/\r?\n/);
  const starts = lines.map((line, index) => line.trim() === 'location ' + location + ' {' ? index : -1).filter(index => index >= 0);
  assert.equal(starts.length, 1, 'expected exactly one ' + location + ' location');
  const start = starts[0], indent = lines[start].match(/^\s*/)[0];
  const end = lines.findIndex((line, index) => index > start && line === indent + '}');
  assert.ok(end > start, 'missing closing brace for ' + location);
  const headers = lines.slice(start + 1, end).filter(line => /^\s*add_header\s+Content-Security-Policy\b/i.test(line));
  assert.equal(headers.length, 1, 'expected one enforced CSP for ' + location);
  const match = headers[0].match(/^\s*add_header\s+Content-Security-Policy\s+"([^"]+)"\s+always;\s*$/i);
  assert.ok(match, 'CSP must be enforced with always for ' + location);
  const directives = match[1].split(';').map(d => d.trim()).filter(Boolean).map(d => d.split(/\s+/));
  assert.equal(new Set(directives.map(d => d[0])).size, directives.length, 'duplicate CSP directive for ' + location);
  return Object.fromEntries(directives.map(([name, ...sources]) => [name, sources]));
}

const storefront = {
  'default-src': ["'self'"],
  'script-src': ["'self'"],
  'style-src': ["'self'", 'https://fonts.googleapis.com'],
  'font-src': ["'self'", 'https://fonts.gstatic.com'],
  'img-src': ["'self'", 'data:', CDN],
  'connect-src': ["'self'", 'https://formspree.io'],
  'frame-ancestors': ["'none'"],
  'base-uri': ["'none'"],
};
const ocr = {
  'default-src': ["'none'"],
  'script-src': ["'self'", "'wasm-unsafe-eval'"],
  'connect-src': ["'self'"],
  'base-uri': ["'none'"],
  'frame-ancestors': ["'none'"],
};

for (const [file, location] of [
  ['deploy/linux/nginx/emarket.conf', '= /'],
  ['deploy/nginx-marketplace.conf', '/marketplace/'],
]) {
  test(file + ': only the trusted HTTPS CDN is added to storefront img-src', () => {
    const config = read(file);
    // Exact directives preserve same-origin fallback, data images, local and
    // Google fonts, Formspree, and existing script/frame/base restrictions.
    assert.deepEqual(policyAt(config, location), storefront);
    // Clean page URLs (/catalogue, /quote, ...) are served the same static storefront page from their own location, with the identical policy.
    const all = config.split(/\r?\n/), pageRoutes = all.map((l, i) => [l.trim(), i]).filter(([l, i]) => /^location ~ \^\/\(\?:catalogue\|/.test(l) && /Content-Security-Policy/.test(all.slice(i, i + 8).join('\n').split(/^\s*}/m)[0])).map(([l]) => l.slice('location '.length, -2)); // proxied page routes (nginx-marketplace.conf) get their CSP from the application instead
    for (const route of pageRoutes) assert.deepEqual(policyAt(config, route), storefront, 'page routes share the storefront CSP');
    const cdnHeaders = config.split(/\r?\n/).filter(line => /^\s*add_header\s+Content-Security-Policy\b/i.test(line) && line.includes(CDN));
    assert.equal(cdnHeaders.length, 1 + pageRoutes.length, 'CDN permission must be scoped to the storefront CSP (the home page and the storefront page routes only)');
  });

  test(file + ': OCR worker CSP stays isolated from the storefront and CDN', () => {
    assert.deepEqual(policyAt(read(file), '= /assets/store/planner-ocr-worker-v7.js'), ocr);
  });
}

test('Linux nginx: legal pages retain their original restrictive CSP', () => {
  assert.deepEqual(policyAt(read('deploy/linux/nginx/emarket.conf'), '/legal/'), {
    'default-src': ["'none'"],
    'style-src': ["'self'", "'unsafe-inline'"],
    'font-src': ["'self'"], // policy pages load the same self-hosted Google Sans as the rest of the site
    'img-src': ["'self'", 'data:'],
    'base-uri': ["'none'"],
    'form-action': ["'none'"],
    'frame-ancestors': ["'none'"],
  });
});
