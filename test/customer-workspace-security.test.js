import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';

Object.assign(process.env, {
  PAYMENT_WEBHOOK_SECRET: randomBytes(32).toString('hex'),
  MFA_ENCRYPTION_KEYS: '1:'+randomBytes(32).toString('base64'),
  AUTH_RATE_MAX: '100000', API_RATE_MAX: '100000'
});
const { boot, Client, PW } = await import('./helpers.js');
const { pool } = await import('../src/db.js');
const { totp } = await import('../src/security.js');
let app;
before(async()=>{app=await boot();});
after(async()=>{if(app)await app.close();});
const V='/api/v1', W=V+'/me/workspace', P=V+'/me/planner-projects', M=V+'/me/mfa';
async function signIn(client,email,factor={}){
  const r=await client.req('POST',V+'/auth/login',{email,password:PW,...factor});
  if(r.status===200)client.csrf=r.body.csrfToken;
  return r;
}
test('customer workspace and basket: personal access, cross-device state, CAS, CSRF',async()=>{
  const a=new Client(app.base),b=new Client(app.base),second=new Client(app.base);
  const email='sync-owner@example.invalid';
  assert.equal((await a.loginCustomer(email)).status,200);
  await b.loginCustomer('sync-other@example.invalid');
  assert.equal((await signIn(second,email)).status,200);
  const sku=(await pool.query('SELECT sku FROM products WHERE active ORDER BY sku LIMIT 1')).rows[0].sku;
  assert.equal((await a.req('PUT',W+'/saved',{value:[sku],revision:0})).status,200);
  assert.deepEqual((await second.req('GET',W)).body.saved.value,[sku]);
  assert.deepEqual((await b.req('GET',W)).body.saved.value,[]);
  assert.equal((await second.req('PUT',W+'/saved',{value:[],revision:0})).status,409);
  assert.equal((await a.req('PUT',W+'/saved',{value:[],revision:1},{'x-csrf-token':''})).status,403);
  const id=(await a.req('GET',V+'/me')).body.id;
  assert.equal((await b.req('GET',W,undefined,{'x-workspace-account':id})).status,409);
  assert.equal((await a.req('PUT',W+'/logo',{value:'data:image/svg+xml;base64,AAAA',revision:0})).status,400);
  let basket=await a.req('GET',V+'/basket');
  assert.equal(basket.status,200);
  const rev=basket.body.revision, qty=(await pool.query('SELECT min_order_qty FROM products WHERE sku=$1',[sku])).rows[0].min_order_qty||1;
  assert.equal((await a.req('PUT',V+'/basket',{items:[{sku,qty}],revision:rev})).status,200);
  assert.equal((await second.req('GET',V+'/basket')).body.items[0].sku,sku);
  assert.equal((await second.req('PUT',V+'/basket',{items:[],revision:rev})).status,409);
  assert.equal((await b.req('GET',V+'/basket')).body.items.length,0);
});
test('project versions are immutable, portable and inaccessible by another customer',async()=>{
  const a=new Client(app.base),b=new Client(app.base),second=new Client(app.base),email='planner-owner@example.invalid';
  await a.loginCustomer(email);await b.loginCustomer('planner-other@example.invalid');await signIn(second,email);
  const planner=globalThis.SriRangaPlanner,requirements={...planner.defaults('network'),project:'Fixture project'},plan=planner.calculate('network',requirements);
  const payload=JSON.stringify({version:1,mode:'network',requirements,diagrams:planner.diagrams(plan),notes:'Test plan'});
  const body={name:requirements.project,note:'Initial',mode:'network',payload};
  const first=await a.req('POST',P,body);assert.equal(first.status,201);
  const ref=first.body,url=P+'/'+ref.projectId+'/'+ref.revisionId;
  assert.equal((await second.req('GET',P)).body.projects[0].id,ref.projectId);
  assert.equal(JSON.parse((await second.req('GET',url)).body.payload).notes,'Test plan');
  assert.equal((await b.req('GET',url)).status,404);
  assert.equal((await b.req('DELETE',P+'/'+ref.projectId)).status,404);
  assert.equal((await b.req('POST',P,{...body,project_id:ref.projectId,parent_id:ref.revisionId})).status,404);
  const next=await second.req('POST',P,{...body,note:'Second',payload:JSON.stringify({...JSON.parse(payload),notes:'Updated'}),project_id:ref.projectId,parent_id:ref.revisionId});
  assert.equal(next.status,201);assert.equal(next.body.number,2);
  assert.equal(JSON.parse((await a.req('GET',url)).body.payload).notes,'Test plan');
  assert.equal((await a.req('DELETE',P+'/'+ref.projectId)).status,200);
  assert.equal((await second.req('GET',url)).status,404);
});
test('customer TOTP enrollment binds the session, encrypts secrets, blocks password-only login, rejects reuse, and supports secure disable',async()=>{
  const a=new Client(app.base),second=new Client(app.base),fresh=new Client(app.base),email='mfa-owner@example.invalid';
  await a.loginCustomer(email);await signIn(second,email);
  assert.equal((await a.req('GET',M)).body.enabled,false);
  assert.equal((await a.req('POST',M+'/start',{password:'Aa1!'+randomBytes(24).toString('hex')})).status,401);
  const started=await a.req('POST',M+'/start',{password:PW});assert.equal(started.status,200);
  const key=started.body.setup_key;
  assert.match(key,/^[A-Z2-7]{32}$/);
  assert.match(started.body.qr_image,/^data:image\/svg\+xml;base64,/);
  assert.match(started.headers.get('cache-control'),/no-store/);
  const pending=(await pool.query('SELECT secret FROM customer_mfa_pending p JOIN users u ON p.user_id=u.id WHERE u.email=$1',[email])).rows[0];
  assert.match(pending.secret,/^enc1:/);assert.notEqual(pending.secret,key);
  const code=totp(key);
  assert.equal((await second.req('POST',M+'/confirm',{totp:code})).status,409);
  const confirmed=await a.req('POST',M+'/confirm',{totp:code});assert.equal(confirmed.status,200);
  assert.equal(confirmed.body.backup_codes.length,8);
  assert.ok(!('qr_image' in confirmed.body));
  assert.match(confirmed.body.backup_codes[0],/^(?:[A-Z2-7]{4}-){3}[A-Z2-7]{4}$/);
  assert.equal((await second.req('GET',V+'/me')).status,401);
  const status=(await a.req('GET',M)).body;assert.equal(status.enabled,true);assert.ok(!('setup_key' in status));assert.ok(!('qr_image' in status));
  const challenge=await signIn(fresh,email);assert.equal(challenge.body.error,'customer_mfa_required');assert.equal(challenge.headers.get('set-cookie'),null);assert.ok(!('qr_image' in challenge.body));
  assert.equal((await signIn(fresh,email,{totp:code})).status,401);
  const backup=confirmed.body.backup_codes[0];assert.equal((await signIn(fresh,email,{backup_code:backup})).status,200);
  assert.equal((await signIn(new Client(app.base),email,{backup_code:backup})).status,401);
  const hashes=(await pool.query('SELECT code_hash FROM mfa_backup_codes b JOIN users u ON b.user_id=u.id WHERE u.email=$1',[email])).rows;
  assert.ok(hashes.every(r=>r.code_hash.startsWith('$argon2id$')));
  assert.equal((await fresh.req('POST',M+'/disable',{password:PW,backup_code:confirmed.body.backup_codes[1]})).status,200);
  assert.equal((await a.req('GET',V+'/me')).status,401);
  assert.equal((await signIn(new Client(app.base),email)).status,200);
  assert.equal((await fresh.req('POST',V+'/auth/register',{email:'staff-attempt@example.invalid',password:PW,organisation:'Fixture',role:'super_admin'})).status,400);
});

