import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM, VirtualConsole } from 'jsdom';
import { storefrontSource } from './support/storefront.js';
const sku='SRTS-AP-CIS-CW9163E', other='SRTS-FW-CIS-SECURE-FIREWALL-1210CE', svc='SV-NET-001', sleep=ms=>new Promise(r=>setTimeout(r,ms));
const manifest={ i:{ [svc]:['svc.webp',640,640,'12345678'], [svc+'.g2']:['svc2.webp',640,640,'12345678'] }, s:{} };
function boot(saved) {
  const errors=[], vc=new VirtualConsole();vc.on('jsdomError',e=>errors.push(e.message));
  const dom=new JSDOM(storefrontSource(),{url:'https://shop.test/#services',runScripts:'dangerously',pretendToBeVisual:true,virtualConsole:vc,beforeParse(w){
    w.scrollTo=()=>{};w.fetch=async url=>({ok:String(url).endsWith('manifest.json'),json:async()=>manifest});w.matchMedia=()=>({matches:false,addListener(){},removeListener(){},addEventListener(){},removeEventListener(){}});
    w.HTMLDialogElement.prototype.showModal=function(){this.setAttribute('open','')};w.HTMLDialogElement.prototype.close=function(){this.removeAttribute('open')};if(saved)w.localStorage.setItem('sr_wish',saved);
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
    const dialog=d.querySelector('#dlg');assert.ok(dialog.open);assert.ok(dialog.classList.contains('comparison-dialog'));assert.ok(dialog.querySelector('.compare-head #dlgt'));assert.equal(dialog.querySelectorAll('th[scope=col]').length,3);
    dialog.querySelector('#compare-differences').click();assert.ok(dialog.classList.contains('compare-only-differences'));
    dialog.querySelector('[data-add="'+sku+'"]').click();assert.equal(JSON.parse(w.localStorage.getItem('sr_cart'))[sku],1);
    dialog.querySelector('[data-cmp="'+other+'"]').click();assert.equal(dialog.open,false);assert.deepEqual(JSON.parse(w.localStorage.getItem('sr_cmp')),[sku]);assert.deepEqual(errors,[]);
  }finally{dom.window.close()}
});

test('comparison group labels have a dedicated pinned column and removing a product preserves the differences filter',async()=>{
  const {dom,w,errors}=boot();try{
    await sleep(100);const d=w.document,third=w.eval('P.find(x=>x.id!=='+JSON.stringify(sku)+'&&x.id!=='+JSON.stringify(other)+').id');
    w.eval('cmp='+JSON.stringify([sku,other,third])+';upd()');d.querySelector('#cmpgo').click();await sleep(100);
    const dialog=d.querySelector('#dlg'),table=dialog.querySelector('.compare-table');
    assert.equal(table.dataset.count,'3');assert.equal(table.querySelectorAll('thead th').length,4);
    for(const row of table.querySelectorAll('.compare-group')){assert.equal(row.cells[0].getAttribute('scope'),'row');assert.equal(row.cells[1].colSpan,3);assert.equal(row.cells[1].getAttribute('aria-hidden'),'true')}
    dialog.querySelector('#compare-differences').click();dialog.querySelector('[data-cmp="'+third+'"]').click();await sleep(80);
    assert.ok(dialog.open);assert.equal(dialog.querySelector('.compare-table').dataset.count,'2');assert.ok(dialog.querySelector('#compare-differences').checked);
    assert.ok(dialog.classList.contains('compare-only-differences'));assert.deepEqual(errors,[]);
  }finally{dom.window.close()}
});
