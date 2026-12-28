'use strict';
// Staff "Photos" tab: status of product photos (live, waiting for approval, flagged, problems) and, for staff who may edit products, the approve / reject /
// accept / publish buttons. A button only QUEUES a request; the assets worker on the server re-checks it against the exact photo shown here and applies it
// (docs/assets/ADMIN_APPROVALS.md), so this page cannot put an unreviewed or changed photo on the website.
// Loaded after admin.js; reuses api, esc, when, toast, TABS, ROLE_TABS, VIEWS. The server enforces product:read (view) and product:write (buttons).
(() => {
  if (typeof VIEWS === 'undefined' || typeof go !== 'function' || typeof TABS === 'undefined') return;
  Object.assign(TABS, { assets: 'Photos' });
  for (const r of ['super_admin', 'product_manager', 'sales_manager', 'auditor']) ROLE_TABS[r] = [...new Set([...(ROLE_TABS[r] || ['overview']), 'assets'])];
  if (typeof me !== 'undefined' && me) { const nv = $('#nav'); if (nv && (ROLE_TABS[me.role] || []).includes('assets') && !nv.querySelector('[data-tab="assets"]')) nv.insertAdjacentHTML('beforeend', '<button data-tab="assets">Photos</button>'); }
  const LABEL = { live: ['On the website', 'paid'], pending: ['Waiting for approval', 'pending'], approved_not_live: ['Approved, not live', 'pending'], problem: ['Problem', 'overdue'], rejected: ['Rejected', 'overdue'], no_photo: ['No photo', ''], held: ['Held back', ''] };
  let filter = 'attention', find = '', section = 'product', requestVersion = 0;
  const show = it => filter === 'all' || (filter === 'attention' ? !!it.review_state || ['problem', 'pending', 'approved_not_live', 'rejected'].includes(it.state) || !!it.approve_fp || !!it.accept_fp : filter === 'gallery' ? !!it.parent_sku : filter === 'accept' ? !!it.accept_fp : filter === 'approve' ? !!it.approve_fp : it.state === filter);
  const REVIEW = { accept: ['Accept replacement first', 'pending'], approve: ['Waiting for approval', 'pending'], processing: ['Waiting for processing', 'pending'], approved_not_live: ['Approved, not published', 'pending'], problem: ['Problem', 'overdue'] };
  const displaySku = i => i.parent_sku ? `${i.parent_sku}__${i.gallery_slot}` : i.sku;
  const priority = i => i.accept_fp ? 0 : i.approve_fp ? 1 : i.review_state ? 2 : 3;
  const SAY = { already_queued: 'That is already waiting for the photo worker.', queue_full: 'Too many requests are waiting; try again in a few minutes.', not_configured: 'Approving from the portal is not switched on for this server yet (docs/assets/ADMIN_APPROVALS.md).', not_writable: 'The server cannot write to the requests folder (docs/assets/ADMIN_APPROVALS.md).', rate_limited: 'Slow down a little and try again.', forbidden: 'Your role cannot approve photos.' };
  const send = async (b, ok) => { try { await api('POST', '/admin/assets/requests', b); toast(ok); await VIEWS.assets(); } catch (e) { toast(SAY[e.message] || 'Error: ' + e.message); } };
  let Q = new Set(), poll = 0;   // products with a request waiting for the worker; refresh timer
  const chip = (k, t) => `<span class="as-chip ${k}"><i aria-hidden="true"></i>${t}</span>`;
  const ago = ms => ms < 90e3 ? `${Math.max(1, Math.round(ms / 1e3))} s ago` : ms < 5400e3 ? `${Math.round(ms / 60e3)} min ago` : `${Math.round(ms / 3600e3)} h ago`;
  // Is the worker alive? It writes a heartbeat every time it looks at the queue (every few seconds when the timer is installed).
  const workerLine = q => { if (!q || !q.enabled) return ''; const age = q.worker_at ? Date.parse(q.now) - Date.parse(q.worker_at) : null, live = age !== null && age < 120e3;
    return `<p class="as-worker" role="status">${live ? chip('ok', 'Photo worker active') + ` <span class="muted">checked ${ago(age)}</span>` : chip('no', age === null ? 'Photo worker not running' : 'Photo worker idle') + ` <span class="muted">${age === null ? 'It has never checked the queue' : 'It last checked ' + ago(age)}; approvals wait until it runs. Install or restart the timer (docs/assets/ADMIN_APPROVALS.md, Troubleshooting).</span>`}</p>`; };
  const KIND = { approve: 'approve', approve_reviewed: 'approve all', reject: 'reject', accept: 'accept replacement', reject_replacement: 'reject replacement', publish: 'publish' };
  // Keep the photo, its caption and its controls inside one component (not separate grid cells).
  const tile = (src, full, label, title) => `<button type="button" class="as-photo-tile" data-as-photo="${esc(full || src)}" data-photo-label="${esc(title + ' — ' + label)}" aria-label="${esc('Enlarge ' + label + ' of ' + title)}"><span class="as-photo-frame"><img src="${esc(src)}" loading="lazy" decoding="async" alt="${esc(label + ' of ' + title)}"></span><span class="as-photo-caption">${esc(label)}</span></button>`;
  const prev = (i, w, label) => { const url = "/api/v1/admin/assets/preview/" + encodeURIComponent(i.sku) + "/" + w; return tile(url, url, label, i.name); };
  const preview = i => `<div class="as-photos">${i.thumb ? tile(i.thumb, i.full, 'Current live', i.name) : ''}${i.approve_fp ? prev(i, 'before', 'Original') + prev(i, 'after', 'Processed') : ''}${!i.thumb && !i.approve_fp ? '<span class="as-no-image">No preview available</span>' : ''}</div>`;
  const photoModal = (button) => {
    let dialog = document.getElementById('as-photo-modal');
    if (!dialog) {
      dialog = document.createElement('dialog'); dialog.id = 'as-photo-modal'; dialog.className = 'as-photo-modal'; dialog.setAttribute('aria-labelledby', 'as-photo-title');
      dialog.innerHTML = '<header><h3 id="as-photo-title"></h3><button class="btn s o" type="button" data-as-modal-close aria-label="Close image viewer">Close ×</button></header><div class="as-modal-stage"><img alt=""><p hidden>Image unavailable. Try again or use the Drive link.</p></div>';
      document.body.append(dialog);
      dialog.querySelector('[data-as-modal-close]').addEventListener('click', () => dialog.close());
      dialog.addEventListener('click', e => { if (e.target === dialog) dialog.close(); });
      dialog.addEventListener('close', () => { dialog.querySelector('img').removeAttribute('src'); if (dialog._opener?.isConnected) dialog._opener.focus(); });
    }
    const img = dialog.querySelector('img'), msg = dialog.querySelector('p');
    dialog.querySelector('h3').textContent = button.dataset.photoLabel || 'Photo preview';
    img.alt = button.dataset.photoLabel || 'Photo preview'; msg.hidden = true; img.hidden = false;
    img.onerror = () => { if (img.getAttribute('src') && /^https:\/\//.test(img.src) && !img.dataset.localTried) { img.dataset.localTried = '1'; img.src = '/assets/store/product-images/' + new URL(img.src).pathname.split('/').pop() + new URL(img.src).search; return; } img.hidden = true; msg.hidden = false; };
    delete img.dataset.localTried; img.src = button.dataset.asPhoto; dialog._opener = button;
    if (!dialog.open) dialog.showModal(); dialog.querySelector('[data-as-modal-close]').focus();
  };
  const problemText = reason => ({ processor_crashed: 'Image processing stopped unexpectedly. Retry after updating the worker; high-resolution sources may exceed its memory.', processor_killed: 'The processor was killed by the system; check worker memory and logs.', processor_timeout: 'Image processing timed out. Retry with the updated worker.', processor_unavailable: 'Image processor is not installed or unavailable; rebuild the worker.' })[reason] || String(reason || '').replace(/_/g, ' ');
  const uploadLabel = u => u.needs_resync ? 'Waiting for resync' : ({ DUPLICATE_NAME: 'Duplicate name', CHECKSUM_MISMATCH: 'Replacement pending', UNMAPPED: 'Unmapped', QUARANTINED: 'Quarantined', FAILED: 'Problem', SOURCE_MISSING: 'Source missing' })[u.status] || String(u.status || '').replace(/_/g, ' ');
  const uploadDetail = u => u.needs_resync ? 'Valid service ID — waiting for full worker resync' : u.status === 'DUPLICATE_NAME' ? 'Different or unverified files share this name. Keep the correct file and rename or move the other outside the sync folder.' : u.reason === 'replacement_waiting_for_accept' ? 'A different file was uploaded for an existing image. Review it and accept or reject the replacement; the previous image remains live until publication.' : problemText(u.reason);
  const btn = (kind, i, label, extra = '') => `<button type="button" class="btn s${extra}" data-as="${kind}" data-sku="${esc(i.sku)}"${['accept', 'reject_replacement'].includes(kind) ? ` data-fp="${esc(i.accept_fp)}"` : kind === 'approve' ? ` data-fp="${esc(i.approve_fp)}"` : ''}>${label}</button>`;
  const actions = i => Q.has(i.sku) ? chip('q', 'Queued') : i.accept_fp
    ? btn('accept', i, 'Accept replacement') + btn('reject_replacement', i, 'Reject replacement', ' o')
    : i.review_state === 'accept' ? '' : [i.approve_fp ? btn('approve', i, 'Approve') : '', i.approve_fp || i.state === 'approved_not_live' ? btn('reject', i, 'Reject', ' o') : ''].filter(Boolean).join(' ');
  VIEWS.assets = async () => {
    const version = ++requestVersion, kind = section;
    const r = await api('GET', kind === 'service' ? '/admin/assets?kind=service' : '/admin/assets');
    if (version !== requestVersion) return;
    // A cached or older API must never display the other section's approval
    // buttons. Even a malformed response cannot put service uploads in Products.
    const inSection = id => (kind === 'service') === /^SV-/i.test(String(id || '').trim());
    const mismatched = r.kind !== kind;
    const uploads = (r.uploads || []).filter(u => (kind === 'service') === (/^SV-/i.test(String(u.item || '').trim()) || /^SV-/i.test(String(u.name || '').trim())));
    if (mismatched) {
      clearTimeout(poll);
      $('#view').innerHTML = '<h2>Image approvals</h2><div class="subtabs"><button type="button" id="as-products" class="btn s o">Product photos</button><button type="button" id="as-services" class="btn s o">Service images</button></div><p role="alert" class="muted">The website API is running an older or mismatched image approval version. Update the website and assets worker, then reload this page. No approval actions are available until both match.</p>';
      $('#as-products').addEventListener('click', () => { section = 'product'; VIEWS.assets(); });
      $('#as-services').addEventListener('click', () => { section = 'service'; VIEWS.assets(); });
      return;
    }
    const scopeRequest = x => {
      if (x.type === 'publish') return x;
      if (x.sku) return inSection(x.sku) ? x : null;
      const skus = (x.skus || []).filter(inSection);
      return skus.length ? { ...x, skus, count: skus.length } : null;
    };
    const queue = r.queue ? { ...r.queue, pending: (r.queue.pending || []).map(scopeRequest).filter(Boolean), recent: (r.queue.recent || []).map(scopeRequest).filter(Boolean) } : null;
    const c = r.counts, q = find.toLowerCase(), canAct = !!(r.can_write && queue && queue.enabled);
    Q = new Set(); for (const x of (queue && queue.pending) || []) { if (x.sku) Q.add(x.sku); (x.skus || []).forEach(k => Q.add(k)); }
    clearTimeout(poll); if (canAct && queue.pending.length) poll = setTimeout(() => { if ($('#as-f')) VIEWS.assets(); }, 4000);   // show the result without a manual reload
    const matches = [...r.items, ...(r.gallery_items || [])].filter(i => inSection(i.sku) && show(i) && (!q || i.sku.toLowerCase().includes(q) || displaySku(i).toLowerCase().includes(q) || String(i.name).toLowerCase().includes(q))).sort((a, b) => priority(a) - priority(b));
    const rows = matches.slice(0, 400), review = r.review_counts || {};
    const todo = rows.filter(i => i.approve_fp && !Q.has(i.sku)), clean = todo.filter(i => !i.flags.length);
    const opt = (v, t) => `<option value="${v}"${filter === v ? ' selected' : ''}>${t}</option>`;
    $('#view').innerHTML = `<h2>Image approvals</h2>
      <div class="subtabs" role="group" aria-label="Image approval section"><button type="button" id="as-products" class="btn s ${kind === 'product' ? '' : 'o'}" aria-pressed="${kind === 'product'}">Product photos</button><button type="button" id="as-services" class="btn s ${kind === 'service' ? '' : 'o'}" aria-pressed="${kind === 'service'}">Service images</button></div>
      <h3>${kind === 'service' ? 'Service image approvals' : 'Product photo approvals'}</h3>
      <p class="muted">A photo appears on the website only after a named person approves that exact file and a release is published. ${canAct ? 'Use the buttons below: the photo worker on the server re-checks each request, usually within a minute, and the result appears under Recent requests.' : 'You can view the status here; approving requires product-write access and a configured photo request queue.'} ${kind === 'service' ? 'Services without an approved image show a category illustration. Review service scenes as illustrative marketing images, not evidence of completed work.' : 'Products without an approved photo show the category illustration.'}</p>
      ${r.hint ? `<p class="muted"><strong>Note:</strong> ${esc(r.hint)}</p>` : ''}
      ${r.catalogue_match === false ? '<p class="muted" role="status"><strong>Worker catalogue is out of date.</strong> Update the worker from the current repository and run a full Drive sync before renaming any correctly named photos.</p>' : ''}
      ${kind === 'service' && r.service_sync_current === false ? '<div class="glass panel" role="status"><strong>Service sync is awaiting reconciliation.</strong><p class="muted">The last successful Drive scan did not use the current service-image worker. Rebuild the separate assets-worker image and run a full Drive sync. Existing approved photos and original uploads remain intact.</p></div>' : ''}
      <dl class="stat-strip"><div><dt>On the website</dt><dd>${c.live}<small>of ${c.catalogue} ${kind === 'service' ? 'services' : 'products'}</small></dd></div><div><dt>Waiting for approval</dt><dd>${review.approve ?? c.pending}</dd></div><div><dt>Replacements to accept</dt><dd>${review.accept || 0}</dd></div><div><dt>Waiting for processing</dt><dd>${review.processing || 0}</dd></div><div><dt>Approved, not published</dt><dd>${review.approved_not_live ?? c.approved_not_live}</dd></div><div><dt>Problems</dt><dd>${c.problem + c.rejected}</dd></div><div><dt>Flagged for review</dt><dd>${review.flagged ?? c.flagged}</dd></div><div><dt>Held back</dt><dd>${c.held}</dd></div><div><dt>No photo</dt><dd>${c.no_photo}</dd></div><div><dt>Extra photos live</dt><dd>${r.extra_photos_live}</dd></div></dl>
      <p class="muted">${r.release ? 'Current release ' + esc(r.release) + '. ' : ''}${r.jobs.length ? 'Last worker job: ' + esc(r.jobs[0].type) + (r.jobs[0].mode ? ' (' + esc(String(r.jobs[0].mode).replace(/_/g, ' ')) + ')' : '') + ', ' + esc(when(r.jobs[0].finished)) + '.' : ''}</p>
      <div class="glass panel"><div class="form"><label>Show<select id="as-f">${opt('attention', 'Needs attention')}${opt('accept', 'Replacements to accept')}${opt('approve', 'Waiting for approval')}${opt('gallery', 'Gallery photos')}${opt('live', 'On the website')}${opt('no_photo', 'No photo')}${opt('held', 'Held back')}${opt('all', 'Everything')}</select></label>
        <label>SKU or name contains<input id="as-q" maxlength="80" value="${esc(find)}"></label></div></div>
      ${canAct ? `${workerLine(queue)}<div class="glass panel mt-16"><div class="form as-bar"><button type="button" class="btn s" id="as-all"${todo.length ? '' : ' disabled'}>Approve all shown (${todo.length})</button>
        ${todo.length !== clean.length ? `<button type="button" class="btn s o" id="as-clean"${clean.length ? '' : ' disabled'}>Approve unflagged only (${clean.length})</button>` : ''}
        <button type="button" class="btn s o" id="as-pub">Publish approved images (both sections)</button></div>
        <p class="muted">For replacements, first open the uploaded image in Drive. Accept it for processing or reject only the replacement to keep the previous photo. After processing, open both previews and approve. Gallery photos are reviewed individually. Photos with flags (for example "confirm source rights") are included in <b>Approve all</b> only after you confirm that you reviewed them. Approving does not change the website: publish a release afterwards (both sections); the previous one stays available for rollback.</p></div>` : ''}
      ${queue && queue.enabled && (queue.pending.length || queue.recent.length) ? `<h3 class="mt-16">Recent requests</h3><div class="glass panel tw"><table class="as-q"><thead><tr><th scope="col">Request</th><th scope="col">${kind === 'service' ? 'Service' : 'Product'}</th><th scope="col">By</th><th scope="col">Status</th><th scope="col">Details</th></tr></thead><tbody>${queue.pending.map(x => `<tr><td>${esc(KIND[x.type] || x.type)}</td><td>${esc(x.sku || (x.count ? x.count + ' photos' : ''))}</td><td>${esc(x.by || '')}</td><td>${chip('q', 'Queued')}</td><td class="muted">Waiting for the photo worker${x.at ? ' · ' + esc(when(x.at)) : ''}</td></tr>`).join('')}${queue.recent.map(x => `<tr><td>${esc(KIND[x.type] || x.type || '')}</td><td>${esc(x.sku || (x.count ? x.count + ' photos' : ''))}</td><td>${esc(x.by || '')}</td><td>${x.ok ? chip('ok', 'Done') : chip('no', 'Refused')}</td><td class="muted">${esc(x.message)}${x.at ? ' · ' + esc(when(x.at)) : ''}</td></tr>`).join('')}</tbody></table></div>` : ''}
      <section class="as-review-list mt-16" aria-label="Image review cards">${rows.length ? rows.map(i => {
        const l = REVIEW[i.review_state] || LABEL[i.state] || [i.state, ''];
        const reason = [...(i.flags || []).map(problemText), problemText(i.reason)].filter(Boolean).join(' · ');
        return `<article class="glass as-review-card" data-review-sku="${esc(i.sku)}"><header class="as-review-head"><div class="as-review-title"><h4>${esc(i.name)}</h4><p class="as-sku">${esc(displaySku(i))}${i.parent_sku ? ` <span>· Gallery photo ${i.gallery_slot}</span>` : ''}</p></div><span class="pill as-status ${l[1]}">${esc(l[0])}</span></header>
          ${i.state === 'live' && i.review_state ? '<p class="as-live-note muted">Previous photo is live</p>' : ''}
          ${i.extra_live || i.extra_candidates ? `<p class="as-live-note muted">Gallery: ${i.extra_live} live of ${i.extra_candidates}</p>` : ''}
          <div class="as-review-media">${preview(i)}${i.replacement_id ? `<a class="btn s o as-drive-link" href="https://drive.google.com/file/d/${encodeURIComponent(i.replacement_id)}/view" target="_blank" rel="noopener noreferrer">View replacement in Drive <span aria-hidden="true">↗</span></a>` : ''}</div>
          ${reason || i.approved_by ? `<dl class="as-review-meta">${reason ? `<div><dt>Flags / reason</dt><dd>${esc(reason)}</dd></div>` : ''}${i.approved_by ? `<div><dt>${i.state === 'live' && i.review_state ? 'Previous approval' : 'Approved by'}</dt><dd>${esc(i.approved_by)}${i.approved_at ? ' · ' + esc(when(i.approved_at)) : ''}</dd></div>` : ''}</dl>` : ''}
          ${canAct && actions(i) ? `<div class="as-review-actions" role="group" aria-label="Image review actions">${actions(i)}</div>` : ''}</article>`;
      }).join('') : `<p class="muted">${kind === 'service' && uploads.some(u => u.needs_resync) ? 'Service uploads are waiting for the updated worker to reconcile them. They will appear here after synchronization and processing.' : 'Nothing to show for this filter.'}</p>`}</section>
      ${matches.length > rows.length ? `<p class="muted">Showing ${rows.length} of ${matches.length} photos. Search by SKU or use a narrower filter to review the rest.</p>` : ''}
      ${uploads.length ? `<h3 class="mt-16">Drive uploads that need attention</h3><p class="muted">Identical duplicate copies are ignored; different files sharing a name must be resolved in Drive. A replacement is not an error: review it, then accept or reject the replacement.</p><section class="as-upload-list" aria-label="Drive upload issues">${uploads.map(u => `<article class="glass as-upload-card"><header><h4>${esc(u.name)}</h4><span class="pill as-status ${u.needs_resync || u.status === 'CHECKSUM_MISMATCH' ? 'pending' : 'overdue'}">${esc(uploadLabel(u))}</span></header><p>${esc(uploadDetail(u))}</p>${u.item ? `<p class="as-sku">${esc(u.item)}</p>` : ''}${u.by || u.modified ? `<p class="muted as-upload-meta">${esc(u.by || '')}${u.by && u.modified ? ' · ' : ''}${u.modified ? esc(when(u.modified)) : ''}</p>` : ''}${u.reason === 'replacement_waiting_for_accept' && u.item ? `<button class="btn s o" type="button" data-as-review="${esc(u.item)}">Review replacement</button>` : u.id ? `<a class="btn s o" href="https://drive.google.com/file/d/${encodeURIComponent(u.id)}/view" target="_blank" rel="noopener noreferrer">Open in Drive</a>` : ''}</article>`).join('')}</section>` : ''}`;
    $('#view').querySelectorAll('[data-as-photo]').forEach(b => b.addEventListener('click', () => photoModal(b)));
    $('#view').querySelectorAll('[data-as-review]').forEach(b => b.addEventListener('click', async () => { filter = 'all'; find = b.dataset.asReview; await VIEWS.assets(); document.querySelector('.as-review-list')?.scrollIntoView({ block: 'start' }); }));
    if (canAct) {
      $('#view').querySelectorAll('button[data-as]').forEach(b => b.addEventListener('click', () => {
        const k = b.dataset.as, sku = b.dataset.sku;
        if (k === 'reject' && !confirm(`Reject the photo of ${sku}? This withdraws approval for this photo; publishing applies the change.`)) return;
        if (k === 'accept' && !confirm(`Accept the uploaded replacement for ${sku}? It still needs processing and your separate approval.`)) return;
        if (k === 'reject_replacement' && !confirm(`Reject only the uploaded replacement for ${sku}? The current photo and its approval stay unchanged. Upload a corrected image with different content to submit another replacement.`)) return;
        send(k === 'reject' ? { type: 'reject', sku } : { type: k, sku, fp: b.dataset.fp }, k === 'approve' ? `Approval of ${sku} sent to the photo worker.` : k === 'accept' ? `Replacement for ${sku} sent to the photo worker.` : k === 'reject_replacement' ? `Replacement rejection for ${sku} sent to the photo worker. The current photo stays unchanged.` : `Rejection of ${sku} sent to the photo worker.`);
      }));
      const bulk = (list, flagged) => {
        const items = list.slice(0, 400).map(i => ({ sku: i.sku, fp: i.approve_fp })), nf = list.filter(i => i.flags.length).length;
        if (!items.length) return;
        const msg = nf ? `Approve ${items.length} photos shown on this page?\n\n${nf} of them carry flags (for example "confirm source rights" or low resolution). Press OK only if you have reviewed them and the company may use these photos.` : `Approve ${items.length} photos shown on this page? Review them first (open the previews).`;
        if (confirm(msg)) send({ type: 'approve_reviewed', items, ...(flagged && nf ? { flagged_ok: true } : {}) }, `Approval of ${items.length} photos sent to the photo worker.`);
      };
      const all = $('#as-all'); if (all) all.addEventListener('click', () => bulk(todo, true));
      const cl = $('#as-clean'); if (cl) cl.addEventListener('click', () => bulk(clean, false));
      $('#as-pub').addEventListener('click', () => { if (confirm('Publish a new release with every approved photo? Customers see the change within a minute.')) send({ type: 'publish' }, 'Publish request sent to the photo worker.'); });
    }
    const switchSection = next => { if (section === next) return; section = next; filter = 'attention'; find = ''; clearTimeout(poll); VIEWS.assets(); };
    $('#as-products').addEventListener('click', () => switchSection('product'));
    $('#as-services').addEventListener('click', () => switchSection('service'));
    $('#as-f').addEventListener('change', e => { filter = e.target.value; VIEWS.assets(); });
    $('#as-q').addEventListener('change', e => { find = e.target.value.trim(); VIEWS.assets(); });
  };
})();
