// Static accessibility and performance guards (master prompt phases 2 and 7).
// No browser needed: they read the shipped HTML/CSS/JS and fail on regressions.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const root = new URL('..', import.meta.url).pathname;
const read = (p) => readFileSync(join(root, p), 'utf8');
const pages = ['sri-ranga-emarket.html', 'account/index.html', 'admin/index.html']
  .filter((p) => { try { statSync(join(root, p)); return true; } catch { return false; } });

test('pages declare language, viewport, title and a single h1 where one exists', () => {
  assert.ok(pages.length >= 1);
  for (const p of pages) {
    const h = read(p);
    assert.match(h, /<html[^>]*\blang="en/i, `${p}: lang`);
    assert.match(h, /<meta[^>]+name="viewport"/i, `${p}: viewport`);
    assert.match(h, /<title>[^<]{3,}<\/title>/i, `${p}: title`);
    assert.ok((h.match(/<h1[\s>]/gi) || []).length <= 1, `${p}: more than one h1`);
  }
});

test('every <img> has an alt attribute', () => {
  for (const p of pages) {
    for (const m of read(p).matchAll(/<img\b[^>]*>/gi)) {
      assert.match(m[0], /\balt=/i, `${p}: img without alt: ${m[0].slice(0, 80)}`);
    }
  }
});

test('form controls are labelled and icon-only buttons have an accessible name', () => {
  for (const p of pages) {
    const h = read(p);
    for (const m of h.matchAll(/<(input|select|textarea)\b([^>]*)>/gi)) {
      const a = m[2];
      if (/type="(hidden|submit|button|checkbox|radio)"/i.test(a)) continue;
      const id = (a.match(/\bid="([^"]+)"/) || [])[1];
      const before = h.slice(0, m.index);
      const wrapped = before.lastIndexOf('<label') > before.lastIndexOf('</label>');
      const ok = /aria-label(ledby)?=/i.test(a) || (id && new RegExp(`for="${id}"`).test(h)) || wrapped;
      assert.ok(ok, `${p}: unlabelled ${m[1]} ${a.trim().slice(0, 60)}`);
    }
    for (const m of h.matchAll(/<button\b([^>]*)>\s*(<svg[^]*?<\/svg>|<i\b[^>]*><\/i>)\s*<\/button>/gi)) {
      assert.match(m[1], /aria-label=|title=/i, `${p}: icon-only button lacks a name`);
    }
  }
});

test('stylesheets keep visible focus and honour reduced motion', () => {
  for (const f of ['assets/store/store.css', 'account/account.css', 'admin/admin.css']) {
    const c = read(f);
    assert.match(c, /:focus-visible/, `${f}: focus-visible`);
    assert.match(c, /prefers-reduced-motion:\s*reduce/, `${f}: reduced motion`);
    for (const r of c.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      if (/outline:\s*(none|0)\b/.test(r[2]) && /:focus/.test(r[1]) && !/box-shadow|border-color|background/.test(r[2])) {
        // allowed only if the same selector list is restyled elsewhere via :focus-visible
        assert.match(c, /:focus-visible\s*\{[^}]*(outline|box-shadow)/, `${f}: focus outline removed without replacement: ${r[1].trim().slice(0, 60)}`);
      }
    }
  }
});

test('reduced-motion rule stops every looping animation', () => {
  for (const f of ['assets/store/store.css', 'account/account.css', 'admin/admin.css']) {
    const c = read(f);
    assert.match(c, /prefers-reduced-motion:\s*reduce\)\s*\{[^}]*animation-iteration-count:\s*1\s*!important/, `${f}: reduce rule must set animation-iteration-count:1`);
  }
});

test('storefront HTML embeds no large data: URI (served files are cacheable)', () => {
  for (const m of read('sri-ranga-emarket.html').matchAll(/data:[a-z/+.-]+;base64,[A-Za-z0-9+/=]+/g)) {
    assert.ok(m[0].length < 8 * 1024, `inline data URI of ${(m[0].length / 1024) | 0} KB; serve it from assets/store instead`);
  }
});

test('performance budgets for storefront assets', () => {
  const kb = (p) => statSync(join(root, p)).size / 1024;
  assert.ok(kb('assets/store/store.css') < 90, 'store.css over 90 KB');
  // store.js embeds the generated catalogue (about 75 KB on one line) plus the storefront code (about 60 KB), so it is budgeted as both.
  assert.ok(kb('assets/store/store.js') < 150, 'store.js over 150 KB');
  assert.ok(kb('sri-ranga-emarket.html') < 220, 'storefront HTML over 220 KB');
  // OCR's pinned model/core data files are requested only by an explicitly
  // started same-origin worker. Keep the original limit for every other asset.
  const lazy = { 'tesseract-core-lstm.wasm': 3 * 1024, 'eng.traineddata.gz': 2 * 1024, 'kan.traineddata.gz': 2 * 1024, 'hin.traineddata.gz': 2 * 1024 };
  // The planner workspace (projects, versions, account sync) grew with account-synced projects; it has its own ceiling so the default stays tight for everything else.
  const large = { 'solution-workspace.js': 240 };
  const html = read('sri-ranga-emarket.html');
  for (const f of readdirSync(join(root, 'assets/store'))) {
    const max = Object.hasOwn(lazy, f) ? lazy[f] : Object.hasOwn(large, f) ? large[f] : 200;
    assert.ok(kb(`assets/store/${f}`) < max, `${f} over ${max} KB`);
  }
  for (const f of ['planner-ocr-worker-v7.js', 'tesseract-core-lstm.js', ...Object.keys(lazy)]) {
    assert.ok(!html.includes(f), `${f}: OCR must not load on ordinary storefront navigation`);
  }
});

test('external scripts are not loaded from third-party origins', () => {
  for (const p of pages) {
    for (const m of read(p).matchAll(/<script\b[^>]*\bsrc="(https?:)?\/\/[^"]+"/gi)) {
      assert.fail(`${p}: third-party script ${m[0]}`);
    }
  }
});

