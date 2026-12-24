'use strict';
// Staff "Photos" tab: read-only status of product photos (live, waiting for approval, flagged, problems). It changes nothing: photos are approved and
// published with the assets worker on the server (see docs/assets/DEPLOYMENT.md), so this page can never put an unreviewed photo on the website.
// Loaded after admin.js; reuses api, esc, when, TABS, ROLE_TABS, VIEWS. The server enforces product:read.
(() => {
  if (typeof VIEWS === 'undefined' || typeof go !== 'function' || typeof TABS === 'undefined') return;
  Object.assign(TABS, { assets: 'Photos' });
  for (const r of ['super_admin', 'product_manager', 'sales_manager', 'auditor']) ROLE_TABS[r] = [...new Set([...(ROLE_TABS[r] || ['overview']), 'assets'])];
  if (typeof me !== 'undefined' && me) { const nv = $('#nav'); if (nv && (ROLE_TABS[me.role] || []).includes('assets') && !nv.querySelector('[data-tab="assets"]')) nv.insertAdjacentHTML('beforeend', '<button data-tab="assets">Photos</button>'); }
  const LABEL = { live: ['On the website', 'paid'], pending: ['Waiting for approval', 'pending'], approved_not_live: ['Approved, not published yet', 'pending'], problem: ['Problem', 'overdue'], rejected: ['Rejected', 'overdue'], no_photo: ['No photo', ''], held: ['Held back', ''] };
  let filter = 'attention', find = '';
  const show = it => filter === 'all' || (filter === 'attention' ? ['problem', 'pending', 'approved_not_live', 'rejected'].includes(it.state) : it.state === filter);
  VIEWS.assets = async () => {
    const r = await api('GET', '/admin/assets'), c = r.counts, q = find.toLowerCase();
    const rows = r.items.filter(i => show(i) && (!q || i.sku.toLowerCase().includes(q) || String(i.name).toLowerCase().includes(q))).slice(0, 400);
    const opt = (v, t) => `<option value="${v}"${filter === v ? ' selected' : ''}>${t}</option>`;
    $('#view').innerHTML = `<h2>Product photos</h2>
      <p class="muted">A photo appears on the website only after a named person approves that exact file. This page shows the status; approving and publishing are done with the assets worker on the server (docs/assets/DEPLOYMENT.md). Products without an approved photo show the category illustration.</p>
      ${r.hint ? `<p class="muted"><strong>Note:</strong> ${esc(r.hint)}</p>` : ''}
      <dl class="stat-strip"><div><dt>On the website</dt><dd>${c.live}<small>of ${c.catalogue} products</small></dd></div><div><dt>Waiting for approval</dt><dd>${c.pending + c.approved_not_live}</dd></div><div><dt>Problems</dt><dd>${c.problem + c.rejected}</dd></div><div><dt>Flagged for review</dt><dd>${c.flagged}</dd></div><div><dt>Held back</dt><dd>${c.held}</dd></div><div><dt>No photo</dt><dd>${c.no_photo}</dd></div><div><dt>Extra photos live</dt><dd>${r.extra_photos_live}</dd></div></dl>
      <p class="muted">${r.release ? 'Current release ' + esc(r.release) + '. ' : ''}${r.jobs.length ? 'Last worker job: ' + esc(r.jobs[0].type) + (r.jobs[0].mode ? ' (' + esc(String(r.jobs[0].mode).replace(/_/g, ' ')) + ')' : '') + ', ' + esc(when(r.jobs[0].finished)) + '.' : ''}</p>
      <div class="glass panel"><div class="form"><label>Show<select id="as-f">${opt('attention', 'Needs attention')}${opt('live', 'On the website')}${opt('no_photo', 'No photo')}${opt('held', 'Held back')}${opt('all', 'Everything')}</select></label>
        <label>SKU or name contains<input id="as-q" maxlength="80" value="${esc(find)}"></label></div></div>
      ${r.uploads && r.uploads.length ? `<h3 class="mt-16">Drive uploads that need attention</h3><p class="muted">These files were found in the Drive folder but are not on their way to the website. Fix the file name, or accept the replacement with the assets worker (docs/assets/DRIVE_WORKFLOW.md).</p><div class="glass panel tw"><table><thead><tr><th scope="col">File</th><th scope="col">What happened</th><th scope="col">Uploaded by</th><th scope="col">When</th></tr></thead><tbody>${r.uploads.map(u => `<tr><td>${esc(u.name)}</td><td>${esc(String(u.reason || u.status).replace(/_/g, ' '))}${u.item ? ' (' + esc(u.item) + ')' : ''}</td><td>${esc(u.by || '')}</td><td>${u.modified ? esc(when(u.modified)) : ''}</td></tr>`).join('')}</tbody></table></div>` : ''}
      <div class="glass panel${rows.length ? ' tw' : ''} mt-16">${rows.length ? `<table><thead><tr><th scope="col">Photo</th><th scope="col">SKU</th><th scope="col">Product</th><th scope="col">Status</th><th scope="col">Flags / reason</th><th scope="col">Approved by</th></tr></thead><tbody>${rows.map(i => {
        const l = LABEL[i.state] || [i.state, '']; return `<tr><td>${i.thumb ? `<img src="${esc(i.thumb)}" width="48" height="48" loading="lazy" alt="" class="as-thumb">` : ''}</td><td>${esc(i.sku)}</td><td>${esc(i.name)}${i.extra_live || i.extra_candidates ? `<br><small class="muted">extra photos: ${i.extra_live} live of ${i.extra_candidates}</small>` : ''}</td><td><span class="pill ${l[1]}">${esc(l[0])}</span></td>
        <td>${esc([...i.flags, i.reason].filter(Boolean).join(', ').replace(/_/g, ' '))}</td><td>${i.approved_by ? esc(i.approved_by) + (i.approved_at ? ' · ' + esc(when(i.approved_at)) : '') : ''}</td></tr>`; }).join('')}</tbody></table>` : '<p class="muted">Nothing to show for this filter.</p>'}</div>`;
    $('#as-f').addEventListener('change', e => { filter = e.target.value; VIEWS.assets(); });
    $('#as-q').addEventListener('change', e => { find = e.target.value.trim(); VIEWS.assets(); });
  };
})();
