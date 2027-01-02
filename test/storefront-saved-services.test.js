import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM, VirtualConsole } from 'jsdom';
import { storefrontSource } from './support/storefront.js';
const sku='SRTS-AP-CIS-CW9163E', other='SRTS-FW-CIS-SECURE-FIREWALL-1210CE', svc='SV-NET-001', sleep=ms=>new Promise(r=>setTimeout(r,ms));
const manifest={ i:{ [sku]:['primary.webp',640,640,'12345678'], [sku+'.g2']:['detail.webp',640,640,'12345678'], [svc]:['svc.webp',640,640,'12345678'], [svc+'.g2']:['svc2.webp',640,640,'12345678'] }, s:{} };
function boot(saved, compared) {
  const errors=[], vc=new VirtualConsole();vc.on('jsdomError',e=>errors.push(e.message));
  const dom=new JSDOM(storefrontSource(),{url:'https://shop.test/#services',runScripts:'dangerously',pretendToBeVisual:true,virtualConsole:vc,beforeParse(w){
    w.scrollTo=()=>{};w.fetch=async url=>({ok:String(url).endsWith('manifest.json'),json:async()=>manifest});w.matchMedia=()=>({matches:false,addListener(){},removeListener(){},addEventListener(){},removeEventListener(){}});
    w.HTMLDialogElement.prototype.showModal=function(){this.setAttribute('open','')};w.HTMLDialogElement.prototype.close=function(){this.removeAttribute('open')};if(saved)w.localStorage.setItem('sr_wish',saved);if(compared)w.localStorage.setItem('sr_cmp',compared);
  }});return{dom,w:dom.window,errors};
}
test('save services and products, browse a filtered shortlist, retain across reload, remove and add to quote',async()=>{
  const {dom,w,errors}=boot();let reload;
  try {
    await sleep(150);
    const d=w.document, search=d.querySelector('#svc-q');search.value='network audit';search.dispatchEvent(new w.Event('input',{bubbles:true}));
    const service=d.querySelector('#slist article');assert.ok(service.querySelector('[data-card-gallery]'));assert.match(service.querySelector('img').src,/svc\.webp/);
    service.querySelector('[data-gallery-step="1"]').click();assert.match(service.querySelector('img').src,/svc2\.webp/);
    service.querySelector('[data-wish]').click();assert.equal(service.querySelector('[data-wish]').getAttribute('aria-pressed'),'true');
    const q=d.querySelector('#q');q.value=sku;q.dispatchEvent(new w.Event('input',{bubbles:true}));await sleep(150);d.querySelector('#plist [data-wish="'+sku+'"]').click();
    assert.deepEqual(JSON.parse(w.localStorage.getItem('sr_wish')),[svc,sku]);assert.equal(d.querySelector('#saved-count').textContent,'2');
    w.location.hash='#saved';await sleep(50);assert.equal(d.querySelectorAll('#saved-list article').length,2);
    d.querySelector('[data-saved-filter=service]').click();assert.equal(d.querySelectorAll('#saved-list article').length,1);
    d.querySelector('#saved-list [data-add]').click();assert.equal(JSON.parse(w.localStorage.getItem('sr_cart'))[svc],1);
    reload=boot(w.localStorage.getItem('sr_wish'));reload.w.location.hash='#saved';await sleep(150);assert.equal(reload.w.document.querySelectorAll('#saved-list article').length,2);
    reload.w.document.querySelector('#saved-list [data-wish="'+svc+'"]').click();assert.deepEqual(JSON.parse(reload.w.localStorage.getItem('sr_wish')),[sku]);assert.deepEqual(errors,[]);
  }finally{dom.window.close();reload?.dom.window.close()}
});
test('comparison has a separate title, accessible table, difference filter and remove/quote actions',async()=>{
  const {dom,w,errors}=boot();try{
    await sleep(100);const d=w.document;w.eval(`cmp=['${sku}','${other}'];upd()`);d.querySelector('#cmpgo').click();await sleep(100);
    const dialog=d.querySelector('#dlg');assert.ok(dialog.open);assert.ok(dialog.classList.contains('comparison-dialog'));assert.ok(dialog.querySelector('.compare-head #dlgt'));assert.equal(dialog.querySelectorAll('.compare-overview th[scope=col]').length,3);
    dialog.querySelector('#compare-differences').click();assert.ok(dialog.classList.contains('compare-only-differences'));
    dialog.querySelector('[data-add="'+sku+'"]').click();assert.equal(JSON.parse(w.localStorage.getItem('sr_cart'))[sku],1);
    dialog.querySelector('[data-cmp="'+other+'"]').click();assert.equal(dialog.open,false);assert.deepEqual(JSON.parse(w.localStorage.getItem('sr_cmp')),[sku]);assert.deepEqual(errors,[]);
  }finally{dom.window.close()}
});

