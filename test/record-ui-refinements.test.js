import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { JSDOM } from 'jsdom';
import { listPage, readList } from '../src/listPagination.js';

const source = fs.readFileSync(new URL('../assets/store/table-pages.js', import.meta.url), 'utf8');
const wait = () => new Promise(r => setTimeout(r, 80));
const table = n => '<table><tr><th>ID</th><th>Action</th></tr>' + Array.from({ length: n }, (_, i) => '<tr><td>' + (i + 1) + '</td><td><button type="button">Open</button></td></tr>').join('') + '</table>';
test('local pager keeps row listeners and nodes, pages overflow, excludes forms and grouped tables', async () => {
  const dom = new JSDOM('<main id="view"><h2>Records</h2>' + table(45) + '<form>' + table(45) + '</form></main>', { runScripts: 'outside-only', pretendToBeVisual: true });
  const { window: w } = dom, d = w.document; w.eval(source); await wait();
  const t = d.querySelector('table'), original = t.rows[21];
  let clicks = 0; original.querySelector('td:last-child button').addEventListener('click', () => clicks++);
  assert.equal(d.querySelectorAll('.sr-pages').length, 1);
  assert.equal(t.querySelectorAll('.sr-page-hidden').length, 25);
  assert.equal(t.rows[1].classList.contains('sr-page-hidden'), false);
  d.querySelector('[data-dir="1"]').click();
  assert.equal(t.rows[1].classList.contains('sr-page-hidden'), true);
  assert.equal(original.classList.contains('sr-page-hidden'), false); original.querySelector('td:last-child button').click(); assert.equal(clicks, 1);
  assert.match(d.querySelector('.sr-pages [role=status]').textContent, /21–40 of 45/);
  d.querySelector('[data-dir="1"]').click(); assert.equal(t.querySelectorAll('.sr-page-hidden').length, 40);
  assert.equal(d.querySelector('[data-dir="1"]').disabled, true);
  d.querySelector('[data-dir="-1"]').click(); assert.equal(t.rows[21], original);
  d.querySelector('form table').rows[10].insertCell().textContent = 'group'; await wait(); assert.equal(d.querySelectorAll('.sr-pages').length, 1);
  w.close();
});
test('server pager requests only the selected page and respects a changed filter', async () => {
  const dom = new JSDOM('<main id="view">' + table(20) + '</main>', { runScripts: 'outside-only', pretendToBeVisual: true });
  const { window: w } = dom, d = w.document; w.eval(source); const calls = [];
  const api = async (method, url) => { calls.push([method, url]); const page = Number(new URL(url, 'https://example.test').searchParams.get('page')); return { items: Array(20).fill({}), page_info: { number: page, size: 20, has_next: page < 2 } }; };
  let result = await w.SRTSPages.fetchPage(api, '/records?status=all', 'records');
  const render = async () => { result = await w.SRTSPages.fetchPage(api, '/records?status=all', 'records'); };
  w.SRTSPages.bindPage(d.querySelector('table'), result, render);
  assert.deepEqual(calls, [['GET', '/records?status=all&page=1']]); d.querySelector('[data-dir="1"]').click(); await wait();
  assert.equal(calls.at(-1)[1], '/records?status=all&page=2');
  await w.SRTSPages.fetchPage(api, '/records?status=closed', 'records'); assert.equal(calls.at(-1)[1], '/records?status=closed&page=1');
  w.close();
});
test('API pagination is opt-in, validates page, scopes existing parameters and uses bounded lookahead', async () => {
  assert.equal(listPage(undefined), null);
  for (const v of ['0', '-1', '1.5', '1 OR 1=1', [], '1000001']) assert.equal(listPage(v), false);
  const calls = [], pool = { query: async (sql, args) => { calls.push({sql, args}); return { rows: Array.from({length: args[1]}, (_, i) => ({ id: i })) }; } };
  const result = await readList(pool, 'SELECT id FROM records WHERE owner=$1 ORDER BY id DESC', ['fixture'], listPage('3'), 100);
  assert.equal(result.items.length, 20); assert.deepEqual(result.page_info, {number:3, size:20, has_next:true});
  assert.match(calls[0].sql, /LIMIT \$2 OFFSET \$3$/); assert.deepEqual(calls[0].args, ['fixture',21,40]);
  const legacy = await readList(pool, 'SELECT id FROM records WHERE owner=$1 ORDER BY id DESC', ['fixture'], null, 100);
  assert.equal(legacy.items.length, 100); assert.equal(legacy.page_info, undefined);
});

test('Photos keeps the existing workflow visible during refresh and retains its nodes when only the heartbeat changes', async () => {
  const dom = new JSDOM('<div id="view"></div><nav id="nav"></nav>', { runScripts: 'outside-only', pretendToBeVisual: true });
  const w = dom.window, d = w.document;
  const state = { kind:'product', view:'accept', page_info:{number:1,size:24,pages:1,total:1}, tab_counts:{accept:1}, queue:{enabled:true,pending_count:0,now:'2026-01-01T00:00:00Z',worker_at:'2026-01-01T00:00:00Z'}, counts:{catalogue:1,live:1}, extra_photos_live:0, items:[{sku:'EXAMPLE',name:'Example device',state:'live',review_state:'accept',accept_fp:'0123456789abcdef',flags:[]}], gallery_items:[], can_write:false };
  let pending = null, hold = false;
  w.$ = selector => d.querySelector(selector);
  w.esc = x => String(x ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
  w.when = x => x; w.VIEWS = {}; w.TABS = {}; w.ROLE_TABS = {}; w.go = () => {}; w.tab = 'assets'; w.toast = () => {};
  w.api = async () => { if (hold) await new Promise(resolve => { pending = resolve; }); return JSON.parse(JSON.stringify(state)); };
  w.eval(fs.readFileSync(new URL('../admin/assets.js', import.meta.url), 'utf8'));
  await w.VIEWS.assets(); const card = d.querySelector('.as-review-card'); assert.ok(card);
  hold = true; state.queue.now = '2026-01-01T00:00:15Z'; state.queue.worker_at = state.queue.now;
  const refresh = w.VIEWS.assets(); assert.equal(d.querySelector('.as-review-card'), card); assert.equal(d.querySelector('.as-loading'), null);
  pending(); await refresh; assert.equal(d.querySelector('.as-review-card'), card);
  hold = false; state.items = []; state.tab_counts.accept = 0; state.page_info.total = 0;
  await w.VIEWS.assets(); assert.equal(d.querySelector('.as-review-card'), null); assert.ok(d.querySelector('.as-empty'));
  w.close();
});
