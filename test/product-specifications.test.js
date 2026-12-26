import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { JSDOM } from 'jsdom';
import { productSpecifications, isManufacturerDocument, specificationShard, SPECIFICATION_SHARDS } from '../src/productSpecifications.js';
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
test('product page renders the same facts and source links, including existing staff attachment, with unchanged commercial data', () => {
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

async function shop(handler, snapshotHandler = async () => ({ ok: false })) {
  const dom = new JSDOM(storefrontSource(), {
    url: 'https://shop.test/', pretendToBeVisual: true, runScripts: 'dangerously',
    beforeParse(w) {
      w.scrollTo = () => {};
      w.HTMLDialogElement.prototype.showModal = function () { if (this.open) throw Error('already open'); this.setAttribute('open', ''); };
      w.HTMLDialogElement.prototype.close = function () { this.removeAttribute('open'); };
      w.fetch = async url => String(url).startsWith('/api/v1/catalogue/') ? handler(decodeURIComponent(String(url).split('/').pop())) : snapshotHandler(String(url));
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

const snapshotResponse = async url => {
  const match = url.match(/^\/assets\/store\/product-specifications-(\d)\.json(?:\?v=[0-9a-f]{10})?$/);
  if (!match) return { ok: false };
  const json = JSON.parse(fs.readFileSync(new URL('../assets/store/product-specifications-' + match[1] + '.json', import.meta.url)));
  return { ok: true, json: async () => json };
};

test('all public OEM records exactly match the canonical source; no commercial or private fields leak', () => {
  const seen = [];
  for (let i = 0; i < SPECIFICATION_SHARDS; i++) {
    const path = new URL('../assets/store/product-specifications-' + i + '.json', import.meta.url);
    assert.ok(fs.statSync(path).size < 200 * 1024);
    const snapshot = JSON.parse(fs.readFileSync(path));
    assert.equal(snapshot.schema, 1);
    for (const [sku, r] of Object.entries(snapshot.products)) {
      const p = catalogue.P.find(x => x.id === sku);
      assert.ok(p); assert.equal(specificationShard(sku), i);
      assert.deepEqual(Object.keys(r).sort(), ['brand','model','section','technical']);
      assert.deepEqual(r, { brand: p.br, model: p.m, section: p.sec, technical: productSpecifications(row(p)) });
      seen.push(sku);
    }
  }
  assert.deepEqual(seen.sort(), catalogue.P.map(p => p.id).sort());
});

test('the screenshot Cisco CW9163E displays specifications and genuine manufacturer PDF despite a 404, with quote actions preserved', async () => {
  const x = catalogue.P.find(p => p.id === 'SRTS-AP-CIS-CW9163E');
  let snapshotsFetched = 0;
  const dom = await shop(async () => ({ ok: false, status: 404 }), async url => {
    if (url.includes('product-specifications-')) snapshotsFetched++;
    return snapshotResponse(url);
  });
  try {
    const w = dom.window, dialog = w.document.querySelector('#dlg');
    w.document.querySelector('meta[name="emarket-build"]').content = 'abcdef1234';
    detail(w, x); await wait();
    assert.equal(dialog.querySelectorAll('#pd-technical .pd-metrics dt').length, productSpecifications(row(x)).specifications.length);
    assert.ok(dialog.querySelector('a[href$="nb-06-cat-9163e-series-access-ds-cte-en.pdf"]'));
    assert.ok(dialog.querySelector('[data-add]'));
    dialog.querySelector('[data-add]').click();
    assert.ok(Number(JSON.parse(w.localStorage.getItem('sr_cart') || '{}')[x.id]) >= 1);
    dialog.querySelector('[data-close]').click();
    detail(w, x); await wait();
    assert.equal(snapshotsFetched, 1, 'only one snapshot request per shard');
  } finally { dom.window.close(); }
});

test('snapshot works before delayed live response, retains a confirmed staff attachment and never displays a changed identity', async () => {
  let complete;
  const dom = await shop(async () => new Promise(resolve => { complete = resolve; }), snapshotResponse);
  try {
    const w = dom.window, dialog = w.document.querySelector('#dlg');
    detail(w, first); await wait();
    assert.ok(dialog.querySelector('#pd-technical .pd-metrics'));
    complete(response(first, { technical: null, has_datasheet: true })); await wait();
    assert.ok(dialog.querySelector('#pd-technical .pd-metrics'));
    assert.ok(dialog.querySelector('a[href$="/datasheet"]'));
    dialog.querySelector('[data-close]').click();
    detail(w, first); await wait();
    complete(response(first, { model: 'repurposed', has_datasheet: true })); await wait();
    assert.equal(dialog.querySelector('#pd-technical .pd-metrics'), null);
    assert.equal(dialog.querySelector('a[href$="/datasheet"]'), null);
  } finally { dom.window.close(); }
});

test('a failed static request is retried on reopening, and a mismatched snapshot falls back to the live exact-model record', async () => {
  let attempt = 0;
  const dom = await shop(async () => ({ ok: false, status: 404 }), async url => {
    if (!url.includes('product-specifications-')) return { ok: false };
    if (++attempt === 1) return { ok: false };
    return snapshotResponse(url);
  });
  try {
    const w = dom.window, dialog = w.document.querySelector('#dlg');
    detail(w, first); await wait();
    assert.match(dialog.querySelector('#pd-technical').textContent, /not available here/);
    dialog.querySelector('[data-close]').click();
    detail(w, first); await wait();
    assert.ok(dialog.querySelector('#pd-technical .pd-metrics'));
    assert.equal(attempt, 2);
  } finally { dom.window.close(); }
  const dom2 = await shop(async () => response(first), async url => {
    const r = await snapshotResponse(url);
    if (!r.ok) return r;
    const j = await r.json();
    if (j.products[first.id]) j.products[first.id].model = 'other model';
    return { ok: true, json: async () => j };
  });
  try {
    detail(dom2.window, first); await wait();
    assert.equal(dom2.window.document.querySelectorAll('#pd-technical .pd-metrics dt').length, productSpecifications(row(first)).specifications.length);
  } finally { dom2.window.close(); }
});

test('product dialog uses exclusive accessible subtabs, persistent quote footer and keyboard navigation', async () => {
  const dom = await shop(async () => response(first), snapshotResponse);
  try {
    const w = dom.window, dialog = w.document.querySelector('#dlg');
    detail(w, first); await wait();
    const tabs = [...dialog.querySelectorAll('[role=tab]')];
    assert.equal(tabs.length, 4);
    assert.equal(dialog.querySelector('[data-close]').getAttribute('aria-label'), 'Close product details');
    assert.equal(dialog.querySelector('[data-close]').textContent, '×');
    const selected = i => {
      assert.deepEqual(tabs.map(t => t.getAttribute('aria-selected')), tabs.map((_, j) => String(i === j)));
      assert.deepEqual(tabs.map(t => dialog.querySelector('#' + t.getAttribute('aria-controls')).hidden), tabs.map((_, j) => i !== j));
      assert.deepEqual(tabs.map(t => t.tabIndex), tabs.map((_, j) => i === j ? 0 : -1));
      assert.equal(dialog.querySelector('[role=tabpanel]:not([hidden])').getAttribute('aria-labelledby'), tabs[i].id);
      assert.ok(!dialog.querySelector('.pd-footer').closest('[hidden]'));
    };
    selected(0);
    assert.ok(dialog.querySelectorAll('#pd-overview .pd-metrics dt').length <= 4);
    dialog.querySelector('[data-pd-select="technical"]').click();
    selected(1); assert.equal(w.document.activeElement, tabs[1]);
    tabs[1].dispatchEvent(new w.KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    selected(2); assert.equal(w.document.activeElement, tabs[2]);
    assert.ok(dialog.querySelector('#pd-documents a[target="_blank"]'));
    tabs[2].dispatchEvent(new w.KeyboardEvent('keydown', { key: 'End', bubbles: true }));
    selected(3); assert.ok(dialog.querySelector('#pd-commercial .pd-check'));
    tabs[3].dispatchEvent(new w.KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    selected(0);
    tabs[0].dispatchEvent(new w.KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
    selected(3);
    tabs[3].dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Home', bubbles: true }));
    selected(0);
    tabs[2].click(); selected(2);
    dialog.querySelector('.pd-footer [data-add]').click();
    assert.ok(Number(JSON.parse(w.localStorage.getItem('sr_cart') || '{}')[first.id]) >= 1);
  } finally { dom.window.close(); }
});

test('specification search and selected tab survive late attachment; query reset on opening another SKU', async () => {
  let complete;
  const dom = await shop(async () => new Promise(resolve => { complete = resolve; }), snapshotResponse);
  try {
    const w = dom.window, dialog = w.document.querySelector('#dlg');
    detail(w, first); await wait();
    dialog.querySelector('#pd-tab-technical').click();
    const search = dialog.querySelector('#pd-spec-search');
    const input = value => { search.value = value; search.dispatchEvent(new w.Event('input', { bubbles: true })); };
    const exact = productSpecifications(row(first)).specifications[0].label;
    input(exact); search.focus();
    assert.ok(dialog.querySelectorAll('#pd-technical dt').length >= 1);
    assert.ok([...dialog.querySelectorAll('#pd-technical dt')].some(dt => dt.textContent === exact));
    complete(response(first, { has_datasheet: true })); await wait();
    assert.equal(search.value, exact);
    assert.equal(w.document.activeElement, search);
    assert.equal(dialog.querySelector('#pd-tab-technical').getAttribute('aria-selected'), 'true');
    assert.ok(dialog.querySelector('#pd-documents a[href$="/datasheet"]'));
    input('zzz-no-such-spec-zzz');
    assert.match(dialog.querySelector('.pd-spec-results').textContent, /No matching specifications/);
    input(''); assert.equal(dialog.querySelectorAll('#pd-technical dt').length, productSpecifications(row(first)).specifications.length);
    dialog.querySelector('#pd-tab-overview').click();
    detail(w, second);
    assert.equal(dialog.querySelector('#pd-tab-overview').getAttribute('aria-selected'), 'true');
    assert.equal(dialog.querySelector('#pd-spec-search').value, '');
    assert.equal(dialog.querySelector('#dlgt').textContent, second.n);
  } finally { dom.window.close(); }
});

test('two new Teltonika manufacturer PDF revisions use exact verified paths, no general shared-CDN trust', () => {
  const examples = [
    ['RUT906', '/ugd/9427d6_5d70d3c99ff64a459044c67eeb3c340a.pdf'],
    ['RUTX11', '/ugd/9427d6_a1d4c6c14e2840cea4ed3c1305baaf53.pdf'],
  ];
  for (const [model, path] of examples) {
    const product = catalogue.P.find(p => p.id === 'SRTS-RG-TEL-' + model);
    const docs = productSpecifications(row(product)).documents;
    const pdf = docs.find(d => d.kind === 'pdf');
    assert.equal(pdf.url, 'https://download-files.wixmp.com'+path);
    assert.ok(pdf.title.includes(model));
    assert.ok(docs.some(d => d.kind === 'downloads' && d.url.endsWith('?tab=downloads')));
    for (const doc of [{...pdf, url: pdf.url+'?redirect=bad'}, {...pdf, url: pdf.url.replace('download-files.wixmp.com','download-files.wixmp.com.evil.test')}, {...pdf, url: 'https://download-files.wixmp.com/ugd/9427d6_unreviewed.pdf'}, {...pdf, kind:'downloads'}]) assert.equal(isManufacturerDocument('Teltonika', doc), false);
    assert.equal(isManufacturerDocument('Cisco', pdf), false);
  }
  assert.ok(Object.values(technical.products).filter(r=>r.documents.some(d=>d.kind === 'pdf')).length >= 354, 'verified PDF coverage must not regress');
});


test('new Sophos models retain their exact specifications and official product-family PDF documents', () => {
  const switches = ['CS101-8','CS101-8FP','CS110-24','CS110-24FP','CS110-48','CS110-48P','CS110-48FP','CS210-8FP','CS210-48FP','CS1010-8FP'];
  for (const model of switches) {
    const item = catalogue.P.find(p=>p.id === 'SRTS-SW-SOP-'+model);
    const docs = productSpecifications(row(item)).documents;
    assert.ok(docs.some(d=>d.kind === 'pdf' && d.title.includes(model) && d.url.endsWith('/sophos-operating-instructions-sophos-switch-series.pdf')), model);
    assert.ok(docs.some(d=>d.kind === 'specifications'), model);
  }
  const ap = catalogue.P.find(p=>p.id === 'SRTS-AP-SOP-AP6-420X');
  assert.ok(productSpecifications(row(ap)).documents.some(d=>d.kind === 'pdf' && d.url.endsWith('/sophos-operating-instructions-ap6-420x.pdf')));
  for (const [model,filename] of [['ENDPOINT','sophos-endpoint-br.pdf'],['EDR','sophos-endpoint-detection-and-response-sb.pdf'],['XDR','sophos-extended-detection-and-response-br.pdf']]) {
    for (const suffix of ['','-SERVER']) {
      const item = catalogue.P.find(p=>p.id === 'SRTS-SF-SOP-'+model+suffix);
      assert.ok(productSpecifications(row(item)).documents.some(d=>d.kind === 'pdf' && d.url.endsWith('/'+filename)));
    }
  }
});
