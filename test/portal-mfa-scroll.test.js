import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { JSDOM, VirtualConsole } from 'jsdom';
import { randomBytes } from 'node:crypto';
import { authenticatorQrImage } from '../src/mfaQr.js';
const read = p => fs.readFileSync(new URL('../' + p, import.meta.url),'utf8');
const sleep = ms => new Promise(resolve => setTimeout(resolve,ms));
async function until(fn) { for(let i=0;i<120;i++){const r=fn();if(r)return r;await sleep(15);} assert.fail('Timed out waiting for UI'); }
for (const portal of ['account','admin']) {
  test(portal + ': live refresh never redraws a scrolled or touched page, rejects stale reads and resumes', async () => {
    const dom = new JSDOM('<div class="who"></div><main id="app"><div id="view">original</div></main>', {runScripts:'dangerously',pretendToBeVisual:true});
    const w=dom.window,d=w.document;
    try {
      w.SRTS_REFRESH_MS=25;
      let calls=0, release, scroll=400;
      Object.defineProperty(w,'scrollY',{get:()=>scroll});
      w.readData=async()=>{calls++;const lease=w.SRTS_LIVE.captureRead();await new Promise(resolve=>{release=resolve;});w.SRTS_LIVE.assertRead(lease);return 'changed';};
      w.eval(`var tab='list',navSeq=0,navChain=Promise.resolve();var VIEWS={list:async()=>{const text=await readData();document.querySelector('#view').textContent=text;}};var go=()=>{};`);
      w.eval(read(portal+'/enhancements.js'));
      await sleep(160);assert.equal(calls,0,'scrolled page must stay intact');
      scroll=0;d.dispatchEvent(new w.Event('touchstart'));await sleep(140);assert.equal(calls,0,'touch remains active');
      d.dispatchEvent(new w.Event('touchend'));await until(()=>calls===1);
      scroll=250;d.dispatchEvent(new w.Event('scroll'));release();await sleep(150);
      assert.equal(d.querySelector('#view').textContent,'original','late result was abandoned');assert.equal(w.SRTS_LIVE.count,0);
      scroll=0;d.dispatchEvent(new w.Event('scroll'));await until(()=>calls===2);release();await until(()=>w.SRTS_LIVE.count===1);
      assert.equal(d.querySelector('#view').textContent,'changed');
    } finally {dom.window.close();}
  });
}
function account({signedIn=false,available=true,requested=false,enabled=false,qrMode='valid'}={}) {
  const calls=[], errors=[], vc=new VirtualConsole();vc.on('jsdomError',e=>errors.push(e.message));
  const scripts=new Set(['basket.js','account.js','enhancements.js']);
  const html=read('account/index.html').replace(/<script\b[^>]*\bsrc="([^"]+)"[^>]*><\/script>/g,(_,src)=>{
    const p=src.split('?')[0];if(p==='/assets/store/page-routes.js')return '<script>'+read('assets/store/page-routes.js')+'</script>';return scripts.has(p)?'<script>'+read('account/'+p).replace(/<\/script/gi,'<\\/script')+'</script>':'';
  });
  const user={id:'00000000-0000-4000-8000-000000000001',role:'customer',email:'fixture@example.invalid',organisation:'Fixture',csrfToken:'fixture-only',mfa_enabled:enabled,mfa_setup_requested:requested};
  const setup = { issuer:'Fixture issuer', account:user.email, setup_key:Array.from(randomBytes(32),b=>'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'[b%32]).join('') };
  if(qrMode==='valid')setup.qr_image=authenticatorQrImage(setup);
  else if(qrMode==='external')setup.qr_image='https://example.invalid/qr';
  const dom=new JSDOM(html,{url:'https://fixture.invalid/account/#profile',runScripts:'dangerously',pretendToBeVisual:true,virtualConsole:vc,beforeParse(w){
    w.SRTS_REFRESH_MS=60000;
    w.HTMLDialogElement.prototype.showModal=function(){this.setAttribute('open','');};
    w.HTMLDialogElement.prototype.close=function(){this.removeAttribute('open');this.dispatchEvent(new w.Event('close'));};
    w.fetch=async(input,init)=>{
      const route=new URL(input,w.location.origin).pathname.replace('/api/v1','');const body=init.body?JSON.parse(init.body):null;calls.push({route,body,method:init.method});
      const res=(status,j)=>({status,ok:status<400,json:async()=>structuredClone(j)});
      if(route==='/me')return signedIn?res(200,user):res(401,{error:'unauthenticated'});
      if(route==='/auth/register')return res(202,{});
      if(route==='/auth/login'){if(enabled&&!body.totp&&!body.backup_code)return res(401,{error:'customer_mfa_required'});if(enabled&&body.totp!=='123456'&&body.backup_code!=='ABCD-EFGH-IJKL-MNOP')return res(401,{error:'invalid_credentials'});signedIn=true;return res(200,{});}
      if(route==='/me/workspace')return res(200,{});
      if(route==='/me/mfa')return res(200,{enabled:user.mfa_enabled,enrollment_available:available});
      if(route==='/me/mfa/start')return res(200,setup);
      if(route==='/me/mfa/confirm'){user.mfa_enabled=true;return res(200,{backup_codes:['TEST-ONLY-CODE']});}
      if(route==='/me/mfa/defer'){user.mfa_setup_requested=false;return res(200,{setup_requested:false});}
      return res(404,{error:'not_found'});
    };
  }});
  const w=dom.window,d=w.document;
  const submit=f=>f.dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));
  return {w,d,calls,errors,submit,setup,close:()=>w.close()};
}
test('customer MFA lives inside Security & privacy; unavailable setup explains configuration without changing sign-in',async()=>{
  const a=account({signedIn:true,available:false});
  try {
    const b=await until(()=>a.d.querySelector('#secpanel #customer-mfa-manage'));assert.equal(a.d.querySelectorAll('#customer-mfa-manage').length,1);
    b.click();await until(()=>a.d.querySelector('#dlg[open]'));assert.match(a.d.querySelector('#dlg').textContent,/not been configured on the server/i);
    assert.equal(a.calls.filter(c=>c.route==='/me/mfa/start').length,0);assert.equal(a.d.querySelector('#app').hidden,false);
  }finally{a.close();}
});
test('login and registration expose optional enrollment without sending UI controls as passwords or factors',async()=>{
  const a=account({requested:true});
  try {
    await until(()=>!a.d.querySelector('#auth').hidden);
    const login=a.d.querySelector('#f-login');
    assert.equal(login.elements.totp.disabled,true);assert.equal(login.elements.backup_code.disabled,true);
    assert.equal(a.d.querySelector('#customer-mfa-login').hidden,true);
    a.d.querySelector('[data-a=register]').click();const reg=a.d.querySelector('#f-register');reg.elements.organisation.value='Fixture';reg.elements.email.value='fixture@example.invalid';reg.elements.password.value='test-only-password';a.d.querySelector('#customer-mfa-register').checked=true;a.submit(reg);
    await until(()=>a.calls.find(c=>c.route==='/auth/register')&&!a.d.querySelector('[data-a=login]').disabled);assert.equal(a.calls.find(c=>c.route==='/auth/register').body.mfa_setup_requested,true);
    a.d.querySelector('[data-a=login]').click();login.elements.email.value='fixture@example.invalid';login.elements.password.value='test-only-password';a.d.querySelector('#customer-mfa-after-login').checked=true;a.submit(login);
    await until(()=>a.d.querySelector('#dlg[open] form'));assert.deepEqual(a.calls.find(c=>c.route==='/auth/login').body,{email:'fixture@example.invalid',password:'test-only-password'});
    const f=a.d.querySelector('#dlg form');f.elements.password.value='test-only-password';a.submit(f);await until(()=>a.d.querySelector('#mfa-setup-key'));assert.match(a.d.querySelector('#dlg').textContent,/time-based/i);
    assert.equal(a.d.querySelector('#mfa-setup-key').value,a.setup.setup_key);assert.equal(a.d.querySelector('#mfa-qr-image').getAttribute('src'),a.setup.qr_image);
    const confirm=a.d.querySelector('#dlg form');confirm.elements.totp.value='123456';a.submit(confirm);await until(()=>a.d.querySelector('#dlg textarea:not(#mfa-setup-key)'));assert.match(a.d.querySelector('#customer-mfa-status').textContent,/^Enabled/);
    assert.equal(a.d.querySelector('#mfa-setup-key'),null);assert.equal(a.d.querySelector('#mfa-qr-image'),null);
  }finally{a.close();}
});
test('existing MFA login still prompts for a factor and does not create a password-only session',async()=>{
  const a=account({enabled:true});
  try {
    await until(()=>!a.d.querySelector('#auth').hidden);const f=a.d.querySelector('#f-login');f.elements.email.value='fixture@example.invalid';f.elements.password.value='test-only-password';a.submit(f);
    await until(()=>!a.d.querySelector('#customer-mfa-login').hidden);assert.equal(a.d.querySelector('#app').hidden,true);
    assert.equal(a.d.querySelector('#customer-credentials').hidden,true);assert.equal(a.d.querySelector('#auth .tabs').hidden,true);
    assert.equal(a.d.querySelector('#customer-mfa-email').textContent,'fixture@example.invalid');
    assert.deepEqual(a.calls.find(c=>c.route==='/auth/login').body,{email:'fixture@example.invalid',password:'test-only-password'});
    f.elements.totp.value='000000';a.submit(f);await until(()=>a.d.querySelector('#amsg').textContent.includes('verification failed'));
    assert.equal(f.elements.totp.value,'');assert.equal(a.d.querySelector('#app').hidden,true);
    a.d.querySelector('#customer-mfa-switch').click();assert.equal(f.elements.totp.disabled,true);assert.equal(f.elements.backup_code.disabled,false);
    f.elements.backup_code.value='ABCD-EFGH-IJKL-MNOP';a.d.querySelector('#customer-mfa-switch').click();assert.equal(f.elements.backup_code.value,'');
    a.d.querySelector('#customer-mfa-back').click();assert.equal(f.elements.password.value,'');assert.equal(f.elements.totp.disabled,true);assert.equal(a.d.querySelector('#auth .tabs').hidden,false);
    f.elements.password.value='test-only-password';a.submit(f);await until(()=>!a.d.querySelector('#customer-mfa-login').hidden);
    f.elements.totp.value='123456';a.submit(f);await until(()=>!a.d.querySelector('#app').hidden);assert.equal(a.calls.filter(c=>c.route==='/auth/login').at(-1).body.totp,'123456');
  }finally{a.close();}
});

