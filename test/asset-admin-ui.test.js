// Render the real Photos script with a small DOM stub: no DB, login, browser or published changes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const code = fs.readFileSync(new URL('../admin/assets.js', import.meta.url), 'utf8');
const row = (sku, props) => ({ sku, name: sku, state: 'live', flags: [], ...props });
function screen(can_write = true, adapt = r => r, interactions = null) {
  const r = { kind: 'product', can_write, queue: { enabled: true, pending: [], recent: [], worker_at: null }, counts: { catalogue: 2, live: 2, pending: 0, approved_not_live: 0, problem: 0, rejected: 0, flagged: 0, held: 0, no_photo: 0 }, review_counts: { accept: 1, approve: 1, processing: 0, approved_not_live: 0 }, jobs: [], extra_photos_live: 0,
    items: [row('SKU-A', { review_state: 'accept', accept_fp: 'a'.repeat(16), replacement_id: 'drive-id' }), row('SKU-B', {})],
    gallery_items: [row('SKU-A.g2', { state: 'pending', review_state: 'approve', approve_fp: 'b'.repeat(16), flags: ['drive_upload_confirm_source_rights'], parent_sku: 'SKU-A', gallery_slot: 2 })],
    uploads: [{ name: 'SKU-A.jpg', status: 'CHECKSUM_MISMATCH', item: 'SKU-A', reason: 'replacement_waiting_for_accept' }] };
  const views = {}, elements = new Map(), elem = id => { if (!elements.has(id)) elements.set(id,{ innerHTML: '', querySelectorAll: () => [], addEventListener(type, cb) { this[type] = cb; } }); return elements.get(id); };
  if (interactions) elem('#view').querySelectorAll = selector => {
    if (selector !== 'button[data-as]') return [];
    return [...elem('#view').innerHTML.matchAll(/<button[^>]*data-as="([^"]+)" data-sku="([^"]+)"(?: data-fp="([^"]+)")?/g)].map(match => {
      const b = { dataset: { as: match[1], sku: match[2], fp: match[3] }, addEventListener(type, cb) { this[type] = cb; } };
      interactions.buttons[b.dataset.as + ':' + b.dataset.sku] = b;
      return b;
    });
  };
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  vm.runInNewContext(code, { VIEWS: views, go() {}, TABS: {}, ROLE_TABS: {}, $: elem, api: async (method, path, body) => { if (method === 'POST' && interactions) { interactions.posts.push(JSON.parse(JSON.stringify(body))); return {}; } return adapt(r, path); }, esc, when: String, toast() {}, clearTimeout, setTimeout, confirm: msg => interactions ? interactions.confirm(msg) : false });
  return { views, elem };
}
test('default Needs attention view shows live replacement and gallery approval, before the diagnostics', async () => {
  const { views, elem } = screen(); await views.assets(); const html = elem('#view').innerHTML;
  assert.match(html, /data-as="accept" data-sku="SKU-A"/);
  assert.match(html, /data-as="reject_replacement" data-sku="SKU-A" data-fp="a{16}"/);
  assert.doesNotMatch(html, /data-as="reject" data-sku="SKU-A"/);
  assert.match(html, /data-as="reject" data-sku="SKU-A.g2"/);
  assert.match(html, /<div class="as-review-actions" role="group"/);
  assert.doesNotMatch(html, /<footer class="as-review-actions"/); assert.match(html, /data-as="approve" data-sku="SKU-A.g2"/);
  assert.match(html, /class="glass as-review-card"/); assert.match(html, /data-as-photo=/); assert.match(html, /data-as-review="SKU-A"/);
  assert.match(html, /SKU-A__2/); assert.match(html, /preview\/SKU-A.g2\/after/);
  assert.match(html, /drive.google.com\/file\/d\/drive-id\/view/);
  assert.ok(html.indexOf('data-as="accept"') < html.indexOf('Drive uploads that need attention'));
  assert.doesNotMatch(html, /data-sku="SKU-B"/);
  elem('#as-f').change({ target: { value: 'gallery' } }); await views.assets();
  assert.match(elem('#view').innerHTML, /data-as="approve" data-sku="SKU-A.g2"/); assert.doesNotMatch(elem('#view').innerHTML, /data-as="accept" data-sku="SKU-A"/);
});
test('read-only users see gallery review status but never receive accept or approve buttons', async () => {
  const { views, elem } = screen(false); await views.assets(); const html = elem('#view').innerHTML;
  assert.match(html, /SKU-A__2/); assert.match(html, /Accept replacement first/); assert.doesNotMatch(html, /data-as="(?:accept|approve|reject_replacement|reject)"/);
});

