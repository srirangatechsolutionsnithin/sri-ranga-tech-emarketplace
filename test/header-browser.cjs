// Review-only browser checks using the actual public routes and no live database or external requests.
const assert=require('node:assert/strict');
const express=require('express');
const {chromium}=require('playwright');
(async()=>{
  const {mountStorefront}=await import('../src/storefront.js');
  const {mountProductPages}=await import('../src/productPages.js');
  const app=express();
  mountStorefront(app);
  mountProductPages(app,{pool:{query:async()=>({rows:[]})}});
  app.use((_req,res)=>res.status(404).json({error:'not_found'}));
  const server=app.listen(0,'127.0.0.1');
  await new Promise(r=>server.once('listening',r));
  const origin='http://127.0.0.1:'+server.address().port;
  let browser;
  try{
    browser=await chromium.launch({headless:true});
    for(const [width,height,hasTouch] of [[320,720,true],[390,844,true],[768,1024,true],[980,1200,true],[1366,900,false],[1920,1080,false]]){
      const context=await browser.newContext({viewport:{width,height},hasTouch,reducedMotion:'reduce',colorScheme:'light'});
      try{
        await context.route('**/*',r=>r.request().url().startsWith(origin+'/')?r.continue():r.abort());
        const page=await context.newPage();
        await page.goto(origin+'/',{waitUntil:'domcontentloaded'});
        await page.locator('#preloader').waitFor({state:'hidden',timeout:15000});
        async function checkPadding(selector,factor){
          const dims=await page.locator(selector).evaluate(el=>{const s=getComputedStyle(el);return [parseFloat(s.paddingTop),parseFloat(s.paddingBottom),parseFloat(getComputedStyle(document.documentElement).fontSize)];});
          assert.ok(dims.slice(0,2).every(n=>Math.abs(n-dims[2]*factor)<0.1),selector+' padding: '+dims);
        }
        async function checkIcon(){
          const href=await page.locator('link[rel="icon"]').getAttribute('href');
          assert.ok(href.startsWith('/assets/store/sri-ranga-favicon-48-v1.png'));
          const resp=await context.request.get(origin+href);
          assert.equal(resp.status(),200);
          assert.match(resp.headers()['content-type'],/^image\/png/);
          const b=await resp.body();assert.equal(b.readUInt32BE(16),48);assert.equal(b.readUInt32BE(20),48);
        }
        await checkPadding('.bar-in',.4);
        await checkPadding('#mainnav',.2);
        await checkIcon();
        for(const selector of ['.brand','#q','#nav-login','#nav-quote'])assert.ok(await page.locator(selector).isVisible(),selector+' is visible');
        const btn=page.locator('#menu-btn');
        const mobile=await btn.isVisible();
        if(mobile){await btn.click();assert.equal(await btn.getAttribute('aria-expanded'),'true');}
        const products=page.locator('#mainnav .mt[data-v="products"]');
        await products.press('Enter');assert.equal(await products.getAttribute('aria-expanded'),'true');
        await products.press('Escape');assert.equal(await products.getAttribute('aria-expanded'),'false');
        if(mobile){if(await btn.getAttribute('aria-expanded')==='true')await btn.click();assert.equal(await btn.getAttribute('aria-expanded'),'false');}
        const fits=await page.locator('.bar-in').evaluate(el=>el.scrollWidth<=el.clientWidth+2);
        assert.ok(fits,'header fits at '+width);
        await page.goto(origin+'/products',{waitUntil:'domcontentloaded'});
        await checkPadding('.pp-nav',.2);await checkIcon();
        console.log('PASS '+width+' × '+height+(hasTouch?' touch':' desktop')+' header, menu, product nav and favicon');
      }finally{await context.close();}
    }
  }finally{if(browser)await browser.close();await new Promise(r=>server.close(r));}
})().catch(err=>{console.error(err);process.exitCode=1;});