test('registration authenticator preference survives verification and cannot bypass authentication', async()=>{
  const browser=new Client(app.base),other=new Client(app.base),email='mfa-intent@example.invalid';
  const reg=await browser.req('POST',V+'/auth/register',{email,password:PW,organisation:'Fixture',mfa_setup_requested:true});
  assert.equal(reg.status,202);
  assert.equal((await signIn(browser,email)).status,401,'email still needs verification');
  assert.equal((await browser.req('GET',M)).status,401);
  const token=(await pool.query('SELECT body FROM outbox WHERE to_email=$1 ORDER BY id DESC LIMIT 1',[email])).rows[0].body.split(': ')[1];
  assert.equal((await browser.req('POST',V+'/auth/verify-email',{token})).status,200);
  assert.equal((await signIn(other,email)).status,200);
  let me=(await other.req('GET',V+'/me')).body;
  assert.equal(me.mfa_setup_requested,true);assert.equal(me.mfa_enabled,false);
  assert.equal((await other.req('POST',M+'/defer',{}, {'x-csrf-token':''})).status,403);
  assert.equal((await other.req('POST',M+'/defer',{})).status,200);
  me=(await other.req('GET',V+'/me')).body;assert.equal(me.mfa_setup_requested,false);assert.equal(me.mfa_enabled,false);
});