test('comparison keeps all selected items in order and removing a product preserves the differences filter',async()=>{
  const {dom,w,errors}=boot();try{
    await sleep(100);const d=w.document,third=w.eval('P.find(x=>x.id!=='+JSON.stringify(sku)+'&&x.id!=='+JSON.stringify(other)+').id');
    w.eval('cmp='+JSON.stringify([sku,other,third])+';upd()');d.querySelector('#cmpgo').click();await sleep(100);
    const dialog=d.querySelector('#dlg'),table=dialog.querySelector('.compare-table');
    assert.equal(table.dataset.count,'3');assert.equal(table.querySelectorAll('.compare-overview th').length,4);
    const scroll=dialog.querySelector('.compare-scroll'),previous=dialog.querySelector('[data-compare-shift="-1"]'),next=dialog.querySelector('[data-compare-shift="1"]');
    assert.ok(previous&&next);Object.defineProperties(scroll,{clientWidth:{value:600},scrollWidth:{value:900}});
    scroll.dispatchEvent(new w.Event('scroll'));assert.equal(previous.disabled,true);assert.equal(next.disabled,false);
    next.click();assert.equal(scroll.scrollLeft,300);assert.equal(next.disabled,true);assert.equal(previous.disabled,false);
    previous.click();assert.equal(scroll.scrollLeft,0);assert.equal(previous.disabled,true);
    for(const row of table.querySelectorAll('.compare-group')){assert.equal(row.cells[0].getAttribute('scope'),'row');assert.equal(row.cells[1].colSpan,3);assert.equal(row.cells[1].getAttribute('aria-hidden'),'true')}
    dialog.querySelector('#compare-differences').click();dialog.querySelector('[data-cmp="'+third+'"]').click();await sleep(80);
    assert.ok(dialog.open);assert.equal(dialog.querySelector('.compare-table').dataset.count,'2');assert.equal(dialog.querySelector('.compare-shift'),null);assert.ok(dialog.querySelector('#compare-differences').checked);
    assert.ok(dialog.classList.contains('compare-only-differences'));assert.deepEqual(errors,[]);
  }finally{dom.window.close()}
});

test('comparison names and attribute bands share the same item order; photo preview opens the existing gallery',async()=>{
  const {dom,w,errors}=boot();try{
    await sleep(150);const d=w.document;w.eval(`cmp=['${sku}','${other}'];upd()`);d.querySelector('#cmpgo').click();await sleep(70);
    const dialog=d.querySelector('#dlg'),table=dialog.querySelector('.compare-table');
    assert.deepEqual([...table.querySelectorAll('.compare-mobile-heading th')].map(x=>x.textContent),[...table.querySelectorAll('.compare-product>b')].map(x=>x.textContent));
    for(const row of table.querySelectorAll('tbody tr.compare-same,tbody tr.compare-different')){
      assert.ok(row.querySelector('th[scope=row] .compare-label'));assert.equal(row.querySelectorAll('td').length,2);
    }
    const photo=dialog.querySelector('[data-card-gallery="'+sku+'"] [data-photo-zoom]');
    assert.ok(photo.closest('.pc-gallery-preview'));assert.equal(dialog.querySelectorAll('[data-gallery-step]').length,0);
    photo.dispatchEvent(new w.KeyboardEvent('keydown',{bubbles:true,key:'Enter'}));
    const viewer=d.querySelector('.sr-photo-viewer');assert.ok(viewer.open);assert.ok(dialog.open);assert.match(viewer.querySelector('img').src,/primary\.webp/);
    viewer.querySelector('[data-viewer-step="1"]').click();assert.match(viewer.querySelector('img').src,/detail\.webp/);
    viewer.querySelector('[data-viewer-close]').click();assert.ok(!viewer.open);assert.ok(dialog.open);
    assert.deepEqual(errors,[]);
  }finally{dom.window.close()}
});
test('services and products can share a comparison; service tax and billing remain distinct and quote actions work',async()=>{
  const {dom,w,errors}=boot();try{
    await sleep(150);const d=w.document,second=w.eval('S[1].id');
    d.querySelector('#slist [data-cmp="'+svc+'"]').click();
    d.querySelector('#slist [data-cmp="'+second+'"]').click();
    assert.equal(d.querySelector('#cmp-kind').textContent,'Compare services');
    d.querySelector('#cmpgo').click();const dialog=d.querySelector('#dlg');
    assert.equal(dialog.querySelector('#dlgt').textContent,'Compare services');
    assert.match(dialog.textContent,/SAC \/ GST/);assert.match(dialog.textContent,/Per audit/);
    assert.doesNotMatch(dialog.textContent,/Manufacturer specifications|undefined/);
    dialog.querySelector('[data-add="'+svc+'"]').click();assert.equal(JSON.parse(w.localStorage.getItem('sr_cart'))[svc],1);
    dialog.close();w.eval(`cmp.push('${sku}');upd()`);d.querySelector('#cmpgo').click();await sleep(70);
    assert.equal(dialog.querySelector('#dlgt').textContent,'Compare items');assert.match(dialog.textContent,/HSN or SAC \/ GST/);
    const brand=[...dialog.querySelectorAll('tr')].find(row=>row.querySelector('th')?.textContent==='Brand');
    assert.deepEqual([...brand.querySelectorAll('td')].map(x=>x.textContent),['Not applicable','Not applicable','Cisco']);
    dialog.querySelector('#compare-clear').click();assert.deepEqual(JSON.parse(w.localStorage.getItem('sr_cmp')),[]);assert.ok(!dialog.open);
    assert.deepEqual(errors,[]);
  }finally{dom.window.close()}
});

