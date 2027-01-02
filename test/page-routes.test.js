import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';
import { STORE_PATHS, PORTAL_PAGE_PATHS, mountPortalPages, mountStorefront, withPageRoutes } from '../src/storefront.js';
import { safeNext } from '../src/redirect.js';

const root=path.dirname(fileURLToPath(new URL('../package.json',import.meta.url)));
const read=name=>fs.readFileSync(path.join(root,name),'utf8');
const script=read('assets/store/page-routes.js');
const fixture=(url, html='<div id="v-home"></div>')=>{
  const dom=new JSDOM(html,{url:'https://fixture.invalid'+url,runScripts:'outside-only'});
  dom.window.eval(script);return dom;
};
const historyEvent=w=>new Promise(resolve=>w.addEventListener('popstate',resolve,{once:true}));
const page=w=>w.location.pathname+w.location.search+w.location.hash;

test('store routes normalize old bookmarks, update history without a page reload, and preserve native anchors', async()=>{
  const dom=fixture('/#solution-wireless','<div id="v-home"></div><a id="products" href="/catalogue">Catalogue</a><a id="quote" href="/quote">Quote</a>');
  try{
    const w=dom.window,r=w.SRTSPageRoutes,d=w.document;
    assert.equal(page(w),'/solutions/wireless');assert.equal(r.storeKey(),'solution-wireless');
    const events=[];w.addEventListener('sr-page-route',()=>events.push(r.storeKey()));
    d.querySelector('#products').click();assert.equal(page(w),'/catalogue');
    const count=w.history.length;d.querySelector('#products').click();assert.equal(w.history.length,count);
    d.querySelector('#quote').click();assert.equal(page(w),'/quote');
    let changed=historyEvent(w);w.history.back();await changed;assert.equal(page(w),'/catalogue');
    changed=historyEvent(w);w.history.forward();await changed;assert.equal(page(w),'/quote');
    assert.deepEqual(events,['products','quote','products','quote']);
    w.location.hash='#audit';w.dispatchEvent(new w.HashChangeEvent('hashchange'));
    assert.equal(page(w),'/network-audit');assert.equal(r.storeKey(),'audit');
    w.location.hash='#section';w.dispatchEvent(new w.HashChangeEvent('hashchange'));
    assert.equal(w.location.hash,'#section');assert.equal(r.storeKey(),'audit');
  }finally{dom.window.close();}
});

test('portal paths, filter and subtab state are stable; unknown values and auth fragments are not promoted',()=>{
  const dom=fixture('/admin/#orders?status=unpaid','');
  try{
    const w=dom.window,r=w.SRTSPageRoutes;
    assert.equal(r.readPortal('admin').tab,'orders');assert.equal(r.readPortal('admin').filter,'status=unpaid');
    r.writePortal('admin','orders',{replace:true});
    assert.equal(page(w),'/admin/orders-invoices?status=unpaid');
    r.writePortal('admin','reports',{section:'gst'});
    assert.equal(page(w),'/admin/reports?section=gst');
    r.writePortal('admin','assets',{section:'service',workflow:'requests'});
    assert.equal(page(w),'/admin/photos?section=service&workflow=requests');
    r.writePortal('admin','reports',{section:'not-a-real-section',filter:'status=unpaid'});
    assert.equal(page(w),'/admin/reports');
    const n=w.history.length;r.writePortal('admin','constructor');assert.equal(w.history.length,n);
    assert.equal(safeNext('/admin/photos?section=service&workflow=requests','super_admin'),'/admin/photos?section=service&workflow=requests');
    assert.equal(safeNext('/admin/photos','customer'),'/account/');
  }finally{dom.window.close();}
  for(const fragment of ['#verify=fixture-token','#reset=fixture-token','#join=fixture-token','#digilocker=mfa_required']){
    const d=fixture('/account/'+fragment,'');
    try{
      d.window.SRTSPageRoutes.writePortal('account','home');
      assert.equal(page(d.window),'/account/'+fragment);
    }finally{d.window.close();}
  }
  const account=fixture('/account/warranty-amc?section=amc','');
  try{
    const r=account.window.SRTSPageRoutes;assert.equal(r.readPortal('account').tab,'service');
    assert.equal(r.section(),'amc');r.writePortal('account','orders');
    assert.equal(page(account.window),'/account/orders');
  }finally{account.window.close();}
});

