/* Product details: reuse the existing dialog, product photo, quote action and brand tokens.
   Fetch only the selected product; stale requests cannot update a different dialog. */
(function () {
  'use strict';
  const labels = { pdf: 'Manufacturer PDF', datasheet: 'Online datasheet', specifications: 'Technical specifications', downloads: 'Document downloads' };
  const docLink = (d, esc) => {
    if (!d || typeof d.title !== 'string' || !Object.hasOwn(labels, d.kind)) return '';
    try {
      const url = new URL(d.url);
      if (url.protocol !== 'https:' || url.username || url.password) return '';
      return `<li><small>${labels[d.kind]}</small><a href="${esc(url.href)}" target="_blank" rel="noopener noreferrer">${esc(d.title)} <span aria-hidden="true">↗</span></a></li>`;
    } catch { return ''; }
  };
  const snapshots = new Map();
  const matches = (row, x) => row && row.kind === 'product' && row.sku === x.id && row.brand === x.br && row.model === x.m && row.section === x.sec;
  const shardFor = sku => [...sku].reduce((sum, c) => sum + c.charCodeAt(0), 0) % 4;
  async function staticTechnical(x) {
    const shard = shardFor(x.id);
    if (!snapshots.has(shard)) {
      const version = document.querySelector('meta[name="emarket-build"]')?.content || '';
      const url = '/assets/store/product-specifications-' + shard + '.json' + (/^[0-9a-f]{10}$/.test(version) ? '?v=' + version : '');
      // Failed fetches are evicted, allowing a future product open to retry.
      const loading = Promise.resolve().then(async () => {
        const r = await fetch(url, { headers: { accept: 'application/json' } });
        if (!r.ok) throw Error('snapshot unavailable');
        const j = await r.json();
        if (j?.schema !== 1 || !j.products || typeof j.products !== 'object') throw Error('invalid snapshot');
        return j.products;
      }).catch(e => { snapshots.delete(shard); throw e; });
      snapshots.set(shard, loading);
    }
    const records = await snapshots.get(shard);
    const record = Object.hasOwn(records, x.id) ? records[x.id] : null;
    const row = record ? { ...record, kind: 'product', sku: x.id } : null;
    return matches(row, x) ? row : null;
  }
  const tabs = [['overview', 'Overview'], ['technical', 'Specifications'], ['documents', 'Documents'], ['commercial', 'Ordering']];
  const factsOf = t => Array.isArray(t?.specifications) ? t.specifications.filter(f => f && typeof f.label === 'string' && typeof f.value === 'string') : [];
  const groupOf = f => typeof f.group === 'string' ? f.group : 'Other specifications';
  const metrics = (facts, esc) => `<dl class="pd-metrics">${facts.map(f => `<div><dt>${esc(f.label)}</dt><dd>${esc(f.value)}</dd></div>`).join('')}</dl>`;
  function quickFacts(facts) {
    // Prioritise useful model-specific capabilities, distributing across groups.
    const important = /wi-fi|wireless standard|throughput|switching capacity|forwarding rate|port|power over ethernet|poe|speed|radio|interface|vpn|capacity|performance/i;
    const ranked = [...facts.filter(f => important.test(f.label)), ...facts.filter(f => !important.test(f.label))];
    const chosen = [], seen = new Set();
    for (const fact of ranked) {
      if (!seen.has(groupOf(fact))) { chosen.push(fact); seen.add(groupOf(fact)); }
      if (chosen.length === 4) return chosen;
    }
    for (const fact of ranked) {
      if (!chosen.includes(fact)) chosen.push(fact);
      if (chosen.length === 4) break;
    }
    return chosen;
  }
  function open(dialog, x, related, { photo, esc, inr }) {
    const sku = encodeURIComponent(x.id);
    const identity = { id: x.id, br: x.br, m: x.m, sec: x.sec };
    const commercial = [['Brand', x.br], ['Model', x.m], ['SKU', x.id], ['Category', x.sec], ['Price basis', x.p ? x.pb : 'Request a quote'], ['HSN / GST', x.hsn + ' · GST ' + Math.round(x.gst * 100) + '%'], ['Minimum order', (x.mq || 1) + ' unit(s)'], ['Availability', x.av || 'On request'], ['Warranty', x.w || 'On request']];
    const panel = (name, content) => `<section class="pd-panel" role="tabpanel" tabindex="0" id="pd-${name}" aria-labelledby="pd-tab-${name}"${name === 'overview' ? '' : ' hidden'}>${content}</section>`;
    dialog.classList.add('product-detail-dialog');
    dialog.innerHTML = `<header class="pd-header"><div class="pd-heading"><p class="kicker">${esc(x.sec)}</p><h3 id="dlgt">${esc(x.n)}</h3><p class="pd-identity">${esc(x.br)} · ${esc(x.m)} <span>· ${esc(x.id)}</span></p></div><button type="button" class="pd-close" data-close aria-label="Close product details" title="Close"><span aria-hidden="true">×</span></button></header>
    <div class="pd-navigation"><div class="subtabs pd-tabs" role="tablist" aria-label="Product information">${tabs.map(([name, label], i) => `<button type="button" role="tab" id="pd-tab-${name}" aria-controls="pd-${name}" aria-selected="${i === 0}" tabindex="${i === 0 ? 0 : -1}"${name === 'technical' ? ' aria-label="Specifications"' : ''}>${name === 'technical' ? '<span class="pd-tab-long">Specifications</span><span class="pd-tab-short" aria-hidden="true">Specs</span>' : label}</button>`).join('')}</div></div>
    <div class="pd-body">
      ${panel('overview', `<div class="pd-overview-hero"><div class="pd-vis">${photo(x)}</div><div class="pd-intro"><h4>Product overview</h4><p>${esc(x.d)}</p></div></div><section class="pd-section pd-key"><div class="pd-section-head"><h4>Key specifications</h4><button type="button" class="btn s o" data-pd-select="technical">View all specs <span aria-hidden="true">→</span></button></div><div class="pd-preview" aria-live="polite"><p class="note" role="status">Loading manufacturer specifications…</p></div></section>${related.length ? `<section class="pd-section"><h4>Related products</h4><ul class="rel">${related.map(r => `<li><button type="button" class="btn s o" data-det="${esc(r.id)}">${esc(r.n)}</button></li>`).join('')}</ul></section>` : ''}`)}
      ${panel('technical', `<section class="pd-section pd-specs"><div class="pd-section-head"><h4>Technical specifications</h4><span class="pd-spec-count" role="status"></span></div><p class="pd-review note" aria-live="polite">Loading manufacturer specifications…</p><div class="pd-search" hidden><label for="pd-spec-search">Find a specification</label><input id="pd-spec-search" type="search" placeholder="Search by name or value" autocomplete="off"></div><div class="pd-spec-results"></div></section>`)}
      ${panel('documents', `<section class="pd-section"><h4>Manufacturer documentation</h4><div class="pd-doc-list" aria-live="polite"><p class="note" role="status">Loading documentation…</p></div></section>`)}
      ${panel('commercial', `<section class="pd-section"><h4>Commercial details</h4><dl class="pd-metrics pd-commercial">${commercial.map(([k,v])=>`<div><dt>${esc(k)}</dt><dd>${esc(v || 'On request')}</dd></div>`).join('')}</dl><p class="note">Installation options are available on request.</p></section><div class="pd-confirm" aria-live="polite"></div>`)}
    </div>
    <footer class="pd-footer"><div class="pd-price">${x.p ? `<span class="price">${inr(x.p)}</span><small>Indicative price, confirmed on your quotation</small>` : '<span class="q">Request a quote</span><small>Price and delivery confirmed on quotation</small>'}</div><div class="pd-actions"><button type="button" class="btn" data-add="${esc(x.id)}">Add to quote</button><a class="btn o" href="/products/${sku}">Full page <span aria-hidden="true">↗</span></a></div></footer>`;
    const body = dialog.querySelector('.pd-body');
    const nav = dialog.querySelector('.pd-tabs');
    const buttons = [...nav.querySelectorAll('[role=tab]')];
    function select(name, focus = false) {
      for (const button of buttons) {
        const active = button.id === 'pd-tab-' + name;
        button.setAttribute('aria-selected', String(active)); button.tabIndex = active ? 0 : -1;
        body.querySelector('#' + button.getAttribute('aria-controls')).hidden = !active;
        if (active && focus) button.focus();
      }
      body.scrollTop = 0;
    }
    nav.addEventListener('click', e => {
      const button = e.target.closest('[role=tab]');
      if (button) select(button.id.slice(7));
    });
    nav.addEventListener('keydown', e => {
      const i = buttons.indexOf(e.target.closest('[role=tab]'));
      if (i < 0) return;
      const next = { ArrowLeft: (i + buttons.length - 1) % buttons.length, ArrowRight: (i + 1) % buttons.length, Home: 0, End: buttons.length - 1 }[e.key];
      if (next === undefined) return;
      e.preventDefault(); select(buttons[next].id.slice(7), true);
    });
    body.querySelectorAll('[data-pd-select]').forEach(b => b.addEventListener('click', () => select(b.dataset.pdSelect, true)));
    const preview = body.querySelector('.pd-preview'), review = body.querySelector('.pd-review'), results = body.querySelector('.pd-spec-results');
    const search = body.querySelector('#pd-spec-search'), count = body.querySelector('.pd-spec-count');
    const docList = body.querySelector('.pd-doc-list'), confirm = body.querySelector('.pd-confirm');
    let facts = [];
    function renderFacts() {
      const query = search.value.trim().toLowerCase();
      const filtered = facts.filter(f => [f.label, f.value, groupOf(f)].join(' ').toLowerCase().includes(query));
      const groups = new Map();
      for (const fact of filtered) {
        const name = groupOf(fact);
        if (!groups.has(name)) groups.set(name, []);
        groups.get(name).push(fact);
      }
      count.textContent = facts.length ? `${filtered.length} of ${facts.length} specifications` : '';
      results.innerHTML = [...groups].map(([heading, items]) => `<section class="pd-spec-group"><h5 class="pd-group">${esc(heading)}</h5>${metrics(items, esc)}</section>`).join('') || (facts.length ? '<p class="note">No matching specifications. Try another search.</p>' : '');
    }
    search.addEventListener('input', renderFacts);
    function renderTechnical(t) {
      facts = factsOf(t);
      preview.innerHTML = facts.length ? metrics(quickFacts(facts), esc) : '<p class="note">Detailed manufacturer specifications are not available here. Request confirmation with your quotation.</p>';
      review.textContent = facts.length ? (t.reviewedOn ? 'Manufacturer documentation reviewed ' + t.reviewedOn + '. ' : '') + 'Performance figures depend on test conditions and configuration.' : 'Detailed manufacturer specifications are not available here. Request confirmation with your quotation.';
      search.parentElement.hidden = !facts.length;
      renderFacts();
      confirm.innerHTML = Array.isArray(t?.checklist) && t.checklist.length ? `<section class="pd-section pd-check"><h4>Confirm before ordering</h4><p class="note">Verify the exact revision, region, software and support entitlement. Unlisted measurements are not verified.</p><ul>${t.checklist.map(v => `<li>${esc(v)}</li>`).join('')}</ul></section>` : '';
    }
    function renderDocuments(t, hasDatasheet) {
      const docs = [
        ...(hasDatasheet ? [`<li><small>PDF · supplied by Sri Ranga Tech Emarket</small><a href="/api/v1/catalogue/${sku}/datasheet">Attached datasheet</a></li>`] : []),
        ...(Array.isArray(t?.documents) ? t.documents.map(d => docLink(d, esc)).filter(Boolean) : []),
      ];
      const href = docList.contains(document.activeElement) ? document.activeElement.getAttribute('href') : null;
      docList.innerHTML = docs.length ? `<ul class="pd-docs">${docs.join('')}</ul>` : '<p class="note">Request the datasheet with your quotation.</p>';
      if (href) [...docList.querySelectorAll('a')].find(a => a.getAttribute('href') === href)?.focus();
    }
    if (!dialog.open) dialog.showModal();
    dialog.querySelector('[data-close]').focus();
    dialog.scrollTop = 0;
    const current = () => body.isConnected && dialog.contains(body) && dialog.open;
    // Load curated specs independently of the live commercial record. A stale/missing
    // database SKU, rate limit or API outage cannot erase an exact-model snapshot.
    // The live endpoint supplies a confirmed attachment and fallback
    // technical data, and an explicit live identity mismatch must never show old facts.
    let staticRow = null, liveRow = null, staticDone = false, liveDone = false, identityChanged = false, shownTechnical, shownAttachment;
    const paint = () => {
      if (!current()) return;
      const technical = identityChanged ? null : staticRow?.technical || liveRow?.technical;
      const hasDatasheet = !identityChanged && liveRow?.has_datasheet === true;
      if (technical || hasDatasheet || identityChanged || (staticDone && liveDone)) {
        if (shownTechnical === technical && shownAttachment === hasDatasheet) return;
        if (shownTechnical !== technical || shownAttachment === undefined) renderTechnical(technical);
        renderDocuments(technical, hasDatasheet);
        shownTechnical = technical; shownAttachment = hasDatasheet;
      }
    };
    staticTechnical(identity).then(row => { staticRow = row; }).catch(() => {}).finally(() => { staticDone = true; paint(); });
    Promise.resolve().then(async () => {
      const response = await fetch('/api/v1/catalogue/' + sku, { headers: { accept: 'application/json' } });
      if (!response.ok) return;
      const row = await response.json();
      if (!matches(row, identity)) { identityChanged = true; return; }
      liveRow = row;
    }).catch(() => {}).finally(() => { liveDone = true; paint(); });

  }
  async function comparisonTechnical(x) {
    let cached = null, live = null, identityChanged = false;
    await Promise.all([staticTechnical(x).then(r => { cached = r; }).catch(() => {}), Promise.resolve().then(async () => {
      const r = await fetch('/api/v1/catalogue/' + encodeURIComponent(x.id), { headers: { accept: 'application/json' } });
      if (!r.ok) return;
      const row = await r.json(); if (!matches(row, x)) identityChanged = true; else live = row;
    }).catch(() => {})]);
    return identityChanged ? null : cached?.technical || live?.technical || null;
  }
  window.SRProductDetails = Object.freeze({ open, comparisonTechnical });
})();