test('customer recovery code uses the same verification step and never includes the unused factor',async()=>{
  const a=account({enabled:true});
  try {
    await until(()=>!a.d.querySelector('#auth').hidden);
    const f=a.d.querySelector('#f-login');f.elements.email.value='fixture@example.invalid';f.elements.password.value='test-only-password';a.submit(f);
    await until(()=>!a.d.querySelector('#customer-mfa-login').hidden);
    a.d.querySelector('#customer-mfa-switch').click();f.elements.backup_code.value='ABCD-EFGH-IJKL-MNOP';a.submit(f);
    await until(()=>!a.d.querySelector('#app').hidden);
    assert.deepEqual(a.calls.filter(c=>c.route==='/auth/login').at(-1).body,{email:'fixture@example.invalid',password:'test-only-password',backup_code:'ABCD-EFGH-IJKL-MNOP'});
    assert.equal(f.elements.password.value,'');assert.equal(f.elements.backup_code.value,'');
  }finally{a.close();}
});
test('staff verification is a separate step, with retry, back and recovery support',async()=>{
  const calls=[];let signedIn=false;
  const html=read('admin/index.html').replace(/<script\b[^>]*\bsrc="([^"]+)"[^>]*><\/script>/g,(_,src)=>{
    const p=src.split('?')[0];if(p==='/assets/store/page-routes.js')return '<script>'+read('assets/store/page-routes.js')+'</script>';return p==='admin.js'||p==='enhancements.js'?'<script>'+read('admin/'+p).replace(/<\/script/gi,'<\\/script')+'</script>':'';
  });
  const dom=new JSDOM(html,{url:'https://fixture.invalid/admin/',runScripts:'dangerously',pretendToBeVisual:true,virtualConsole:new VirtualConsole(),beforeParse(w){
    w.SRTS_REFRESH_MS=60000;
    w.fetch=async(input,init)=>{
      const route=new URL(input,w.location.origin).pathname.replace('/api/v1','');const body=init.body?JSON.parse(init.body):null;calls.push({route,body});
      const res=(status,j)=>({status,ok:status<400,json:async()=>structuredClone(j)});
      if(route==='/me')return signedIn?res(200,{email:'staff@example.invalid',role:'super_admin',csrfToken:'fixture-only'}):res(401,{error:'unauthenticated'});
      if(route==='/auth/login'){if(!body.totp&&!body.backup_code)return res(401,{error:'mfa_required'});if(body.backup_code!=='ABCDE-FGHIJ')return res(401,{error:'invalid_credentials'});signedIn=true;return res(200,{});}
      return res(200,{});
    };
  }});
  const w=dom.window,d=w.document,q=s=>d.querySelector(s);
  try {
    await until(()=>!q('#login').hidden);
    const f=q('#lf'),submit=()=>f.dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));
    f.elements.email.value='staff@example.invalid';f.elements.password.value='test-only-password';submit();
    await until(()=>!q('#staff-mfa-login').hidden);
    assert.equal(q('#staff-credentials').hidden,true);assert.equal(q('#app').hidden,true);assert.equal(q('#staff-mfa-email').textContent,'staff@example.invalid');
    assert.deepEqual(calls.find(c=>c.route==='/auth/login').body,{email:'staff@example.invalid',password:'test-only-password'});
    f.elements.totp.value='000000';submit();await until(()=>q('#lmsg').textContent.includes('verification failed'));
    assert.equal(f.elements.totp.value,'');assert.equal(q('#app').hidden,true);
    q('#staff-mfa-back').click();assert.equal(f.elements.password.value,'');assert.equal(q('#staff-credentials').hidden,false);assert.equal(f.elements.totp.disabled,true);
    f.elements.password.value='test-only-password';submit();await until(()=>!q('#staff-mfa-login').hidden);
    q('#staff-mfa-switch').click();assert.equal(f.elements.totp.disabled,true);assert.equal(f.elements.backup_code.disabled,false);
    f.elements.backup_code.value='ABCDE-FGHIJ';submit();await until(()=>!q('#app').hidden);
    assert.deepEqual(calls.filter(c=>c.route==='/auth/login').at(-1).body,{email:'staff@example.invalid',password:'test-only-password',backup_code:'ABCDE-FGHIJ'});
    assert.equal(f.elements.password.value,'');assert.equal(f.elements.backup_code.value,'');
  }finally{w.close();}
});

