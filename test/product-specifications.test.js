import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { JSDOM } from 'jsdom';
import { productSpecifications, isManufacturerDocument } from '../src/productSpecifications.js';
import { renderProduct } from '../src/productPages.js';
import { storefrontSource } from './support/storefront.js';

const catalogue = JSON.parse(fs.readFileSync(new URL('../db/catalogue.json', import.meta.url)));
const technical = JSON.parse(fs.readFileSync(new URL('../db/product-specifications.json', import.meta.url)));
const row = (x, extra = {}) => ({
  sku: x.id, kind: 'product', brand: x.br, model: x.m, section: x.sec, name: x.n,
  description: x.d, hsn_sac: x.hsn, gst_bps: Math.round(x.gst * 10000),
  list_price_paise: x.p ? Math.round(x.p * 100) : null, price_type: x.p ? 'indicative' : 'quote_required',
  availability: x.av, warranty: x.w, min_order_qty: x.mq || 1, ...extra,
});
const first = catalogue.P[0];
const second = catalogue.P.find(x => x.sec === first.sec && x.id !== first.id);
const wait = () => new Promise(resolve => setTimeout(resolve, 20));

test('every seeded SKU has non-empty manufacturer facts, valid documentation and a category checklist; no service or orphan record', () => {
  assert.deepEqual(Object.keys(technical.products).sort(), catalogue.P.map(x => x.id).sort());
  assert.match(technical.reviewedOn, /^\d{4}-\d{2}-\d{2}$/);
  for (const x of catalogue.P) {
    const record = technical.products[x.id];
    const result = productSpecifications(row(x));
    assert.ok(result, x.id);
    assert.ok(result.specifications.length >= 3, x.id + ': sparse specifications');
    assert.equal(result.specifications.length, Object.keys(record.specifications).length, x.id);
    assert.ok(result.documents.length && result.checklist.length, x.id);
    assert.equal(result.documents.length, record.documents.length, x.id);
    for (const d of result.documents) {
      assert.ok(isManufacturerDocument(x.br, d), JSON.stringify(d));
      assert.deepEqual(Object.keys(d).sort(), ['kind', 'title', 'url'], 'only public documentation data');
    }
    assert.deepEqual(Object.keys(record).sort(), ['brand', 'documents', 'model', 'section', 'specifications']);
    for (const f of result.specifications) {
      assert.ok(f.label.trim() && f.value.trim() && f.value.length <= 280);
      assert.doesNotMatch(f.value, /<script|javascript:|\[Input\]/i);
    }
  }
  for (const x of catalogue.S) assert.equal(productSpecifications({ ...row(x), kind: 'service' }), null);
});
test('unknown, mismatched or repurposed SKU never receives another product’s specifications', () => {
  for (const extra of [{ sku: 'UNKNOWN' }, { sku: 'constructor' }, { model: 'other' }, { brand: 'other' }, { section: 'other' }, { kind: 'service' }]) {
    assert.equal(productSpecifications(row(first, extra)), null);
  }
  for (const url of ['javascript:alert(1)', 'http://www.cisco.com/a', 'https://cisco.com.evil.test/a', 'https://www.cisco.com@evil.test', 'https://evil.test@www.cisco.com/a']) {
    assert.equal(isManufacturerDocument('Cisco', { title: 'PDF', kind: 'pdf', url }), false);
  }
});
test('product page renders the same facts and source links, including existing staff attachment, without scripts or commercial changes', () => {
  const p = row(first, { has_datasheet: true });
  const dom = new JSDOM(renderProduct(p, [], 'https://shop.test', null, []));
  const doc = dom.window.document, t = productSpecifications(p);
  assert.equal(doc.querySelectorAll('.tech-facts dt').length, t.specifications.length);
  for (const d of t.documents) {
    const a = [...doc.querySelectorAll('a')].find(a => a.getAttribute('href') === d.url);
    assert.ok(a && a.rel.includes('noopener') && a.rel.includes('noreferrer'));
  }
  assert.ok(doc.querySelector(`a[href="/api/v1/catalogue/${p.sku}/datasheet"]`));
  assert.ok(doc.querySelector('.facts').textContent.includes(p.sku));
  const altered = new JSDOM(renderProduct({ ...p, model: 'different', has_datasheet: false }, [], '', null, [])).window.document;
  assert.equal(altered.querySelector('.tech-facts'), null);
  dom.window.close();
});

async function shop(handler) {
  const dom = new JSDOM(storefrontSource(), {
    url: 'https://shop.test/', pretendToBeVisual: true, runScripts: 'dangerously',
    beforeParse(w) {
      w.scrollTo = () => {};
      w.HTMLDialogElement.prototype.showModal = function () { if (this.open) throw Error('already open'); this.setAttribute('open', ''); };
      w.HTMLDialogElement.prototype.close = function () { this.removeAttribute('open'); };
      w.fetch = async url => String(url).startsWith('/api/v1/catalogue/') ? handler(decodeURIComponent(String(url).split('/').pop())) : { ok: false };
    }
  });
  await wait();
  return dom;
}
const detail = (w, x) => w.eval(`detail(${JSON.stringify(x.id)})`);
const response = (x, extra = {}) => ({ ok: true, json: async () => ({ ...row(x), technical: productSpecifications(row(x)), ...extra }) });

test('storefront detail displays OEM metrics, attachment, docs and commercial data; quote and full page actions remain usable', async () => {
  const dom = await shop(async () => response(first, { has_datasheet: true }));
  try {
    const w = dom.window, d = w.document;
    detail(w, first); await wait();
    const dialog = d.querySelector('#dlg');
    assert.ok(dialog.open && dialog.classList.contains('product-detail-dialog'));
    assert.equal(dialog.querySelectorAll('#pd-technical .pd-metrics dt').length, productSpecifications(row(first)).specifications.length);
    assert.equal(dialog.querySelector('a[href^="/products/"]').getAttribute('href'), '/products/' + encodeURIComponent(first.id));
    assert.ok(dialog.querySelector('a[href$="/datasheet"]'));
    assert.ok(dialog.querySelector('#pd-commercial').textContent.includes(first.id));
    dialog.querySelector('[data-add]').click();
    assert.ok(Number(JSON.parse(w.localStorage.getItem('sr_cart') || '{}')[first.id]) >= 1, 'quote basket contains product');
    dialog.querySelector('[data-close]').click();
    assert.equal(dialog.open, false);
  } finally { dom.window.close(); }
});

test('rapid navigation between related products ignores an earlier response; request failure leaves the existing product and quote action', async () => {
  let complete;
  const dom = await shop(async sku => sku === first.id ? new Promise(resolve => { complete = resolve; }) : response(second));
  try {
    const w = dom.window, d = w.document;
    detail(w, first); await wait();
    detail(w, second); await wait();
    const dialog = d.querySelector('#dlg');
    assert.ok(dialog.querySelector('#dlgt').textContent.includes(second.n));
    const before = dialog.querySelector('#pd-technical').textContent;
    complete(response(first)); await wait();
    assert.equal(dialog.querySelector('#pd-technical').textContent, before);
    dialog.querySelector('[data-close]').click();
    w.fetch = async () => { throw Error('offline'); };
    detail(w, first); await wait();
    assert.match(dialog.querySelector('#pd-technical').textContent, /not available here/);
    assert.ok(dialog.querySelector('[data-add]') && dialog.querySelector('a[href^="/products/"]'));
  } finally { dom.window.close(); }
});
