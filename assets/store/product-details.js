/* Product details: reuse the existing dialog, product photo, quote action and brand tokens.
   Fetch only the selected product; stale requests cannot update a different dialog. */
(function () {
  'use strict';
  const labels = { pdf: 'Manufacturer PDF', datasheet: 'Online datasheet', specifications: 'Technical specifications', downloads: 'Document downloads' };
  const docLink = (d, esc) => {
    if (!d || !Object.hasOwn(labels, d.kind)) return '';
    try {
      const url = new URL(d.url);
      if (url.protocol !== 'https:' || url.username || url.password) return '';
      return `<li><a href="${esc(url.href)}" target="_blank" rel="noopener noreferrer">${esc(d.title)}</a><small>${labels[d.kind]}</small></li>`;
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
  function renderTechnical(region, row, x, esc) {
    const t = row?.technical;
    const docs = [
      ...(row?.has_datasheet ? [`<li><a href="/api/v1/catalogue/${encodeURIComponent(x.id)}/datasheet">Attached datasheet</a><small>PDF · supplied by Sri Ranga Tech Emarket</small></li>`] : []),
      ...(Array.isArray(t?.documents) ? t.documents.map(d => docLink(d, esc)).filter(Boolean) : []),
    ];
    const facts = Array.isArray(t?.specifications) ? t.specifications.filter(f => f && typeof f.label === 'string' && typeof f.value === 'string') : [];
    const groups = new Map();
    for (const fact of facts) {
      const name = typeof fact.group === 'string' ? fact.group : 'Other specifications';
      if (!groups.has(name)) groups.set(name, []);
      groups.get(name).push(fact);
    }
    region.innerHTML = `<section class="pd-section" aria-labelledby="pd-spec-title"><h3 id="pd-spec-title">Technical specifications</h3>
      ${facts.length ? `<p class="note">Manufacturer documentation reviewed ${esc(t.reviewedOn)}. Performance figures depend on test conditions and configuration.</p>${[...groups].map(([heading, items]) => `<h4 class="pd-group">${esc(heading)}</h4><dl class="pd-metrics">${items.map(f => `<div><dt>${esc(f.label)}</dt><dd>${esc(f.value)}</dd></div>`).join('')}</dl>`).join('')}` : '<p class="note">Detailed manufacturer specifications are not available here. Request confirmation with your quotation.</p>'}</section>
      <section class="pd-section" aria-labelledby="pd-doc-title"><h3 id="pd-doc-title">Manufacturer documentation</h3>${docs.length ? `<ul class="pd-docs">${docs.join('')}</ul>` : '<p class="note">Request the datasheet with your quotation.</p>'}</section>
      ${Array.isArray(t?.checklist) && t.checklist.length ? `<details class="pd-section pd-check" open><summary>Confirm before ordering</summary><p class="note">Verify the exact revision, region, software and support entitlement. Unlisted measurements are not verified.</p><ul>${t.checklist.map(v => `<li>${esc(v)}</li>`).join('')}</ul></details>` : ''}`;
  }
  function open(dialog, x, related, { photo, esc, inr }) {
    const sku = encodeURIComponent(x.id);
    const identity = { id: x.id, br: x.br, m: x.m, sec: x.sec };
    const commercial = [['Brand', x.br], ['Model', x.m], ['SKU', x.id], ['Category', x.sec], ['Price basis', x.p ? x.pb : 'Request a quote'], ['HSN / GST', x.hsn + ' · GST ' + Math.round(x.gst * 100) + '%'], ['Minimum order', (x.mq || 1) + ' unit(s)'], ['Availability', x.av || 'On request'], ['Warranty', x.w || 'On request']];
    dialog.classList.add('product-detail-dialog');
    dialog.innerHTML = `<div class="pd-top"><span class="kicker">${esc(x.sec)}</span><button type="button" class="btn s o" data-close aria-label="Close product details">Close</button></div>
    <div class="pd pd-hero"><div class="pd-vis">${photo(x)}</div><div class="pd-main"><p class="kicker">${esc(x.br)} · ${esc(x.m)}</p><h3 id="dlgt">${esc(x.n)}</h3><p class="pd-d">${esc(x.d)}</p><div class="pd-price">${x.p ? `<span class="price">${inr(x.p)}</span><small>Indicative price, confirmed on your quotation</small>` : '<span class="q">Request a quote</span>'}</div><div class="actions"><button class="btn" data-add="${esc(x.id)}">Add to quote</button><a class="btn o" href="/products/${sku}">Full page</a></div></div></div>
    <nav class="pd-jump" aria-label="Product information"><button type="button" class="btn s o" data-pd-jump="pd-technical">Specifications &amp; documents</button><button type="button" class="btn s o" data-pd-jump="pd-commercial">Commercial details</button></nav>
    <div class="pd-technical" id="pd-technical" aria-live="polite"><p class="note" role="status">Loading manufacturer specifications…</p></div>
    <section class="pd-section" id="pd-commercial" aria-labelledby="pd-commercial-title"><h3 id="pd-commercial-title">Commercial details</h3><dl class="pd-metrics pd-commercial">${commercial.map(([k,v])=>`<div><dt>${esc(k)}</dt><dd>${esc(v || 'On request')}</dd></div>`).join('')}</dl><p class="note">Installation options are available on request.</p></section>
    ${related.length ? `<section class="pd-section"><h3>Related products</h3><ul class="rel">${related.map(r => `<li><button class="btn s o" data-det="${esc(r.id)}">${esc(r.n)}</button></li>`).join('')}</ul></section>` : ''}`;
    const region = dialog.querySelector('.pd-technical');
    dialog.querySelectorAll('[data-pd-jump]').forEach(button => button.addEventListener('click', () => {
      dialog.querySelector('#' + button.dataset.pdJump)?.scrollIntoView?.({ block: 'start' });
    }));
    if (!dialog.open) dialog.showModal();
    else dialog.querySelector('[data-close]').focus();
    dialog.scrollTop = 0;
    const current = () => region.isConnected && dialog.contains(region) && dialog.open;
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
        shownTechnical = technical; shownAttachment = hasDatasheet;
        renderTechnical(region, { technical, has_datasheet: hasDatasheet }, identity, esc);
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
  window.SRProductDetails = Object.freeze({ open });
})();