/* Storefront card galleries consume only approved manifest entries, never Drive candidates.
   The first photo remains the existing responsive/lazy image; other views load on demand. */
(function () {
  'use strict';
  const sets = new Map(), states = new WeakMap();
  const valid = entry => Array.isArray(entry) && /^[\w.-]+\.(avif|webp|png|jpg)$/.test(entry[0]) &&
    Number.isInteger(entry[1]) && entry[1] > 0 && Number.isInteger(entry[2]) && entry[2] > 0 &&
    /^[a-f0-9]{8}$/.test(entry[3]);
  const button = (step, label, mark) => `<button type="button" class="pc-gallery-arrow" data-gallery-step="${step}" aria-label="${label}"><span aria-hidden="true">${mark}</span></button>`;
  window.SRTSCardGallery = { markup(html, product, manifest, sizes, base, local, esc, {previewOnly=false}={}) {
    const primary = manifest[product.id];
    if (!valid(primary)) return html;
    const entries = [primary], ids = [product.id], used = new Set([primary[0]]);
    for (let n = 2; n <= 6; n++) {
      const id = product.id + '.g' + n, entry = manifest[id];
      if (!valid(entry) || used.has(entry[0])) continue;
      used.add(entry[0]); entries.push(entry); ids.push(id);
    }
    sets.set(product.id, { entries, ids, sizes, base, local, name: product.n, service: product.id.startsWith('SV-') });
    const zoomable = html.replace('<img class="pc-photo"', '<img role="button" tabindex="0" data-photo-zoom aria-label="Enlarge image" class="pc-photo"');
    const group = zoomable.replace('class="pc-img', 'role="group" aria-label="' + esc(product.n + (product.id.startsWith('SV-')?' service images':' product photos')) + '" data-card-gallery="' + esc(product.id) + '" class="pc-img pc-gallery');
    if (previewOnly) return group.replace('pc-img pc-gallery','pc-img pc-gallery pc-gallery-preview').replace(/<\/div>$/, '<span class="pc-gallery-preview-hint" aria-hidden="true">View</span></div>');
    return entries.length < 2 ? group : group.replace(/<\/div>$/, button(-1, product.id.startsWith('SV-')?'Previous service image':'Previous product photo', '‹') + button(1, product.id.startsWith('SV-')?'Next service image':'Next product photo', '›') +
        '<span class="pc-gallery-count" aria-live="polite" aria-atomic="true">1 / ' + entries.length + '</span></div>');
  } };
  function state(box) {
    if (!states.has(box)) {
      const set = sets.get(box.dataset.cardGallery);
      if (!set) return null;
      states.set(box, { ...set, index: 0, failed: new Set(), touch: null });
    }
    return states.get(box);
  }
  function refresh(box, s) {
    const available = s.entries.map((_, i) => i).filter(i => !s.failed.has(i));
    const count = box.querySelector('.pc-gallery-count');
    if (count) { count.textContent = (available.indexOf(s.index) + 1) + ' / ' + available.length; count.hidden = available.length < 2; }
    box.querySelectorAll('[data-gallery-step]').forEach(b => { b.hidden = available.length < 2; });
  }
  function show(box, s, index) {
    const img = box.querySelector('.pc-photo'), entry = s.entries[index];
    if (!img || !entry) return;
    s.index = index;
    img.removeAttribute('srcset'); img.removeAttribute('sizes'); delete img.dataset.fb;
    img.width = entry[1]; img.height = entry[2];
    img.alt = s.name + (s.service ? ' illustrative service image ' : ' product photo ') + (index + 1);
    img.src = s.base + entry[0] + '?v=' + entry[3];
    if (Array.isArray(s.sizes[s.ids[index]]) && s.sizes[s.ids[index]].length) {
      img.srcset = s.sizes[s.ids[index]].map(r => s.base + r[1] + ' ' + r[0] + 'w').join(',');
      img.sizes = '(max-width:40rem) 46vw,18rem';
    }
    refresh(box, s);
  }
  function step(box, direction) {
    const s = state(box); if (!s) return;
    const available = s.entries.map((_, i) => i).filter(i => !s.failed.has(i));
    if (available.length < 2) return;
    const next = (available.indexOf(s.index) + direction + available.length) % available.length;
    show(box, s, available[next]);
  }

  // Only approved gallery entries are available in the viewer; never expose candidates.
  let viewer, opener, active;
  function renderViewer() {
    if (!active) return;
    const {s,index} = active, entry=s.entries[index], img=viewer.querySelector('img');
    const sizes=(Array.isArray(s.sizes[s.ids[index]]) ? s.sizes[s.ids[index]] : []).filter(r=>Array.isArray(r)&&Number.isInteger(r[0])&&/^[\w.-]+\.(avif|webp|png|jpg)$/.test(r[1])).sort((a,b)=>b[0]-a[0]);
    const file=sizes[0]?.[1] || entry[0];
    viewer.querySelector('h3').textContent=s.name;
    const available=s.entries.map((_,i)=>i).filter(i=>!s.failed.has(i));
    viewer.querySelector('.sr-viewer-count').textContent=(available.indexOf(index)+1)+' / '+available.length;
    viewer.querySelectorAll('[data-viewer-step]').forEach(b=>{b.hidden=available.length<2;});
    const msg=viewer.querySelector('.sr-viewer-error'); msg.hidden=true; img.hidden=false;
    img.alt=s.name+(s.service?' illustrative service image ':' product photo ')+(index+1);
    let attempts=0;
    img.onerror=()=>{ if(attempts++===0 && (s.base!==s.local || file!==entry[0])) img.src=s.local+entry[0]+'?v='+entry[3]; else {img.hidden=true;msg.hidden=false;} };
    img.src=s.base+file+'?v='+entry[3];
  }
  function viewerStep(direction) {
    if(!active)return;
    const {s,index}=active, available=s.entries.map((_,i)=>i).filter(i=>!s.failed.has(i));
    if(available.length<2)return;
    active.index=available[(available.indexOf(index)+direction+available.length)%available.length];renderViewer();
  }
  function zoom(img) {
    const box=img.closest('[data-card-gallery]'), s=box&&state(box);
    if(!s || s.failed.has(s.index) || Date.now()-(s.lastSwipe||0)<350)return;
    if(!viewer){
      viewer=document.createElement('dialog'); viewer.className='sr-photo-viewer'; viewer.setAttribute('aria-labelledby','sr-viewer-title');
      viewer.innerHTML='<header><div><h3 id="sr-viewer-title"></h3><span class="sr-viewer-count" aria-live="polite"></span></div><button type="button" class="btn s o" data-viewer-close aria-label="Close image viewer">Close ×</button></header><div class="sr-viewer-stage"><img alt=""><p class="sr-viewer-error" hidden>Image unavailable.</p><button type="button" class="pc-gallery-arrow" data-gallery-step="-1" data-viewer-step="-1" aria-label="Previous image">‹</button><button type="button" class="pc-gallery-arrow" data-gallery-step="1" data-viewer-step="1" aria-label="Next image">›</button></div>';
      document.body.append(viewer);
      viewer.querySelector('[data-viewer-close]').addEventListener('click',()=>viewer.close());
      viewer.querySelectorAll('[data-viewer-step]').forEach(b=>b.addEventListener('click',()=>viewerStep(Number(b.dataset.viewerStep))));
      viewer.addEventListener('click',e=>{if(e.target===viewer)viewer.close();});
      viewer.addEventListener('keydown',e=>{if(['ArrowLeft','ArrowRight'].includes(e.key)){e.preventDefault();viewerStep(e.key==='ArrowLeft'?-1:1);}});
      viewer.addEventListener('close',()=>{viewer.querySelector('img').removeAttribute('src');active=null;if(opener?.isConnected)opener.focus();});
    }
    opener=img;active={s,index:s.index};renderViewer();if(!viewer.open)viewer.showModal();viewer.querySelector('[data-viewer-close]').focus();
  }
  document.addEventListener('click', e => {
    const img = e.target.closest?.('[data-photo-zoom]'); if (img) { e.preventDefault(); zoom(img); return; }
    const b = e.target.closest?.('[data-gallery-step]'); if (!b) return;
    const box = b.closest('[data-card-gallery]'); if (!box) return;
    e.preventDefault(); step(box, Number(b.dataset.galleryStep));
  });
  document.addEventListener('keydown', e => {
    const img = e.target.closest?.('[data-photo-zoom]'); if (img && ['Enter',' '].includes(e.key)) { e.preventDefault(); zoom(img); return; }
    const box = e.target.closest?.('[data-card-gallery]');
    if (!box || box.classList.contains('pc-gallery-preview') || !['ArrowLeft', 'ArrowRight'].includes(e.key) || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    e.preventDefault(); step(box, e.key === 'ArrowLeft' ? -1 : 1);
  });
  document.addEventListener('touchstart', e => {
    const box = e.target.closest?.('[data-card-gallery]'); if (!box || box.classList.contains('pc-gallery-preview')) return;
    const s = state(box); if (!s) return;
    s.touch = e.touches.length === 1 && !e.target.closest('button') ? { x: e.touches[0].clientX, y: e.touches[0].clientY } : null;
  }, { passive: true });
  document.addEventListener('touchend', e => {
    const box = e.target.closest?.('[data-card-gallery]'); if (!box) return;
    const s = state(box); if (!s?.touch) return;
    const start = s.touch; s.touch = null;
    if (e.touches.length || !e.changedTouches.length) return;
    const dx = e.changedTouches[0].clientX - start.x, dy = e.changedTouches[0].clientY - start.y;
    if (Math.abs(dx) >= 45 && Math.abs(dx) > 1.5 * Math.abs(dy)) { s.lastSwipe=Date.now(); step(box, dx < 0 ? 1 : -1); }
  }, { passive: true });
  document.addEventListener('touchcancel', e => {
    const box = e.target.closest?.('[data-card-gallery]'); if (box && states.has(box)) states.get(box).touch = null;
  }, { passive: true });
  document.addEventListener('error', e => {
    const img = e.target, box = img.closest?.('[data-card-gallery]');
    if (!box || !img.classList.contains('pc-photo')) return;
    const s = state(box); if (!s) return;
    e.stopImmediatePropagation(); // The existing primary-image handler continues to handle non-gallery images.
    if (s.base !== s.local && !img.dataset.fb) {
      img.dataset.fb = '1'; img.removeAttribute('srcset'); img.removeAttribute('sizes');
      img.src = s.local + s.entries[s.index][0] + '?v=' + s.entries[s.index][3]; return;
    }
    s.failed.add(s.index);
    if (s.failed.has(0)) {
      img.remove(); box.querySelectorAll('[data-gallery-step],.pc-gallery-count,.pc-gallery-preview-hint').forEach(el => { el.hidden = true; });
    } else show(box, s, 0);
  }, true);
}());
