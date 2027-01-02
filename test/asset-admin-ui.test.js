// Render the real Photos script with a small DOM stub; exercise live event handlers.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { paginateAssetOverview } from '../src/assetAdmin.js';
const code = fs.readFileSync(new URL('../admin/assets.js', import.meta.url), 'utf8');
const row = (sku, props) => ({ sku, name: sku, state: 'live', flags: [], ...props });
const replacement = row('SKU-A', { review_state:'accept', accept_fp:'a'.repeat(16), replacement_id:'drive-id', thumb:'/a.webp' });
const approval = row('SKU-A.g2', { state:'pending', review_state:'approve', approve_fp:'b'.repeat(16), flags:['drive_upload_confirm_source_rights'], parent_sku:'SKU-A', gallery_slot:2 });
const service = row('SV-NET-001', { review_state:'accept', accept_fp:'c'.repeat(16) });
const serviceApproval = row('SV-NET-001.g2', { state:'pending', review_state:'approve', approve_fp:'d'.repeat(16), parent_sku:'SV-NET-001', gallery_slot:2 });
const file = { name:'SKU-A.jpg', status:'CHECKSUM_MISMATCH', item:'SKU-A', reason:'replacement_waiting_for_accept' };
const svFile = { id:'service-drive-file',name:'sv-net-001__2.png',status:'UNMAPPED', reason:'name_is_not_a_product_id', needs_resync:true };
function screen({ can_write = true, adapt = r=>r, extra = [], pending = [], recent = [] } = {}) {
  const views = {}, elements = new Map(), buttons = {}, tabs = {}, posts = [], calls = [], prompts = [], timers = new Map(), reviews = {};
  let html='', renders=0, nextTimer=0, allow=true, tab='assets';
  const element = () => ({ value:'', innerHTML:'', attrs:{}, addEventListener(type, cb){this[type]=cb;}, setAttribute(k,v){this.attrs[k]=v;}, getAttribute(k){return this.attrs[k];} });
  const view = { get innerHTML(){return html;}, set innerHTML(v){html=v;renders++;elements.clear();for (const k of Object.keys(buttons)) delete buttons[k];for (const k of Object.keys(tabs)) delete tabs[k];},querySelectorAll(selector){
    const re = selector === '[data-as-tab]' ? /<button[^>]*data-as-tab="([^"]+)"/g : selector === 'button[data-as]' ? /<button[^>]*data-as="([^"]+)" data-sku="([^"]+)"(?: data-fp="([^"]+)")?/g : selector === '[data-as-review]' ? /<button[^>]*data-as-review="([^"]+)"/g : null;
    return re ? [...html.matchAll(re)].map(m=>{const b=element(); if(selector==='[data-as-tab]'){b.dataset={asTab:m[1]};tabs[m[1]]=b; b.getBoundingClientRect=()=>{const left=Object.keys(tabs).indexOf(m[1])*140-elem('#as-workflows').scrollLeft;return {left,right:left+140};}; b.focus=()=>{};} else if(selector==='[data-as-review]'){b.dataset={asReview:m[1]}; reviews[m[1]]=b;} else{b.dataset={as:m[1],sku:m[2],fp:m[3]};buttons[m[1]+':'+m[2]]=b;}return b;}) : [];
  }};
  const elem = id => {
    if(id==='#view')return view;
    if(!html.includes('id="'+id.slice(1)+'"'))return null;
    if(!elements.has(id)){
      const e=element();
      if(id==='#as-workflows'){
        let left=0; e.clientWidth=360;e.scrollWidth=980;
        Object.defineProperty(e,'scrollLeft',{get:()=>left,set:v=>{left=Math.max(0,Math.min(e.scrollWidth-e.clientWidth,v));}});
        e.scrollBy=({left:dx})=>{e.scrollLeft+=dx;e.scroll?.();};
        e.getBoundingClientRect=()=>({left:0,right:e.clientWidth});
        e.querySelector=()=>tabs[/data-as-tab="([^"]+)" aria-pressed="true"/.exec(html)?.[1]];
      }
      elements.set(id,e);
    }
    return elements.get(id);
  };
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const api = async (method, path, body) => {
    if(method==='POST'){posts.push(JSON.parse(JSON.stringify(body)));return {};}
    calls.push(path); const url=new URL(path,'https://test.local'), p=Object.fromEntries(url.searchParams), kind=p.kind, sv=kind==='service';
    if(url.pathname.endsWith('/queue'))return adapt({kind,enabled:true,pending_count:pending.length,token:'fixed',worker_at:null},path);
    const r={kind,can_write,queue:{enabled:true,pending,recent,worker_at:null},counts:{catalogue:2,live:1},review_counts:{accept:1,approve:1,approved_not_live:0},jobs:[],extra_photos_live:0,service_sync_current:false,
      items:sv?[service,...extra.filter(i=>i.sku.startsWith('SV-'))]:[replacement,row('SKU-B',{}),...extra.filter(i=>!i.sku.startsWith('SV-'))],
      gallery_items:sv?[serviceApproval]:[approval],uploads:sv?[svFile]:[file]};
    return adapt(paginateAssetOverview(r,{view:p.view,page:p.page,pageSize:p.page_size,q:p.q,filter:p.filter}),path);
  };
  let route = {}; const SRTSPageRoutes = {section:()=>route.section,workflow:()=>route.workflow,writePortal:(_area,_tab,next)=>{route={...route,...next};}};
  vm.runInNewContext(code,{SRTSPageRoutes,VIEWS:views,go(){},TABS:{},ROLE_TABS:{},$:elem, api,esc,when:String,toast(){}, document:{hidden:false,activeElement:null,getElementById:()=>null,querySelector:()=>null}, get tab(){return tab;},clearTimeout:id=>timers.delete(id),setTimeout:fn=>{timers.set(++nextTimer,fn);return nextTimer;},confirm:msg=>{prompts.push(msg);return allow;}});
  const settle=()=>new Promise(resolve=>setImmediate(resolve));
  return {views,elem,buttons,tabs,reviews,posts,calls,prompts,settle,timers,get html(){return html;},get renders(){return renders;}, allow:v=>{allow=v;},leave:()=>{tab='overview';}, async select(v){tabs[v].click();await settle();}, async section(v){elem(v==='service'?'#as-services':'#as-products').click();await settle();}};
}
test('only the selected workflow is mounted; replacements, approval previews, Drive and requests load separately',async()=>{
  const s=screen();await s.views.assets();
  assert.match(s.html,/data-as="accept" data-sku="SKU-A"/);assert.match(s.html,/data-as="reject_replacement" data-sku="SKU-A" data-fp="a{16}"/);
  assert.doesNotMatch(s.html,/data-as="reject" data-sku="SKU-A"|SKU-A__2|as-upload-card/);
  assert.match(s.html,/class="as-review-actions" role="group"/);assert.match(s.html,/drive.google.com\/file\/d\/drive-id\/view/);
  assert.match(s.html,/data-as-photo=.*loading="lazy"/);
  await s.select('approve');assert.match(s.html,/SKU-A__2/);assert.match(s.html,/preview\/SKU-A.g2\/after/);
  assert.match(s.html,/data-as="reject" data-sku="SKU-A.g2"/);assert.doesNotMatch(s.html,/data-as="accept"/);
  await s.select('drive');assert.match(s.html,/data-as-review="SKU-A"/);assert.doesNotMatch(s.html,/as-review-card/);
  s.reviews['SKU-A'].click();await s.settle();assert.match(s.calls.at(-1),/view=accept.*q=SKU-A/);
  await s.select('requests');assert.doesNotMatch(s.html,/as-review-card|as-upload-card/);
});
test('read-only users can review but cannot write in either section',async()=>{
  const s=screen({can_write:false});await s.views.assets();assert.match(s.html,/Accept replacement first/);
  assert.doesNotMatch(s.html,/data-as="(?:accept|approve|reject_replacement|reject)"|id="as-pub"/);
  await s.section('service');await s.select('approve');assert.match(s.html,/SV-NET-001__2/);assert.doesNotMatch(s.html,/data-as="approve"/);
});
test('mixed payloads cannot expose other section cards, drive items or history',async()=>{
  const s=screen({adapt:(r)=>({...r,items:[...r.items,r.kind==='service'?replacement:service],uploads:[...r.uploads,r.kind==='service'?file:svFile],requests:[...r.requests,{type:'approve',sku:'SV-NET-001',ok:true,message:'service approved'},{type:'approve',sku:'SKU-A',ok:true,message:'product approved'}]})});
  await s.views.assets();assert.doesNotMatch(s.html,/SV-NET-001/);
  await s.section('service');assert.match(s.html,/data-as="accept" data-sku="SV-NET-001"/);assert.doesNotMatch(s.html,/data-sku="SKU-A"/);
  await s.select('drive');assert.match(s.html,/Waiting for resync/);assert.match(s.html,/file\/d\/service-drive-file\/view/);assert.doesNotMatch(s.html,/SKU-A.jpg/);
  await s.select('requests');assert.match(s.html,/service approved/);assert.doesNotMatch(s.html,/product approved/);
});
test('mismatched API response fails closed',async()=>{
  const s=screen({adapt:r=>({...r,view:undefined})});await s.views.assets();
  assert.match(s.html,/older or mismatched image approval version/);assert.doesNotMatch(s.html,/data-as="approve"|data-as="accept"/);
});
test('replacement action groups remain transparent and reject only the exact replacement',async()=>{
  const css=fs.readFileSync(new URL('../admin/admin.css',import.meta.url),'utf8');
  assert.match(css,/\.as-review-bottom>\.as-review-actions\{[^}]*margin:0;padding:0;border:0;background:transparent/);
  assert.match(css,/\.as-review-bottom>\.as-review-actions\{grid-template-columns:minmax\(0,1fr\)\}/);
  const s=screen();await s.views.assets();s.allow(false);
  s.buttons['reject_replacement:SKU-A'].click();assert.equal(s.posts.length,0);assert.match(s.prompts[0],/current photo and its approval stay unchanged/i);
  s.allow(true);s.buttons['reject_replacement:SKU-A'].click();await s.settle();
  assert.deepEqual(s.posts,[{type:'reject_replacement',sku:'SKU-A',fp:'a'.repeat(16)}]);
  await s.section('service');assert.match(s.html,/data-as="reject_replacement" data-sku="SV-NET-001" data-fp="c{16}"/);
  assert.doesNotMatch(s.html,/data-as="reject" data-sku="SV-NET-001"/);
});
test('page navigation, search and bulk approval use only the selected page',async()=>{
  const extra=Array.from({length:50},(_,n)=>row('SKU-P'+String(n).padStart(2,'0'),{review_state:'approve',approve_fp:'e'.repeat(16)}));
  const s=screen({extra});await s.views.assets();await s.select('approve');
  assert.equal((s.html.match(/data-review-sku=/g)||[]).length,10);assert.match(s.html,/1–10 of 51/);assert.match(s.calls.at(-1),/page_size=10/);
  s.elem('#as-next').click();await s.settle();assert.match(s.html,/11–20 of 51/);
  s.elem('#as-size').change({target:{value:'20'}});await s.settle();assert.match(s.html,/1–20 of 51/);assert.match(s.calls.at(-1),/page=1.*page_size=20/);
  s.elem('#as-next').click();await s.settle();assert.match(s.html,/21–40 of 51/);
  s.elem('#as-all').click();await s.settle();assert.equal(s.posts[0].items.length,20);assert.ok(s.posts[0].items.every(i=>i.sku!=='SKU-A.g2'));
  s.elem('#as-q').value='SKU-P49';s.elem('#as-search').submit({preventDefault(){}});await s.settle();
  assert.match(s.html,/SKU-P49/);assert.match(s.html,/1–1 of 1/);assert.doesNotMatch(s.html,/data-review-sku="SKU-P48"/);
  await s.section('service');assert.match(s.calls.at(-1),/kind=service.*page=1&q=&filter=all/);
});
test('unchanged queue poll does not redraw cards; changed queue reloads just the current workflow; leaving stops polling',async()=>{
  let token='fixed';const s=screen({pending:[{id:'pending1',type:'accept',sku:'SKU-A'}],adapt:(r,p)=>p.includes('/queue?')?{...r,token}:{...r,queue:{...r.queue,token}}});
  await s.views.assets();const count=s.renders, timer=[...s.timers.values()].at(-1);await timer();assert.equal(s.renders,count);assert.match(s.calls.at(-1),/\/queue\?/);
  token='changed';await [...s.timers.values()].at(-1)();assert.ok(s.renders>count);assert.match(s.calls.at(-1),/view=accept/);
  s.leave();const n=s.calls.length;await [...s.timers.values()].at(-1)();assert.equal(s.calls.length,n);
});
test('a delayed previous section response cannot overwrite the current section',async()=>{
  let unblock;const s=screen({adapt:(r,p)=>p.includes('kind=product')?new Promise(resolve=>{unblock=()=>resolve(r);}):r});
  const first=s.views.assets();await s.settle();await s.section('service');unblock();await first;
  assert.match(s.html,/Service image approvals/);assert.doesNotMatch(s.html,/data-sku="SKU-A"/);
});