test('published page includes the router before view code and rewrites only recognized anchors',()=>{
  const html=withPageRoutes(read('sri-ranga-emarket.html'));
  assert.ok(html.indexOf('/assets/store/page-routes.js') < html.indexOf('/assets/store/store.js'));
  assert.match(html,/href="\/solutions\/wireless"/);
  assert.match(html,/href="\/catalogue"/);
  assert.equal(withPageRoutes(html),html);
});
test('static shell middleware only accepts exact page GET/HEAD requests and never captures an API or asset',()=>{
  const middleware=[];const get=[];
  const app={use:fn=>middleware.push(fn),get:(routes,fn)=>get.push([routes,fn])};
  mountPortalPages(app,path.join(root,'admin'));const portal=middleware[0];
  const call=(url,method='GET')=>{
    let result;const [pathname]=url.split('?');
    portal({path:pathname,originalUrl:url,method},{redirect:(status,dest)=>{result=[status,dest];},sendFile:file=>{result=path.basename(path.dirname(file));}},()=>{result='next';});return result;
  };
  assert.equal(call('/admin/photos'),'admin');assert.equal(call('/account/orders','HEAD'),'account');
  assert.deepEqual(call('/account/orders/?section=amc'),[308,'/account/orders?section=amc']);
  for(const url of ['/admin/photos.js','/account/unknown','/admin/../src/app.js','/api/v1/admin/orders','/products/fixture'])assert.equal(call(url),'next',url);
  assert.equal(call('/admin/photos','POST'),'next');
});

test('every clean route loads its shell directly, with no catch-all for API or missing assets',async t=>{
  const {default:express}=await import('express');
  const app=express();
  // The same portal routing helper is mounted after the real app middleware.
  app.use(['/account','/admin'],(_q,res,next)=>{res.set({'Cache-Control':'no-store','X-Robots-Tag':'noindex, nofollow'});next();});
  mountPortalPages(app,path.join(root,'admin'));mountStorefront(app);
  app.get('/products',(_q,res)=>res.send('existing product index'));
  app.get('/products/fixture-sku',(_q,res)=>res.send('existing product page'));
  app.get('/api/v1/me',(_q,res)=>res.status(401).json({error:'unauthenticated'}));
  app.use((_q,res)=>res.status(404).json({error:'not_found'}));
  const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));
  t.after(()=>new Promise(r=>server.close(r)));
  const base='http://127.0.0.1:'+server.address().port;
  for(const p of STORE_PATHS){
    const res=await fetch(base+p);assert.equal(res.status,200,p);assert.match(await res.text(),/id="v-home"/);
  }
  for(const [area,paths] of Object.entries(PORTAL_PAGE_PATHS)){
    for(const p of paths){
      const res=await fetch(base+p);assert.equal(res.status,200,p);
      assert.equal(res.headers.get('cache-control'),'no-store');
      assert.match(await res.text(),new RegExp('data-portal="'+area+'"'));
      const dom=fixture(p,'');try{
        const w=dom.window,r=w.SRTSPageRoutes;assert.equal(r.portalPath(area,r.readPortal(area).tab),p);
      }finally{dom.window.close();}
    }
  }
  const legacy=await fetch(base+'/account/orders/?section=amc',{redirect:'manual'});
  assert.equal(legacy.status,308);assert.equal(legacy.headers.get('location'),'/account/orders?section=amc');
  for(const p of ['/account/no-such-page','/admin/missing.js','/assets/store/missing.js','/solutions/no-such-mode','/api/v1/unknown']){
    const res=await fetch(base+p);assert.equal(res.status,404,p);assert.match(res.headers.get('content-type'),/json/);
  }
  assert.equal(await (await fetch(base+'/products')).text(),'existing product index');
  assert.equal(await (await fetch(base+'/products/fixture-sku')).text(),'existing product page');
  assert.equal((await fetch(base+'/api/v1/me')).status,401);
  for(const p of ['/account/orders','/admin/photos','/quote']) assert.equal((await fetch(base+p,{method:'POST'})).status,404);
  const js=await fetch(base+'/assets/store/page-routes.js');assert.equal(js.status,200);assert.match(js.headers.get('content-type'),/javascript/);
});
