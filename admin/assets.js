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
  let filter = 'all', find = '', section = 'product', view = 'accept', page = 1, pageSize = 10, requestVersion = 0;
  const REVIEW = { accept: ['Accept replacement first', 'pending'], approve: ['Waiting for approval', 'pending'], processing: ['Waiting for processing', 'pending'], approved_not_live: ['Approved, not published', 'pending'], problem: ['Problem', 'overdue'] };
  const displaySku = i => i.parent_sku ? `${i.parent_sku}__${i.gallery_slot}` : i.sku;
  const priority = i => i.accept_fp ? 0 : i.approve_fp ? 1 : i.review_state ? 2 : 3;
  const SAY = { already_queued: 'That is already waiting for the photo worker.', queue_full: 'Too many requests are waiting; try again in a few minutes.', not_configured: 'Approving from the portal is not switched on for this server yet (docs/assets/ADMIN_APPROVALS.md).', not_writable: 'The server cannot write to the requests folder (docs/assets/ADMIN_APPROVALS.md).', rate_limited: 'Slow down a little and try again.', forbidden: 'Your role cannot approve photos.' };
  const send = async (b, ok) => { if (sending) return; sending = true; const version = requestVersion; try { await api('POST', '/admin/assets/requests', b); toast(ok); if (active() && version === requestVersion) await loadPage(); } catch (e) { toast(SAY[e.message] || 'Error: ' + e.message); } finally { sending = false; } };
  let Q = new Set(), poll = 0, renderedKey = '', renderedData = '';   // products with a request waiting for the worker; refresh timer
  const chip = (k, t) => `<span class="as-chip ${k}"><i aria-hidden="true"></i>${t}</span>`;
  const ago = ms => ms < 90e3 ? `${Math.max(1, Math.round(ms / 1e3))} s ago` : ms < 5400e3 ? `${Math.round(ms / 60e3)} min ago` : `${Math.round(ms / 3600e3)} h ago`;
  // Is the worker alive? It writes a heartbeat every time it looks at the queue (every few seconds when the timer is installed).
  const workerLine = q => { if (!q || !q.enabled) return ''; const age = q.worker_at ? Date.parse(q.now) - Date.parse(q.worker_at) : null, live = age !== null && age < 120e3;
    return `<p class="as-worker" role="status">${live ? chip('ok', 'Photo worker active') + ` <span class="muted">checked ${ago(age)}</span>` : chip('no', age === null ? 'Photo worker not running' : 'Photo worker idle') + ` <span class="muted">${age === null ? 'It has never checked the queue' : 'It last checked ' + ago(age)}; approvals wait until it runs. Install or restart the timer (docs/assets/ADMIN_APPROVALS.md, Troubleshooting).</span>`}</p>`; };
  const KIND = { approve: 'approve', approve_reviewed: 'approve all', reject: 'reject', accept: 'accept replacement', reject_replacement: 'reject replacement', publish: 'publish' };
  // Keep the photo, its caption and its controls inside one component (not separate grid cells).
  const tile = (src, full, label, title) => `<button type="button" class="as-photo-tile" data-as-photo="${esc(full || src)}" data-photo-label="${esc(title + ' — ' + label)}" aria-label="${esc('Enlarge ' + label + ' of ' + title)}"><span class="as-photo-frame"><img src="${esc(src)}" loading="lazy" decoding="async" alt="${esc(label + ' of ' + title)}"></span><span class="as-photo-caption">${esc(label)}</span></button>`;
  const prev = (i, w, label) => { const url = "/api/v1/admin/assets/preview/" + encodeURIComponent(i.sku) + "/" + w; return tile(url, url, label, i.name); };
  // Missing images use the same frame and caption as real previews, but are
  // deliberately not buttons and do not request an image or open a modal.
  const missingPreview = '<div class="as-photo-tile as-photo-placeholder"><span class="as-photo-frame as-no-image"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="m21 15-5-5L5 21M3 3l18 18"/></svg></span><span class="as-photo-caption">No preview available</span></div>';
  const preview = i => `<div class="as-photos">${i.thumb ? tile(i.thumb, i.full, 'Current live', i.name) : ''}${i.approve_fp ? prev(i, 'before', 'Original') + prev(i, 'after', 'Processed') : ''}${!i.thumb && !i.approve_fp ? missingPreview : ''}</div>`;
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
  const uploadLabel = u => u.needs_resync ? 'Waiting for resync' : ({ DUPLICATE_NAME: 'Duplicate name', CHECKSUM_MISMATCH: 'Replacement pending', UNMAPPED: 'Unmapped', QUARANTINED: 'Quarantined', FAILED: 'Problem', SOURCE_MISSING: 'Source missing', REPLACEMENT_REJECTED: 'Rejected replacement' })[u.status] || String(u.status || '').replace(/_/g, ' ');
  const uploadDetail = u => u.status === 'REPLACEMENT_REJECTED' ? 'Rejected replacement. The current published photo is unchanged. Open this file in Drive, verify that it is still the rejected upload, and move it to Trash if no longer needed.' : u.needs_resync ? 'Valid service ID — waiting for full worker resync' : u.status === 'DUPLICATE_NAME' ? 'Different or unverified files share this name. Keep the correct file and rename or move the other outside the sync folder.' : u.reason === 'replacement_waiting_for_accept' ? 'A different file was uploaded for an existing image. Review it and accept or reject the replacement; the previous image remains live until publication.' : problemText(u.reason);
  const btn = (kind, i, label, extra = '') => `<button type="button" class="btn s${extra}" data-as="${kind}" data-sku="${esc(i.sku)}"${['accept', 'reject_replacement'].includes(kind) ? ` data-fp="${esc(i.accept_fp)}"` : kind === 'approve' ? ` data-fp="${esc(i.approve_fp)}"` : ''}>${label}</button>`;
  const actions = i => Q.has(i.sku) ? chip('q', 'Queued') : i.accept_fp
    ? btn('accept', i, 'Accept replacement') + btn('reject_replacement', i, 'Reject replacement', ' o')
    : i.review_state === 'accept' ? '' : [i.approve_fp ? btn('approve', i, 'Approve') : '', i.approve_fp || i.state === 'approved_not_live' ? btn('reject', i, 'Reject', ' o') : ''].filter(Boolean).join(' ');
  const WORKFLOWS = {
    accept: ['Replacement requests', 'Review a new upload against the current image. Accept for processing or reject only the replacement.'],
    approve: ['Approval requests', 'Open the original and processed previews before approving. Gallery photos are reviewed individually.'],
    processing: ['Processing', 'Uploads waiting for the worker to prepare them for review.'],
    problems: ['Problems', 'Failed, missing, quarantined or rejected photos. Review the reason before retrying.'],
    drive: ['Drive uploads that need attention', 'Identical duplicate copies are ignored. Different files with the same name must be resolved in Drive.'],
    requests: ['Recent requests', 'Queued requests and the latest worker results for this section. Publication is shared by both sections.'],
    catalogue: ['Catalogue', 'Browse all main and gallery photos, including live images and images not yet published.']
  };
  const NAV_LABEL = { accept: 'Replacements', approve: 'Approvals', processing: 'Processing', problems: 'Problems', drive: 'Drive uploads', requests: 'Recent requests', catalogue: 'Catalogue' };
  const arrow = (dir, label) => `<button type="button" id="as-nav-${dir}" class="as-nav-arrow btn s o" aria-label="${label}" aria-controls="as-workflows" aria-disabled="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${dir === 'prev' ? 'M15 5l-7 7 7 7' : 'M9 5l7 7-7 7'}"/></svg></button>`;
  // The workflow rail is local to Photos, not the shared header nav. Its arrows
  // only scroll; touch, keyboard and the existing lazy-load tab actions still work.
  let railObserver;
  const bindRail = (oldScroll, focusedTab) => {
    const rail = $('#as-workflows'), prev = $('#as-nav-prev'), next = $('#as-nav-next');
    if (!rail || !prev || !next) return;
    const update = () => {
      const max = Math.max(0, rail.scrollWidth - rail.clientWidth), x = rail.scrollLeft;
      prev.setAttribute('aria-disabled', String(x <= 1 || max <= 1));
      next.setAttribute('aria-disabled', String(x >= max - 1 || max <= 1));
    };
    const reveal = b => {
      if (!b) return;
      const a = b.getBoundingClientRect(), r = rail.getBoundingClientRect();
      if (a.left < r.left + 4) rail.scrollLeft += a.left - r.left - 4;
      else if (a.right > r.right - 4) rail.scrollLeft += a.right - r.right + 4;
    };
    const step = dir => {
      const left = dir * Math.max(120, Math.round(rail.clientWidth * .75));
      if (rail.scrollBy) rail.scrollBy({ left, behavior: typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
      else rail.scrollLeft += left;
      update();
    };
    prev.addEventListener('click', () => { if (prev.getAttribute('aria-disabled') !== 'true') step(-1); });
    next.addEventListener('click', () => { if (next.getAttribute('aria-disabled') !== 'true') step(1); });
    rail.addEventListener('scroll', update, { passive: true });
    rail.addEventListener('focusin', e => { reveal(e.target.closest('[data-as-tab]')); update(); });
    rail.scrollLeft = oldScroll;
    const selected = rail.querySelector('[aria-pressed="true"]');
    if (focusedTab === view) selected?.focus({ preventScroll: true });
    reveal(selected);
    update();
    if (typeof ResizeObserver !== 'undefined') {
      railObserver = new ResizeObserver(() => { reveal(selected); update(); });
      railObserver.observe(rail);
    }
  };
  const FILTERS = { all: 'Everything', attention: 'Needs attention', gallery: 'Gallery photos', live: 'On the website', no_photo: 'No photo', held: 'Held back', approved_not_live: 'Approved, not published', flagged: 'Flagged', pending: 'Waiting', rejected: 'Rejected' };
  const active = () => typeof tab === 'undefined' || tab === 'assets';
  let summary = null, sending = false;
  const out = () => $('#view');
  const scope = () => 'kind=' + encodeURIComponent(section);
  const inSection = id => (section === 'service') === /^SV-/i.test(String(id || '').trim());
  const scopeRequest = x => {
    if (x.type === 'publish') return x;
    if (x.sku) return inSection(x.sku) ? x : null;
    const skus = (x.skus || []).filter(inSection);
    return skus.length ? { ...x, skus, count: skus.length } : null;
  };
  const belongs = i => inSection(i.sku) && (!i.parent_sku || inSection(i.parent_sku)) &&
    (view === 'catalogue' || (view === 'accept' && (i.review_state === 'accept' || i.accept_fp)) ||
      (view === 'approve' && i.approve_fp && !i.accept_fp && i.review_state !== 'accept') ||
      (view === 'processing' && i.review_state === 'processing') ||
      (view === 'problems' && (i.review_state === 'problem' || (!i.review_state && ['problem', 'rejected'].includes(i.state)))));
  const shell = (r, body, bulk = '') => {
    const oldScroll = $('#as-workflows')?.scrollLeft || 0;
    const focusedTab = document.activeElement?.dataset?.asTab;
    railObserver?.disconnect();
    railObserver = null;
    const c = r?.counts, review = r?.review_counts || {}, counts = r?.tab_counts || {};
    const opt = (v, t) => `<option value="${v}"${filter === v ? ' selected' : ''}>${t}</option>`;
    out().innerHTML = `<div id="as-screen"><h2>Image approvals</h2>
      <div class="subtabs as-sections" role="group" aria-label="Image approval section"><button type="button" id="as-products" class="btn s ${section === 'product' ? '' : 'o'}" aria-pressed="${section === 'product'}">Product photos</button><button type="button" id="as-services" class="btn s ${section === 'service' ? '' : 'o'}" aria-pressed="${section === 'service'}">Service images</button></div>
      <h3>${section === 'service' ? 'Service image approvals' : 'Product photo approvals'}</h3>
      <p class="muted">A named reviewer approves each exact photo; publication makes approved photos live. ${section === 'service' ? 'Service images are illustrative, not evidence of completed work.' : 'Products without an approved photo use a category illustration.'}</p>
      ${r?.hint ? `<p class="muted"><strong>Note:</strong> ${esc(r.hint)}</p>` : ''}
      ${r?.catalogue_match === false ? '<p class="muted" role="status"><strong>Worker catalogue is out of date.</strong> Update the worker and run a full Drive sync before renaming valid photos.</p>' : ''}
      ${section === 'service' && r?.service_sync_current === false ? '<div class="glass panel" role="status"><strong>Service sync is awaiting reconciliation.</strong><p class="muted">Update the assets worker and run a full Drive sync. Existing approved photos and originals remain intact.</p></div>' : ''}
      ${c ? `<div class="as-overview"><span><strong>${c.live}</strong> of ${c.catalogue} live</span><span><strong>${review.approved_not_live ?? c.approved_not_live}</strong> ready to publish</span><span><strong>${r.extra_photos_live}</strong> gallery photos live</span></div>
      <details class="as-details"><summary>Catalogue and worker details</summary><dl class="as-overview"><div><dt>Flagged</dt><dd>${review.flagged ?? c.flagged ?? 0}</dd></div><div><dt>Held back</dt><dd>${c.held ?? 0}</dd></div><div><dt>No photo</dt><dd>${c.no_photo ?? 0}</dd></div></dl><p class="muted">${r.release ? 'Current release ' + esc(r.release) + '. ' : ''}${r.jobs?.length ? 'Last worker job: ' + esc(r.jobs[0].type) + (r.jobs[0].mode ? ' (' + esc(String(r.jobs[0].mode).replace(/_/g, ' ')) + ')' : '') + ', ' + esc(when(r.jobs[0].finished)) + '.' : 'No worker job recorded.'}</p></details>` : ''}
      <div class="as-workflow-nav" aria-label="Image approval navigation">${arrow('prev', 'Scroll workflows left')}<div id="as-workflows" class="as-workflows" role="group" aria-label="Image approval workflow">${Object.entries(WORKFLOWS).map(([v, [label]]) => `<button type="button" class="as-workflow" data-as-tab="${v}" aria-pressed="${view === v}" title="${esc(label)}"><span>${NAV_LABEL[v]}</span>${counts[v] != null ? `<span class="as-tab-count" aria-label="${counts[v]} ${v === 'requests' ? 'queued requests' : 'matching records'}">${counts[v]}${v === 'requests' ? ' queued' : ''}</span>` : ''}</button>`).join('')}</div>${arrow('next', 'Scroll workflows right')}</div>
      <section class="glass panel as-workflow-panel" aria-labelledby="as-workflow-heading">
        <div class="as-workflow-head"><div><h3 id="as-workflow-heading">${WORKFLOWS[view][0]}</h3><p class="muted">${WORKFLOWS[view][1]}</p></div><button class="btn s o" id="as-refresh" type="button">Refresh</button></div>
        <div class="as-tools"><form id="as-search" class="as-search"><label for="as-q">${view === 'drive' ? 'File, SKU or issue' : view === 'requests' ? 'SKU, request or reviewer' : 'SKU or name'}</label><div><input id="as-q" maxlength="80" value="${esc(find)}" type="search"><button class="btn s o" type="submit">Search</button></div></form>${view === 'catalogue' ? `<label class="as-filter">Status<select id="as-f">${Object.entries(FILTERS).map(([v,t]) => opt(v,t)).join('')}</select></label>` : ''}</div>
        ${r?.queue?.enabled ? `<div id="as-worker-status">${workerLine(r.queue)}</div>` : ''}
        ${bulk}${body}
      </section></div>`;
    $('#as-products').addEventListener('click', () => switchSection('product'));
    $('#as-services').addEventListener('click', () => switchSection('service'));
    out().querySelectorAll('[data-as-tab]').forEach(b => b.addEventListener('click', () => { if (view !== b.dataset.asTab) { view = b.dataset.asTab; SRTSPageRoutes.writePortal('admin','assets',{section,workflow:view}); find = ''; filter = 'all'; page = 1; loadPage(); } }));
    bindRail(oldScroll, focusedTab);
    $('#as-refresh').addEventListener('click', () => loadPage());
    $('#as-search').addEventListener('submit', e => { e.preventDefault(); find = $('#as-q').value.trim(); page = 1; loadPage(); });
    $('#as-f')?.addEventListener('change', e => { filter = e.target.value; page = 1; find = $('#as-q').value.trim(); loadPage(); });
  };
  const switchSection = next => { if (section !== next) { section = next; SRTSPageRoutes.writePortal('admin','assets',{section,workflow:view}); find = ''; filter = 'all'; page = 1; summary = null; return loadPage(); } };
  const interacting = () => document.activeElement?.matches?.('[data-as-page-size]') || document.hidden || !!document.querySelector('dialog[open]') || (!!$('#as-q') && document.activeElement === $('#as-q')) || !!document.querySelector('.sel-pop') || sending;
  const schedulePoll = (r, version) => {
    clearTimeout(poll);
    poll = setTimeout(async () => {
      if (!active() || version !== requestVersion) return;
      if (interacting()) { schedulePoll(r, version); return; }
      try {
        if (r.queue.enabled && r.queue.pending_count) {
          const latest = await api('GET', '/admin/assets/queue?' + scope());
          if (!active() || version !== requestVersion) return;
          if (latest.kind === section && latest.token !== r.queue.token && !interacting()) { await loadPage(true); return; }
          if (latest.kind === section && $('#as-worker-status')) $('#as-worker-status').innerHTML = workerLine(latest);
        } else { await loadPage(true); return; }
      } catch { /* transient error; retain the current workflow */ }
      if (active() && version === requestVersion) schedulePoll(r, version);
    }, r.queue.enabled && r.queue.pending_count ? 4000 : 15000);
  };
  async function loadPage(background = false) {
    if (!active()) return;
    const version = ++requestVersion, kind = section, selected = view;
    const key = JSON.stringify([kind, selected, page, pageSize, find, filter]);
    const retain = renderedKey === key && !!$('#as-screen');
    clearTimeout(poll);
    if (!retain) shell(summary, '<p class="muted as-loading" role="status" aria-live="polite">Loading this workflow…</p>');
    let r;
    try {
      r = await api('GET', '/admin/assets?' + scope() + '&view=' + encodeURIComponent(selected) + '&page=' + page + '&q=' + encodeURIComponent(find) + '&filter=' + encodeURIComponent(filter) + '&page_size=' + pageSize);
    } catch (e) {
      if (active() && version === requestVersion) {
        if (retain && summary) { if (!background) toast('Could not refresh Photos. Please try again.'); schedulePoll(summary, version); }
        else shell(summary, `<p class="err" role="alert">Could not load this workflow: ${esc(e.message)}. Use Refresh to try again.</p>`);
      }
      return;
    }
    if (!active() || version !== requestVersion) return;
    if (r.kind !== kind || r.view !== selected || !r.page_info || !Number.isInteger(r.page_info.size) || r.page_info.size < 1 || r.page_info.size > 50 || !r.tab_counts || !r.queue) {
      shell(null, '<p role="alert" class="muted">The website API is running an older or mismatched image approval version. Update the website API, then reload. No approval actions are available until both match.</p>');
      return;
    }
    if (background && interacting()) { schedulePoll(summary || r, version); return; }
    const signature = JSON.stringify({ ...r, queue: { ...r.queue, now: null, worker_at: null } });
    if (retain && renderedData === signature) {
      summary = r;
      if ($('#as-worker-status')) $('#as-worker-status').innerHTML = workerLine(r.queue);
      schedulePoll(r, version); return;
    }
    summary = r;
    const info = r.page_info;
    page = info.number;
    Q = new Set((r.queued_skus || []).filter(inSection));
    const canAct = !!(r.can_write && r.queue.enabled), rows = [...(r.items || []), ...(r.gallery_items || [])].filter(belongs).sort((a,b) => priority(a) - priority(b) || a.sku.localeCompare(b.sku)).slice(0, info.size);
    const uploads = view === 'drive' ? (r.uploads || []).filter(u => (kind === 'service') === (/^SV-/i.test(String(u.item || '').trim()) || /^SV-/i.test(String(u.name || '').trim()))).slice(0, info.size) : [];
    const requests = view === 'requests' ? (r.requests || []).map(scopeRequest).filter(Boolean).slice(0, info.size) : [];
    const todo = rows.filter(i => i.approve_fp && !i.accept_fp && i.review_state !== 'accept' && !Q.has(i.sku)), clean = todo.filter(i => !i.flags.length);
    const bulk = canAct ? `<div class="as-bulk-actions">${todo.length ? `<button class="btn s" type="button" id="as-all">Approve this page (${todo.length})</button>${todo.length !== clean.length ? `<button class="btn s o" type="button" id="as-clean"${clean.length ? '' : ' disabled'}>Approve unflagged only (${clean.length})</button>` : ''}` : ''}<button class="btn s o" type="button" id="as-pub">Publish approved images (both sections)</button></div>` : '<p class="muted">Read-only: approval requires write access and a configured photo queue.</p>';
    let content;
    if (view === 'drive') content = uploads.length ? `<section class="as-upload-list" aria-label="Drive upload issues">${uploads.map(u => {
      const action = u.reason === 'replacement_waiting_for_accept' && u.item
        ? `<button class="btn s o" type="button" data-as-review="${esc(u.item)}">Review replacement</button>`
        : u.id ? `<a class="btn s o" href="https://drive.google.com/file/d/${encodeURIComponent(u.id)}/view" target="_blank" rel="noopener noreferrer">${u.status === 'REPLACEMENT_REJECTED' ? 'Open rejected image in Drive' : 'Open in Drive'}</a>` : '';
      return `<article class="glass as-upload-card"><header><h4>${esc(u.name)}</h4><span class="pill as-status ${u.needs_resync || u.status === 'CHECKSUM_MISMATCH' ? 'pending' : 'overdue'}">${esc(uploadLabel(u))}</span></header><div class="as-upload-body"><p>${esc(uploadDetail(u))}</p>${u.item ? `<p class="as-sku">${esc(u.item)}</p>` : ''}${u.by || u.modified ? `<p class="muted as-upload-meta">${esc(u.by || '')}${u.by && u.modified ? ' · ' : ''}${u.modified ? esc(when(u.modified)) : ''}</p>` : ''}</div>${action ? `<div class="as-upload-actions">${action}</div>` : ''}</article>`;
    }).join('')}</section>` : '';
    else if (view === 'requests') content = requests.length ? `<div class="tw"><table class="as-q"><thead><tr><th scope="col">Request</th><th scope="col">Photo</th><th scope="col">By</th><th scope="col">Status</th><th scope="col">Details</th></tr></thead><tbody>${requests.map(x => `<tr><td>${esc(KIND[x.type] || x.type || '')}</td><td>${esc(x.sku || (x.count ? x.count + ' photos' : ''))}</td><td>${esc(x.by || '')}</td><td>${x.pending ? chip('q', 'Queued') : x.ok ? chip('ok', 'Done') : chip('no', 'Refused')}</td><td class="muted">${x.pending ? 'Waiting for the photo worker' : esc(x.message || '')}${x.at ? ' · ' + esc(when(x.at)) : ''}</td></tr>`).join('')}</tbody></table></div>` : '';
    else content = rows.length ? `<section class="as-review-list" aria-label="Image review cards">${rows.map(i => {
        const l = REVIEW[i.review_state] || LABEL[i.state] || [i.state, ''];
        const reason = [...(i.flags || []).map(problemText), problemText(i.reason)].filter(Boolean).join(' · ');
        const reviewActions = canAct ? actions(i) : '';
        const driveLink = i.replacement_id ? `<a class="btn s o as-drive-link" href="https://drive.google.com/file/d/${encodeURIComponent(i.replacement_id)}/view" target="_blank" rel="noopener noreferrer">View replacement in Drive <span aria-hidden="true">↗</span></a>` : '';
        return `<article class="glass as-review-card" data-review-sku="${esc(i.sku)}"><header class="as-review-head"><div class="as-review-title"><h4>${esc(i.name)}</h4><p class="as-sku">${esc(displaySku(i))}${i.parent_sku ? ` <span>· Gallery photo ${i.gallery_slot}</span>` : ''}</p></div><span class="pill as-status ${l[1]}">${esc(l[0])}</span>
          ${(i.state === 'live' && i.review_state) || i.extra_live || i.extra_candidates ? `<div class="as-review-notes">${i.state === 'live' && i.review_state ? '<p class="as-live-note muted">Previous photo is live</p>' : ''}${i.extra_live || i.extra_candidates ? `<p class="as-live-note muted">Gallery: ${i.extra_live} live of ${i.extra_candidates}</p>` : ''}</div>` : ''}</header>
          <div class="as-review-media">${preview(i)}</div>
          <div class="as-review-bottom">${reason || i.approved_by ? `<dl class="as-review-meta">${reason ? `<div><dt>Flags / reason</dt><dd>${esc(reason)}</dd></div>` : ''}${i.approved_by ? `<div><dt>${i.state === 'live' && i.review_state ? 'Previous approval' : 'Approved by'}</dt><dd>${esc(i.approved_by)}${i.approved_at ? ' · ' + esc(when(i.approved_at)) : ''}</dd></div>` : ''}</dl>` : ''}${driveLink || reviewActions ? `<div class="as-review-actions" role="group" aria-label="Image review actions">${driveLink}${reviewActions}</div>` : ''}</div></article>`;
      }).join('')}</section>` : '';
    const sizes = [10, 20, 50];
    const sizeOptions = (sizes.includes(info.size) ? sizes : [...sizes, info.size]).map(n => `<option value="${n}"${n === info.size ? ' selected' : ''}${sizes.includes(n) ? '' : ' disabled'}>${n}</option>`).join('');
    const pagination = `<div class="as-pagination sr-pages" aria-label="Results pagination"><span role="status" aria-live="polite">${info.total ? `${(info.number - 1) * info.size + 1}–${Math.min(info.number * info.size, info.total)} of ${info.total}` : '0 results'} · Page ${info.number} of ${info.pages}</span><div class="sr-pages-controls"><label class="sr-page-size">Rows per page <select id="as-size" data-as-page-size data-ui="native" aria-label="Rows per page">${sizeOptions}</select></label><button class="btn s o" type="button" id="as-prev"${info.number <= 1 ? ' disabled' : ''}>Previous</button><button class="btn s o" type="button" id="as-next"${info.number >= info.pages ? ' disabled' : ''}>Next</button></div></div>`;
    shell(r, pagination + (content || '<p class="muted as-empty">No matching records in this workflow.</p>') + (info.pages > 1 ? pagination.replace('id="as-prev"', 'id="as-prev-bottom"').replace('id="as-next"', 'id="as-next-bottom"').replace('id="as-size"', 'id="as-size-bottom"') : ''), bulk);
    for (const [id, delta] of [['#as-prev', -1], ['#as-next', 1], ['#as-prev-bottom', -1], ['#as-next-bottom', 1]]) {
      $(id)?.addEventListener('click', () => { const next = info.number + delta; if (next >= 1 && next <= info.pages) { page = next; loadPage(); } });
    }
    for (const id of ['#as-size', '#as-size-bottom']) {
      $(id)?.addEventListener('change', e => {
        const size = Number(e.target.value);
        if (!sizes.includes(size) || size === pageSize) return;
        pageSize = size; page = 1; loadPage();
      });
    }
    $('#view').querySelectorAll('[data-as-photo]').forEach(b => b.addEventListener('click', () => photoModal(b)));
    $('#view').querySelectorAll('[data-as-review]').forEach(b => b.addEventListener('click', async () => { view = 'accept'; filter = 'all'; find = b.dataset.asReview; page = 1; await loadPage(); }));
    if (canAct) {
      $('#view').querySelectorAll('button[data-as]').forEach(b => b.addEventListener('click', () => {
        const k = b.dataset.as, sku = b.dataset.sku;
        if (k === 'reject' && !confirm(`Reject the photo of ${sku}? This withdraws approval for this photo; publishing applies the change.`)) return;
        if (k === 'accept' && !confirm(`Accept the uploaded replacement for ${sku}? It still needs processing and your separate approval.`)) return;
        if (k === 'reject_replacement' && !confirm(`Reject only the uploaded replacement for ${sku}? The current photo and its approval stay unchanged. Upload a corrected image with different content to submit another replacement.`)) return;
        send(k === 'reject' ? { type: 'reject', sku } : { type: k, sku, fp: b.dataset.fp }, k === 'approve' ? `Approval of ${sku} sent to the photo worker.` : k === 'accept' ? `Replacement for ${sku} sent to the photo worker.` : k === 'reject_replacement' ? `Replacement rejection for ${sku} sent to the photo worker. The current photo stays unchanged.` : `Rejection of ${sku} sent to the photo worker.`);
      }));
      const bulk = (list, flagged) => {
        const items = list.map(i => ({ sku: i.sku, fp: i.approve_fp })), nf = list.filter(i => i.flags.length).length;
        if (!items.length) return;
        const msg = nf ? `Approve ${items.length} photos shown on this page?\n\n${nf} of them carry flags (for example "confirm source rights" or low resolution). Press OK only if you have reviewed them and the company may use these photos.` : `Approve ${items.length} photos shown on this page? Review them first (open the previews).`;
        if (confirm(msg)) send({ type: 'approve_reviewed', items, ...(flagged && nf ? { flagged_ok: true } : {}) }, `Approval of ${items.length} photos sent to the photo worker.`);
      };
      const all = $('#as-all'); if (all) all.addEventListener('click', () => bulk(todo, true));
      const cl = $('#as-clean'); if (cl) cl.addEventListener('click', () => bulk(clean, false));
      $('#as-pub')?.addEventListener('click', () => { if (confirm('Publish a new release with every approved photo? Customers see the change within a minute.')) send({ type: 'publish' }, 'Publish request sent to the photo worker.'); });
    }
    renderedKey = JSON.stringify([kind, selected, page, pageSize, find, filter]); renderedData = signature;
    schedulePoll(r, version);
  }
  VIEWS.assets = () => {
    const oldSection = section, oldView = view, requested = SRTSPageRoutes.section(), workflow = SRTSPageRoutes.workflow();
    section = requested === 'service' ? 'service' : 'product';
    view = Object.hasOwn(WORKFLOWS, workflow) ? workflow : 'accept';
    if (section !== oldSection || view !== oldView) { find = ''; filter = 'all'; page = 1; summary = null; }
    return loadPage();
  };
})();