test('the workflow rail scrolls without requests, exposes both arrows and reveals the selected tab after rerender',async()=>{
  const s=screen();await s.views.assets();
  assert.equal((s.html.match(/data-as-tab=/g)||[]).length,7);
  assert.match(s.html,/id="as-nav-prev"[^>]*aria-label="Scroll workflows left"[^>]*aria-controls="as-workflows"/);
  assert.match(s.html,/id="as-nav-next"[^>]*aria-label="Scroll workflows right"/);
  const rail=s.elem('#as-workflows'),prev=s.elem('#as-nav-prev'),next=s.elem('#as-nav-next'),calls=s.calls.length;
  assert.equal(prev.getAttribute('aria-disabled'),'true');assert.equal(next.getAttribute('aria-disabled'),'false');
  prev.click();assert.equal(rail.scrollLeft,0);
  next.click();assert.ok(rail.scrollLeft>0);assert.equal(prev.getAttribute('aria-disabled'),'false');
  next.click();next.click();assert.equal(rail.scrollLeft,620);assert.equal(next.getAttribute('aria-disabled'),'true');
  assert.equal(s.calls.length,calls,'navigation arrows only scroll');
  await s.select('catalogue');assert.match(s.html,/data-as-tab="catalogue" aria-pressed="true"/);
  assert.equal(s.elem('#as-workflows').scrollLeft,620);
  await s.section('service');assert.match(s.calls.at(-1),/kind=service.*view=catalogue/);
  assert.equal(s.elem('#as-workflows').scrollLeft,620);
});