test('the four-item limit, saved selection and verified technical rows survive a mixed comparison',async()=>{
  const {dom,w,errors}=boot();let reload;try{
    await sleep(150);const d=w.document,services=[...d.querySelectorAll('#slist [data-cmp]')].slice(0,5).map(x=>x.dataset.cmp);
    for(const id of services)d.querySelector('#slist [data-cmp="'+id+'"]').click();
    assert.deepEqual(JSON.parse(w.localStorage.getItem('sr_cmp')),[...services.slice(0,4)]);
    reload=boot(null,JSON.stringify([sku,other,svc]));await sleep(150);
    const rd=reload.w.document;
    assert.equal(rd.querySelector('#cmpn').textContent,'3');
    assert.equal(rd.querySelector('#cmp-kind').textContent,'Compare items');
    reload.w.SRProductDetails={...reload.w.SRProductDetails,comparisonTechnical:async x=>({specifications:[{group:'Network',label:'Test metric',value:x.id===sku?'10':'20'}]})};
    rd.querySelector('#cmpgo').click();await sleep(60);
    const row=[...rd.querySelectorAll('#compare-tech tr')].find(r=>r.querySelector('th')?.textContent==='Test metric');
    assert.ok(row.classList.contains('compare-different'));
    assert.deepEqual([...row.querySelectorAll('td')].map(c=>c.textContent),['10','20','Not applicable']);
    assert.deepEqual(errors,[]);assert.deepEqual(reload.errors,[]);
  }finally{dom.window.close();reload?.dom.window.close()}
});

test('comparison centers short facts and missing statuses, but leaves descriptive prose left-aligned',async()=>{
  const {dom,w,errors}=boot(null,JSON.stringify([sku,other,svc]));try{
    await sleep(150);const d=w.document;
    w.SRProductDetails={...w.SRProductDetails,comparisonTechnical:async x=>({specifications:[
      {group:'Network',label:'Metric',value:x.id===sku?'6 Gbps (FTD, 1024 B)':'Confirm configuration and the applicable test conditions before ordering.'},
      {group:'Network',label:'Description',value:x.id===sku?'Fast. Confirm separately.':'Not specified'}]})};
    d.querySelector('#cmpgo').click();await sleep(60);
    const dialog=d.querySelector('#dlg'),cells=name=>[...dialog.querySelectorAll('tr')].find(r=>r.querySelector('th')?.textContent===name).querySelectorAll('td');
    assert.ok([...cells('Brand')].every(c=>c.classList.contains('compare-value-short')));
    assert.ok(cells('Overview')[0].classList.contains('compare-value-long'));
    assert.ok(cells('Metric')[0].classList.contains('compare-value-short'));
    assert.ok(cells('Metric')[1].classList.contains('compare-value-long'));
    assert.ok(cells('Metric')[2].classList.contains('compare-value-short'));
    assert.ok(cells('Description')[0].classList.contains('compare-value-long'));
    assert.ok(cells('Description')[1].classList.contains('compare-value-short'));
    assert.ok(cells('Metric')[0].classList.contains('diff'));
    assert.deepEqual(errors,[]);
  }finally{dom.window.close()}
});
