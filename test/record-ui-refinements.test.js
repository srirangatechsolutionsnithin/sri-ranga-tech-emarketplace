import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { JSDOM } from 'jsdom';
import { listPage, readList } from '../src/listPagination.js';

const source = fs.readFileSync(new URL('../assets/store/table-pages.js', import.meta.url), 'utf8');
const wait = () => new Promise(r => setTimeout(r, 80));
const table = n => '<table><tr><th>ID</th><th>Action</th></tr>' + Array.from({ length: n }, (_, i) => '<tr><td>' + (i + 1) + '</td><td><button type="button">Open</button></td></tr>').join('') + '</table>';
const selectSize = (w, select, size) => { select.value = String(size); select.dispatchEvent(new w.Event('change', { bubbles: true })); };
const visible = t => [...t.rows].slice(1).filter(r => !r.classList.contains('sr-page-hidden') && !r.hidden);
test('local pager defaults to ten, changes size without losing nodes, remembers it and excludes forms/grouped tables', async () => {
  const dom = new JSDOM('<main id="view"><h2>Records</h2>' + table(45) + '<form>' + table(45) + '</form>' + table(3) + '</main>', { runScripts: 'outside-only', pretendToBeVisual: true });
  const { window: w } = dom, d = w.document; w.eval(source); await wait();
  const t = d.querySelector('table'), original = t.rows[21], bar = t.nextElementSibling;
  let clicks = 0; original.querySelector('td:last-child button').addEventListener('click', () => clicks++);
  assert.equal(d.querySelectorAll('.sr-pages').length, 2, 'even the short record table has a size selector, but forms do not');
  assert.equal(visible(t).length, 10);
  assert.deepEqual([...bar.querySelector('select').options].map(o => o.value), ['10','20','50']);
  bar.querySelector('[data-dir="1"]').click();
  assert.equal(visible(t)[0], t.rows[11]);
  assert.match(bar.querySelector('[role=status]').textContent, /11–20 of 45/);
  selectSize(w, bar.querySelector('select'), 20);
  assert.equal(visible(t).length, 20); assert.equal(visible(t)[0], t.rows[1]);
  bar.querySelector('[data-dir="1"]').click();
  assert.equal(original.classList.contains('sr-page-hidden'), false); original.querySelector('td:last-child button').click(); assert.equal(clicks, 1);
  assert.match(bar.querySelector('[role=status]').textContent, /21–40 of 45/);
  bar.querySelector('[data-dir="1"]').click(); assert.equal(visible(t).length, 5);
  assert.equal(bar.querySelector('[data-dir="1"]').disabled, true);
  bar.querySelector('[data-dir="-1"]').click(); assert.equal(t.rows[21], original);
  selectSize(w, bar.querySelector('select'), 50); assert.equal(visible(t).length, 45);
  assert.equal(bar.querySelector('[data-dir="1"]').disabled, true);
  t.outerHTML = table(45); await wait();
  const newTable = d.querySelector('table');
  assert.equal(visible(newTable).length, 45); assert.equal(newTable.nextElementSibling.querySelector('select').value, '50');
  assert.equal(d.querySelectorAll('.sr-pages').length, 2, 'no duplicate footer after table replacement');
  assert.equal(d.querySelector('form table').querySelectorAll('.sr-page-hidden').length, 0);
  w.close();
});
test('server pager requests only the selected size/page, preserves size across filters and protects unsaved edits', async () => {
  const dom = new JSDOM('<main id="view">' + table(10) + '</main>', { runScripts: 'outside-only', pretendToBeVisual: true });
  const { window: w } = dom, d = w.document; w.eval(source); const calls = []; let allow = true, fail = false;
  const api = async (method, url) => {
    calls.push([method, url]); if (fail) throw Error('network');
    const q = new URL(url, 'https://example.test').searchParams, page = Number(q.get('page')), size = Number(q.get('page_size'));
    return { items: Array(size).fill({}), page_info: { number: page, size, has_next: page < 3 } };
  };
  let result = await w.SRTSPages.fetchPage(api, '/records?status=all', 'records');
  const render = async () => {
    result = await w.SRTSPages.fetchPage(api, '/records?status=all', 'records');
    d.querySelector('table').outerHTML = table(result.items.length);
    w.SRTSPages.bindPage(d.querySelector('table'), result, render, () => allow);
  };
  w.SRTSPages.bindPage(d.querySelector('table'), result, render, () => allow);
  assert.deepEqual(calls, [['GET', '/records?status=all&page=1&page_size=10']]);
  d.querySelector('[data-dir="1"]').click(); await wait();
  assert.equal(calls.at(-1)[1], '/records?status=all&page=2&page_size=10');
  allow = false;
  selectSize(w, d.querySelector('select'), 50); await wait();
  assert.equal(calls.length, 2); assert.equal(d.querySelector('select').value, '10');
  allow = true; fail = true;
  selectSize(w, d.querySelector('select'), 20); await wait();
  assert.equal(d.querySelector('select').value, '10'); assert.match(d.querySelector('.sr-pages [role=status]').textContent, /Could not load/);
  fail = false;
  selectSize(w, d.querySelector('select'), 50); await wait();
  assert.equal(calls.at(-1)[1], '/records?status=all&page=1&page_size=50');
  assert.equal(d.querySelector('select').value, '50'); assert.equal(visible(d.querySelector('table')).length, 50);
  await w.SRTSPages.fetchPage(api, '/records?status=closed', 'records'); assert.equal(calls.at(-1)[1], '/records?status=closed&page=1&page_size=50');
  w.close();
});
test('API pagination is opt-in, validates page, scopes existing parameters and uses bounded lookahead', async () => {
  assert.equal(listPage(undefined), null);
  for (const v of ['0', '-1', '1.5', '1 OR 1=1', [], '1000001']) assert.equal(listPage(v), false);
  for (const size of ['0', '1', '1000', '1.5', ['10'], '010', '10 OR 1=1', '']) assert.equal(listPage('1', size), false);
  assert.equal(listPage(undefined, '10'), false);
  for (const size of [10, 20, 50]) assert.deepEqual(listPage('3', String(size)), {number:3, size, offset:2*size});
  const calls = [], pool = { query: async (sql, args) => { calls.push({sql, args}); return { rows: Array.from({length: args[1]}, (_, i) => ({ id: i })) }; } };
  const result = await readList(pool, 'SELECT id FROM records WHERE owner=$1 ORDER BY id DESC', ['fixture'], listPage('3'), 100);
  assert.equal(result.items.length, 20); assert.deepEqual(result.page_info, {number:3, size:20, has_next:true});
  assert.match(calls[0].sql, /LIMIT \$2 OFFSET \$3$/); assert.deepEqual(calls[0].args, ['fixture',21,40]);
  const selected = await readList(pool, 'SELECT id FROM records WHERE owner=$1 ORDER BY id DESC', ['fixture'], listPage('2', '10'), 100);
  assert.equal(selected.items.length, 10); assert.deepEqual(selected.page_info, {number:2,size:10,has_next:true});
  assert.deepEqual(calls[1].args, ['fixture',11,10]);
  const legacy = await readList(pool, 'SELECT id FROM records WHERE owner=$1 ORDER BY id DESC', ['fixture'], null, 100);
  assert.equal(legacy.items.length, 100); assert.equal(legacy.page_info, undefined);
});