test('main, gallery, and no-preview cards have the same structural bands; scoped responsive styles align row peers',async()=>{
  const extra=[row('SKU-PROBLEM',{state:'problem',review_state:'problem',reason:'processor_crashed'}),row('SKU-LIVE',{thumb:'/live.webp',extra_live:1,extra_candidates:1,approved_by:'Reviewer'})];
  const s=screen({extra});await s.views.assets();await s.select('catalogue');
  const cards=[...s.html.matchAll(/<article class="glass as-review-card" data-review-sku="([^"]+)">([\s\S]*?)<\/article>/g)];
  assert.ok(cards.length>=5);
  for(const [,sku,html] of cards){
    assert.match(html,/<header class="as-review-head">[\s\S]*?<\/header>\s*<div class="as-review-media">/,`consistent header/media: ${sku}`);
    assert.match(html,/<div class="as-review-bottom">/,`lower content band: ${sku}`);
  }
  assert.match(cards.find(c=>c[1]==='SKU-PROBLEM')[2],/as-no-image/);
  assert.match(cards.find(c=>c[1]==='SKU-LIVE')[2],/as-review-notes/);
  assert.match(s.html,/data-as-photo=.*loading="lazy"/);
  const css=fs.readFileSync(new URL('../admin/admin.css',import.meta.url),'utf8');
  assert.match(css,/\.as-review-list,\.as-upload-list\{[^}]*align-items:stretch[^}]*gap:var\(--as-gap,1rem\)/);
  assert.doesNotMatch(css,/\.as-review-list\{align-items:start\}/);
  assert.match(css,/\.as-review-card\{display:grid;grid-row:span 3;grid-template-rows:subgrid/);
  assert.match(css,/\.as-review-card>\.as-review-media\{grid-row:2\}/);
  assert.match(css,/\.as-photo-frame\{[^}]*flex:none;[^}]*block-size:var\(--as-preview-height,14rem\)/);
  assert.match(css,/\.as-photos\{[^}]*align-items:start;align-content:start;flex:none/);
  assert.doesNotMatch(css,/\.as-no-image\{[^}]*(?:min-block-size|align-self:stretch)/);
  assert.match(css,/\.as-workflows\{display:flex;flex-wrap:nowrap;[^}]*overflow-x:auto/);
  assert.doesNotMatch(css,/\.as-workflows\{[^}]*grid-template-columns/);
  assert.match(css,/#as-screen \.as-workflow-panel>\*\{margin:0\}/);
  assert.match(css,/@media\(max-width:38rem\)\{\.as-review-list,\.as-upload-list\{grid-template-columns:minmax\(0,1fr\)/);
});


test('Drive actions always occupy the last dedicated band, regardless of optional metadata or issue type',async()=>{
  const duplicate={id:'dup-file',name:'netgear__gs724tp.avif',status:'DUPLICATE_NAME'};
  const pendingFile={...file,id:'replacement-file',by:'Reviewer',modified:'2026-12-26T12:00:00Z'};
  const unavailable={name:'unknown.jpg',status:'UNMAPPED',reason:'name_is_not_a_product_id'};
  const s=screen({adapt:r=>r.view==='drive'&&r.kind==='product'?{...r,uploads:[duplicate,pendingFile,unavailable]}:r});
  await s.views.assets();await s.select('drive');
  const cards=[...s.html.matchAll(/<article class="glass as-upload-card">([\s\S]*?)<\/article>/g)].map(m=>m[1]);
  assert.equal(cards.length,3);
  assert.match(cards[0],/<div class="as-upload-body"><p>Different or unverified files[\s\S]*?<\/div><div class="as-upload-actions"><a[^>]*file\/d\/dup-file\/view[^>]*>Open in Drive<\/a><\/div>$/);
  assert.match(cards[1],/<div class="as-upload-body">[\s\S]*Reviewer[\s\S]*?<\/div><div class="as-upload-actions"><button[^>]*data-as-review="SKU-A">Review replacement<\/button><\/div>$/);
  assert.match(cards[2],/<div class="as-upload-body">[\s\S]*?<\/div>$/);
  assert.doesNotMatch(cards[2],/as-upload-actions/,'no empty action bands');
  // A replacement still opens the exact accept workflow with its SKU selected.
  s.reviews['SKU-A'].click();await s.settle();
  assert.match(s.calls.at(-1),/kind=product.*view=accept.*q=SKU-A/);
  await s.section('service');await s.select('drive');
  assert.match(s.html,/<div class="as-upload-actions"><a[^>]*file\/d\/service-drive-file\/view/);
  assert.doesNotMatch(s.html,/dup-file|replacement-file/);
  const css=fs.readFileSync(new URL('../admin/admin.css',import.meta.url),'utf8');
  assert.match(css,/\.as-upload-card>\.as-upload-body\{[^}]*flex:1 0 auto/);
  assert.match(css,/\.as-upload-card>\.as-upload-actions\{[^}]*flex:0 0 auto;[^}]*margin:0/);
  assert.match(css,/#as-screen \.as-upload-actions>\.btn\{[^}]*margin:0/);
  assert.doesNotMatch(css,/\.as-upload-card \.btn\{[^}]*margin-top:auto/);
});

test('all unavailable previews have exactly the same inert tile as each other and share the actual image frame',async()=>{
  const extra=[row('SKU-NO1',{state:'problem',review_state:'problem',reason:'processor_crashed'}),row('SKU-NO2',{state:'problem',review_state:'problem',reason:'timeout'}),row('SKU-NO3',{state:'held',reason:'Duplicate source'}),row('SKU-LIVE',{thumb:'/live.webp'})];
  const s=screen({extra});await s.views.assets();await s.select('catalogue');
  const placeholders=()=>[...s.html.matchAll(/<div class="as-photo-tile as-photo-placeholder">[\s\S]*?<\/div>/g)].map(m=>m[0]);
  const catalogue=placeholders();assert.ok(catalogue.length>=4);assert.equal(new Set(catalogue).size,1);
  assert.match(catalogue[0],/<span class="as-photo-frame as-no-image">/);
  assert.match(catalogue[0],/<span class="as-photo-caption">No preview available<\/span>/);
  assert.doesNotMatch(catalogue[0],/<img|<button|data-as-photo|tabindex/);
  assert.match(s.html,/<button[^>]*data-as-photo="\/live.webp"[^>]*><span class="as-photo-frame"><img/);
  await s.select('problems');const problems=placeholders();assert.equal(problems.length,2);assert.equal(problems[0],catalogue[0]);
  const css=fs.readFileSync(new URL('../admin/admin.css',import.meta.url),'utf8');
  assert.match(css,/--as-preview-height:clamp\(9\.5rem,23vw,16rem\)/);
  assert.match(css,/\.as-photo-frame\{[^}]*block-size:var\(--as-preview-height,14rem\)/);
  assert.match(css,/\.as-photo-placeholder\{cursor:default\}/);
  assert.match(css,/\.as-review-media\{[^}]*width:100%/);
});

test('replacement Drive link is in the action band rather than stretching the preview and stays accessible read-only',async()=>{
  const s=screen({can_write:false});await s.views.assets();
  const card=[...s.html.matchAll(/<article class="glass as-review-card" data-review-sku="SKU-A">([\s\S]*?)<\/article>/g)][0][1];
  assert.match(card,/<div class="as-review-media"><div class="as-photos">[\s\S]*?<\/div><\/div>\s*<div class="as-review-bottom">/);
  assert.match(card,/<div class="as-review-actions"[^>]*><a[^>]*as-drive-link[^>]*file\/d\/drive-id\/view/);
  assert.doesNotMatch(card,/data-as="accept"|data-as="reject_replacement"/);
  const ui=screen();await ui.views.assets();
  assert.match(ui.html,/<div class="as-review-actions"[^>]*><a[^>]*as-drive-link[^>]*>[\s\S]*?<\/a><button[^>]*data-as="accept"[^>]*>[\s\S]*?data-as="reject_replacement"/);
});

test('Photos request cards fit the padded workflow grid and align with pagination without changing the shared table layout',async()=>{
 const s=screen({recent:[{type:'publish',ok:true,at:'2027-01-02T00:00:00Z',message:'Published fixture release'}]});
 await s.views.assets();await s.select('requests');
 assert.match(s.html,/<section class="glass panel as-workflow-panel"[\s\S]*?<div class="as-pagination sr-pages"[\s\S]*?<div class="tw"><table class="as-q">/);
 const css=fs.readFileSync(new URL('../admin/admin.css',import.meta.url),'utf8');
 assert.match(css,/#as-screen \.as-workflow-panel>\*\{margin:0\}/);
 assert.match(css,/#as-screen \.as-workflow-panel>\.tw\{width:100%;max-width:100%;min-width:0\}/);
 assert.match(css,/#as-screen \.as-q\[data-stack\] tbody tr\{margin-inline:0\}/);
});