test('product tab hides service diagnostic and approval rows even if the response is mixed; service tab explains legacy rejects', async () => {
  const sv = row('SV-SOP-FW-SETUP', { state:'pending', review_state:'approve', approve_fp:'a'.repeat(16) });
  const upload = { id:'service-drive-file', name:'sv-sop-fw-setup__2.png', status:'UNMAPPED', reason:'name_is_not_a_product_id', needs_resync:true };
  const { views, elem } = screen(true, (r, path) => ({ ...r, kind: path.includes('kind=service') ? 'service' : 'product', items:[...r.items,sv], uploads:[...r.uploads,upload], queue:{...r.queue,recent:[{type:'approve',sku:'SV-SOP-FW-SETUP',ok:true,message:'service approved'}, {type:'approve',sku:'SKU-A',ok:true,message:'product approved'}]}, service_sync_current:false }));
  await views.assets(); assert.doesNotMatch(elem('#view').innerHTML, /SV-SOP-FW-SETUP|sv-sop-fw-setup/);
  elem('#as-services').click(); await views.assets();
  const html = elem('#view').innerHTML;
  assert.match(html,/Service image approvals/); assert.match(html,/Valid service ID — waiting for full worker resync/);
  assert.match(html,/Service sync is awaiting reconciliation/); assert.match(html,/Waiting for resync/); assert.match(html,/file\/d\/service-drive-file\/view/); assert.match(html,/class="glass as-review-card"/); assert.match(html,/service approved/); assert.doesNotMatch(html,/data-sku="SKU-A"|SKU-A.jpg|product approved/);
});
test('mismatched old API response cannot expose approval actions in the service tab', async () => {
  const { views, elem } = screen();
  await views.assets(); elem('#as-services').click(); await views.assets();
  assert.match(elem('#view').innerHTML,/older or mismatched image approval version/);
  assert.doesNotMatch(elem('#view').innerHTML,/data-as="approve"|data-as="accept"/);
});

test('replacement review cards use a transparent action group and show both scoped replacement choices, including services', async () => {
  const css = fs.readFileSync(new URL('../admin/admin.css', import.meta.url), 'utf8');
  assert.match(css, /\.as-review-card>\.as-review-actions\{[^}]*margin:0;padding:0;border:0;background:transparent/);
  assert.match(css, /\.as-review-card>\.as-review-actions\{grid-template-columns:minmax\(0,1fr\)\}/);
  const service = row('SV-NET-001', { state:'approved_not_live', review_state:'accept', accept_fp:'c'.repeat(16) });
  const { views, elem } = screen(true, (r, path) => ({ ...r, kind:path.includes('kind=service')?'service':'product',items:[...r.items,service] }));
  await views.assets(); assert.doesNotMatch(elem('#view').innerHTML,/data-sku="SV-NET-001"/);
  elem('#as-services').click(); await views.assets();
  const html = elem('#view').innerHTML;
  assert.match(html,/data-as="accept" data-sku="SV-NET-001" data-fp="c{16}"/);
  assert.match(html,/data-as="reject_replacement" data-sku="SV-NET-001" data-fp="c{16}"/);
  assert.doesNotMatch(html,/data-as="reject" data-sku="SV-NET-001"/);
});

test('Reject replacement confirmation sends the fingerprint-bound replacement request, not ordinary rejection', async () => {
  const calls = {buttons:{},posts:[],prompts:[],allow:false,confirm(msg){this.prompts.push(msg);return this.allow;}};
  const {views} = screen(true,r=>r,calls); await views.assets();
  const button=calls.buttons['reject_replacement:SKU-A']; assert.ok(button);
  button.click(); assert.equal(calls.posts.length,0); assert.match(calls.prompts[0],/current photo and its approval stay unchanged/i);
  calls.allow=true; button.click();
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(calls.posts,[{type:'reject_replacement',sku:'SKU-A',fp:'a'.repeat(16)}]);
});