test('Photos keeps the existing workflow visible during refresh and retains its nodes when only the heartbeat changes', async () => {
  const dom = new JSDOM('<div id="view"></div><nav id="nav"></nav>', { runScripts: 'outside-only', pretendToBeVisual: true });
  const w = dom.window, d = w.document;
  const state = { kind:'product', view:'accept', page_info:{number:1,size:10,pages:1,total:1}, tab_counts:{accept:1}, queue:{enabled:true,pending_count:0,now:'2026-01-01T00:00:00Z',worker_at:'2026-01-01T00:00:00Z'}, counts:{catalogue:1,live:1}, extra_photos_live:0, items:[{sku:'EXAMPLE',name:'Example device',state:'live',review_state:'accept',accept_fp:'0123456789abcdef',flags:[]}], gallery_items:[], can_write:false };
  let pending = null, hold = false;
  w.$ = selector => d.querySelector(selector);
  w.esc = x => String(x ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
  w.when = x => x; w.VIEWS = {}; w.TABS = {}; w.ROLE_TABS = {}; w.go = () => {}; w.tab = 'assets'; w.toast = () => {};
  w.api = async () => { if (hold) await new Promise(resolve => { pending = resolve; }); return JSON.parse(JSON.stringify(state)); };
  w.eval(fs.readFileSync(new URL('../assets/store/page-routes.js', import.meta.url), 'utf8'));
  w.eval(fs.readFileSync(new URL('../admin/assets.js', import.meta.url), 'utf8'));
  await w.VIEWS.assets(); const card = d.querySelector('.as-review-card'); assert.ok(card);
  hold = true; state.queue.now = '2026-01-01T00:00:15Z'; state.queue.worker_at = state.queue.now;
  const refresh = w.VIEWS.assets(); assert.equal(d.querySelector('.as-review-card'), card); assert.equal(d.querySelector('.as-loading'), null);
  pending(); await refresh; assert.equal(d.querySelector('.as-review-card'), card);
  hold = false; state.items = []; state.tab_counts.accept = 0; state.page_info.total = 0;
  await w.VIEWS.assets(); assert.equal(d.querySelector('.as-review-card'), null); assert.ok(d.querySelector('.as-empty'));
  w.close();
});

test('only actual overflow reserves a scrollbar and hover lighting is directionally uniform', () => {
  const read = path => fs.readFileSync(new URL('../' + path, import.meta.url), 'utf8');
  for (const path of ['design/ui-base.css','design/ui-app.css','admin/admin.css','account/account.css','assets/store/store.css','assets/store/product-details.css','assets/store/solution-workspace.css']) {
    assert.doesNotMatch(read(path), /scrollbar-gutter:\s*stable/, path);
  }
  for (const path of ['design/ui-base.css','admin/admin.css','account/account.css','assets/store/store.css']) {
    const css = read(path), hover = css.match(/\*::-webkit-scrollbar-thumb:hover,\*::-webkit-scrollbar-thumb:active\{([^}]+)\}/)?.[1];
    assert.ok(hover, path); assert.match(hover, /background:rgba\(/); assert.doesNotMatch(hover, /gradient|inset 0 1px/);
    assert.match(hover, /inset 0 0 8px/);
  }
});

test('Admin Customers uses ten records by default, requests selected sizes, and preserves search and Open', async () => {
  const dom = new JSDOM('<main id="view"></main><nav id="nav"></nav><dialog id="dlg"></dialog>', {runScripts:'outside-only',pretendToBeVisual:true});
  const w=dom.window,d=w.document,calls=[];
  const customers=Array.from({length:11},(_,i)=>({id:'fixture-'+i,organisation:'Fixture '+i,email:'fixture'+i+'@example.invalid',rfq_count:0,order_count:0,created_at:'2026-01-01T00:00:00Z',email_verified:true}));
  w.VIEWS={};w.TABS={};w.ROLE_TABS={};w.$=s=>d.querySelector(s);w.when=x=>x;w.esc=x=>String(x??'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/"/g,'&quot;');w.inr=x=>String(x);w.toast=()=>{};
  w.go=()=>w.VIEWS.customers();w.openDlg=x=>x.setAttribute('open','');
  w.api=async(method,path)=>{
    calls.push([method,path]);const url=new URL(path,'https://fixture.invalid');
    if(url.pathname!=='/admin/customers')return {...customers[0],verifications:[],rfqs:[],orders:[],tickets:[]};
    const q=url.searchParams.get('q'),limit=Number(url.searchParams.get('limit')),offset=Number(url.searchParams.get('offset'));
    return {items:customers.filter(c=>!q||c.organisation.includes(q)).slice(offset,offset+limit)};
  };
  try {
    w.eval(fs.readFileSync(new URL('../admin/customers.js',import.meta.url),'utf8'));
    await w.VIEWS.customers();
    assert.equal(d.querySelectorAll('#view table tr').length,11);assert.match(calls.at(-1)[1],/limit=11&offset=0$/);assert.equal(d.querySelector('#cx-size').value,'10');
    d.querySelector('[data-cx=next]').click();await wait();
    assert.equal(d.querySelectorAll('#view table tr').length,2);assert.match(calls.at(-1)[1],/limit=11&offset=10$/);
    selectSize(w,d.querySelector('#cx-size'),20);await wait();
    assert.equal(d.querySelectorAll('#view table tr').length,12);assert.match(calls.at(-1)[1],/limit=21&offset=0$/);assert.equal(d.querySelector('#cx-size').value,'20');
    d.querySelector('#cq').value='Fixture 0';d.querySelector('#cq').dispatchEvent(new w.Event('input',{bubbles:true}));await new Promise(r=>setTimeout(r,420));
    assert.match(calls.at(-1)[1],/q=Fixture%200&limit=21&offset=0$/);assert.equal(d.querySelector('#cx-size').value,'20');
    d.querySelector('[data-cx=open]').click();await wait();assert.ok(d.querySelector('#dlg[open]'));assert.match(d.querySelector('#dlg h3').textContent,/Fixture 0/);
    assert.ok(calls.every(c=>c[0]==='GET'));
  } finally { w.close(); }
});