test('setup QR is private to enrollment, copy requires a click, and verification remains unchanged',async()=>{
  const a=account({signedIn:true});
  try {
    const b=await until(()=>a.d.querySelector('#customer-mfa-manage'));b.click();
    const f=await until(()=>a.d.querySelector('#dlg form'));f.elements.password.value='test-only-password';a.submit(f);
    const key=await until(()=>a.d.querySelector('#mfa-setup-key'));
    const img=a.d.querySelector('#mfa-qr-image');assert.ok(img);assert.equal(key.readOnly,true);
    let copied;Object.defineProperty(a.w.navigator,'clipboard',{value:{writeText:async text=>{copied=text;}},configurable:true});
    assert.equal(copied,undefined);a.d.querySelector('#mfa-copy-key').click();await until(()=>copied);assert.equal(copied,a.setup.setup_key);
    img.dispatchEvent(new a.w.Event('error'));assert.equal(a.d.querySelector('#mfa-qr-image'),null);assert.equal(key.isConnected,true);
    const confirm=a.d.querySelector('#dlg form');confirm.elements.totp.value='123456';a.submit(confirm);
    await until(()=>a.d.querySelector('#dlg textarea:not(#mfa-setup-key)'));
    assert.deepEqual(a.calls.find(x=>x.route==='/me/mfa/confirm').body,{totp:'123456'});
    assert.equal(a.d.querySelector('#mfa-setup-key'),null);assert.equal(a.d.querySelector('#mfa-qr-image'),null);
  }finally{a.close();}
});
for(const mode of ['missing','external'])test('manual enrollment remains available when QR is '+mode,async()=>{
  const a=account({signedIn:true,qrMode:mode});
  try {
    const b=await until(()=>a.d.querySelector('#customer-mfa-manage'));b.click();
    const f=await until(()=>a.d.querySelector('#dlg form'));f.elements.password.value='test-only-password';a.submit(f);
    const key=await until(()=>a.d.querySelector('#mfa-setup-key'));assert.equal(key.value,a.setup.setup_key);
    assert.equal(a.d.querySelector('#mfa-qr-image'),null);
    a.d.querySelector('#dlg').close();assert.equal(a.d.querySelector('#mfa-setup-key'),null);
  }finally{a.close();}
});
