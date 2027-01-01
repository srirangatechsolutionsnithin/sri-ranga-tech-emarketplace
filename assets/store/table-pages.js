/* One shared, CSP-safe paginator for data tables, not comparison matrices or
   editable forms. Existing row nodes stay intact (listeners, inputs, exports
   and calculations keep working); only the current page participates in layout.
   Large API lists use the same controls and fetch the requested page on demand. */
(() => {
  'use strict';
  const DEFAULT_SIZE = 10, PAGE_SIZES = [10, 20, 50], local = new WeakMap(), remembered = new Map(), remote = new Map(), owners = new WeakMap();
  const excluded = '[data-sr-no-page], [data-sr-server-page], #as-screen, .compare-table, .sp-data-pages, .pd-spec-group';
  const show = (bar, { number, size, total, count, has_next }) => {
    const first = count ? (number - 1) * size + 1 : 0, last = count ? first + count - 1 : 0;
    bar.querySelector('[role=status]').textContent = total != null ? (total ? first + '–' + last + ' of ' + total + ' · Page ' + number + ' of ' + Math.max(1, Math.ceil(total / size)) : '0 records') : (count ? first + '–' + last + ' · Page ' + number : 'No records · Page ' + number);
    bar.querySelector('[data-dir="-1"]').disabled = number <= 1;
    bar.querySelector('[data-dir="1"]').disabled = !has_next;
    bar.querySelector('[data-page-size]').value = String(size);
  };
  const controls = (onPage, onSize) => {
    const bar = document.createElement('nav');
    bar.className = 'sr-pages'; bar.setAttribute('aria-label', 'Table pagination');
    bar.innerHTML = '<span role="status" aria-live="polite" aria-atomic="true"></span><div class="sr-pages-controls"><label class="sr-page-size">Rows per page <select data-page-size data-ui="native" aria-label="Rows per page">' + PAGE_SIZES.map(n => '<option value="' + n + '">' + n + '</option>').join('') + '</select></label><button type="button" class="btn s o" data-dir="-1">‹ Previous</button><button type="button" class="btn s o" data-dir="1">Next ›</button></div>';
    bar.addEventListener('click', e => {
      const b = e.target.closest('button[data-dir]');
      if (b && !b.disabled) onPage(Number(b.dataset.dir));
    });
    bar.addEventListener('change', e => {
      if (e.target.matches('[data-page-size]') && PAGE_SIZES.includes(Number(e.target.value))) onSize(Number(e.target.value));
    });
    return bar;
  };
  // Page state survives routine list redraws but belongs to the same heading,
  // subtab and table schema. Dialogs start at the first page for each record.
  const keyFor = table => {
    const parent = table.closest('dialog');
    if (parent) return null;
    const scope = table.closest('#view,.view') || document.body;
    const active = scope.querySelector('[role=tab][aria-selected=true]');
    const heading = table.closest('.panel,section')?.querySelector('h2,h3,h4')?.textContent || scope.querySelector('h1,h2,h3')?.textContent || '';
    const heads = [...table.rows].find(row => [...row.cells].every(c => c.tagName === 'TH'))?.textContent || '';
    return [scope.id, heading.trim(), active?.textContent.trim() || '', heads.trim(), [...scope.querySelectorAll('table')].indexOf(table)].join('|');
  };
  const records = table => {
    if (table.closest(excluded) || table.closest('form') || table.querySelector('table,[rowspan]:not([rowspan="1"])')) return [];
    // Grouped specs, totals and matrices have semantic rows that must stay
    // together. Only structurally uniform records (including row actions) page.
    const all = [...table.rows], header = all.find(r => r.cells.length > 1 && [...r.cells].every(c => c.tagName === 'TH'));
    if (!header) return [];
    const rows = all.filter(r => r !== header && r.parentElement.tagName !== 'TFOOT' && r.cells.length);
    if (rows.some(r => r.cells.length !== header.cells.length || [...r.cells].some(c => c.tagName !== 'TD' || c.colSpan !== 1))) return [];
    return rows.filter(r => !r.hidden);
  };
  const apply = (table, state) => {
    const rows = records(table), total = rows.length, pages = Math.max(1, Math.ceil(total / state.size));
    state.number = Math.max(1, Math.min(state.number, pages));
    const start = (state.number - 1) * state.size;
    rows.forEach((row, i) => {
      row.classList.toggle('sr-page-hidden', i < start || i >= start + state.size);
      row.querySelectorAll('img:not([loading])').forEach(img => img.loading = 'lazy');
    });
    show(state.bar, { number: state.number, size: state.size, total, count: Math.min(state.size, total - start), has_next: state.number < pages });
    if (state.key) {
      if (remembered.size >= 200 && !remembered.has(state.key)) remembered.delete(remembered.keys().next().value);
      remembered.set(state.key, { number: state.number, size: state.size });
    }
  };
  const enhance = table => {
    const rows = records(table), old = local.get(table);
    if (!rows.length) {
      if (old) { table.querySelectorAll('.sr-page-hidden').forEach(r => r.classList.remove('sr-page-hidden')); old.bar.remove(); local.delete(table); }
      return;
    }
    if (old) {
      if (!old.bar.isConnected) table.after(old.bar);
      apply(table, old); return;
    }
    const key = keyFor(table), state = { number: 1, size: DEFAULT_SIZE, ...remembered.get(key), key, bar: null };
    state.bar = controls(delta => { state.number += delta; apply(table, state); },
      size => { state.size = size; state.number = 1; apply(table, state); });
    local.set(table, state); owners.set(state.bar, table); table.after(state.bar); apply(table, state);
  };
  // Optional, backwards-compatible API pagination. No speculative downloads.
  const pageUrl = (path, number, size) => path + (path.includes('?') ? '&' : '?') + 'page=' + number + '&page_size=' + size;
  const fetchPage = async (api, path, key = path) => {
    let state = remote.get(key);
    if (!state || state.path !== path) { state = { path, number: 1, size: state?.size ?? DEFAULT_SIZE }; remote.set(key, state); }
    const { number, size } = state;
    let result = await api('GET', pageUrl(path, number, size));
    // If records disappeared, try the preceding page; if that also vanished,
    // return to page one instead of issuing a request for each missing page.
    if (result.page_info && !result.items.length && number > 1) {
      state.number = number - 1;
      result = await api('GET', pageUrl(path, state.number, size));
      if (!result.items.length && state.number > 1) {
        state.number = 1;
        result = await api('GET', pageUrl(path, 1, size));
      }
    }
    return { ...result, srPageKey: key, srPagePath: path };
  };
  const bindPage = (table, result, refresh, canLeave = () => true) => {
    if (!table || !result?.page_info) return;
    const info = result.page_info, state = remote.get(result.srPageKey);
    if (!state || state.path !== result.srPagePath) return;
    table.dataset.srServerPage = '';
    // Rebinding the same table is safe (for example, a partial list refresh).
    local.get(table)?.bar.remove(); local.delete(table);
    table.querySelectorAll('.sr-page-hidden').forEach(r => r.classList.remove('sr-page-hidden'));
    if (table.nextElementSibling?.matches('.sr-pages')) table.nextElementSibling.remove();
    let busy = false;
    const change = async (number, size) => {
      const selector = bar.querySelector('[data-page-size]');
      if (busy || !canLeave()) { selector.value = String(info.size); return; }
      busy = true; state.number = number; state.size = size;
      bar.querySelectorAll('button,select').forEach(b => b.disabled = true);
      try { await refresh(); }
      catch {
        state.number = info.number; state.size = info.size;
        if (bar.isConnected) { show(bar, { ...info, count: result.items.length }); bar.querySelector('[role=status]').textContent = 'Could not load this page. Please try again.'; }
      }
      finally {
        busy = false;
        if (bar.isConnected) {
          selector.disabled = false;
          bar.querySelector('[data-dir="-1"]').disabled = info.number <= 1;
          bar.querySelector('[data-dir="1"]').disabled = !info.has_next;
        }
      }
    };
    const bar = controls(delta => change(Math.max(1, info.number + delta), info.size),
      size => { if (size !== info.size) void change(1, size); });
    owners.set(bar, table); table.after(bar); show(bar, { ...info, count: result.items.length });
  };
  // A stacked record cell has one label and one value, even when the
  // value contains text, a status, secondary text, or interactive controls.
  // Moving existing nodes preserves handlers, values and delegated events.
  // Restore the original DOM when the table switches back to a wide layout.
  const compactRecords = window.matchMedia?.('(max-width: 700px), (pointer: coarse) and (max-width: 1023px)') || { matches: false };
  const alignRecordCells = table => {
    const stacked = compactRecords.matches && table.hasAttribute('data-stack') && !!table.closest('.tw');
    if (!stacked && !table.querySelector('.sr-cell-value')) return;
    for (const row of table.rows) {
      for (const cell of row.cells) {
        if (cell.tagName !== 'TD' || cell.colSpan !== 1 || cell.rowSpan !== 1) continue;
        const value = cell.querySelector(':scope > .sr-cell-value');
        const labelled = !!cell.dataset.label && !cell.classList.contains('act');
        if (!stacked || !labelled) {
          if (value) {
            const focus = value.contains(document.activeElement) ? document.activeElement : null;
            while (value.firstChild) cell.insertBefore(value.firstChild, value);
            value.remove(); focus?.focus({ preventScroll: true });
          }
          continue;
        }
        if (value) continue;
        const focus = cell.contains(document.activeElement) ? document.activeElement : null;
        const group = document.createElement('div');
        group.className = 'sr-cell-value';
        while (cell.firstChild) group.appendChild(cell.firstChild);
        cell.appendChild(group); focus?.focus({ preventScroll: true });
      }
    }
  };
  window.SRTSPages = { fetchPage, bindPage };
  let scheduled = false;
  const scan = () => {
    scheduled = false;
    // A table can be removed/replaced independently of its footer. Dispose of
    // detached owners without touching specialised controls (e.g. Photos).
    document.querySelectorAll('.sr-pages').forEach(bar => {
      const owner = owners.get(bar);
      if (owner && !owner.isConnected) bar.remove();
      else if (owner && owner.nextElementSibling !== bar) owner.after(bar);
    });
    document.querySelectorAll('table').forEach(table => { alignRecordCells(table); enhance(table); });
  };
  const schedule = () => {
    if (scheduled || !window.document?.body) return;
    scheduled = true;
    (window.requestAnimationFrame || (fn => setTimeout(fn, 0)))(scan);
  };
  const start = () => {
    if (document.body.classList.contains('pp-page')) return;
    new MutationObserver(changes => {
      if (!window.document?.body) return;
      // Ignore pagination's own text and controls; don't schedule an endless
      // scan when updating the live record count.
      if (changes.some(c => (c.type === 'attributes' && c.target.matches('tr,table,td')) || (!c.target.closest?.('.sr-pages') && [...c.addedNodes, ...c.removedNodes].some(n => n.nodeType === 1 && !n.matches('.sr-pages') && (n.matches('table,tr,tbody,thead,td,th') || n.querySelector('table')))))) schedule();
    }).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden', 'data-stack', 'data-label'] });
    compactRecords.addEventListener?.("change", schedule);
    schedule();
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true }); else start();
})();

/* Reference copying is independent of pagination. Only IDs that a view already
   displays (or explicitly supplies alongside its abbreviated display) are
   eligible. Never derive a full ID from an action URL, a hidden field, a token,
   a masked identifier, or a guessed prefix. */
(() => {
  'use strict';
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'}[c]));
  const html = (full, display = full, kind = 'reference') => {
    const value = String(full ?? '');
    if (!value.trim()) return esc(display);
    return `<button type="button" class="sr-ref" data-sr-ref="${esc(value)}" title="${esc(value)}" aria-label="Copy ${esc(kind)}: ${esc(value)}"><span>${esc(display)}</span></button>`;
  };
  window.SRTSRefs = { html };

  const button = (value, kind, iconOnly = false) => {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'sr-ref' + (iconOnly ? ' sr-ref-icon' : '');
    b.dataset.srRef = value; b.title = value; b.setAttribute('aria-label', 'Copy ' + kind + ': ' + value);
    if (!iconOnly) { const span = document.createElement('span'); span.textContent = value; b.append(span); }
    return b;
  };
  const feedback = new WeakMap();
  const tell = (source, ok, full) => {
    const scope = source.closest('dialog[open]') || document.body;
    const old = feedback.get(scope); if (old) { clearTimeout(old.timer); old.el.remove(); }
    const el = document.createElement('div'); el.className = 'sr-ref-feedback';
    const status = document.createElement('div'); status.setAttribute('role', 'status');
    status.textContent = ok ? 'Full reference copied to clipboard.' : 'Clipboard unavailable. Select and copy the full reference below.';
    el.append(status); scope.append(el);
    const entry = { el, timer: 0 }; feedback.set(scope, entry);
    if (ok) {
      const value = document.createElement('div'); value.className = 'sr-ref-value';
      value.textContent = full; el.append(value);
      entry.timer = setTimeout(() => el.remove(), 4200); return;
    }
    const field = document.createElement('input'); field.type = 'text'; field.value = full; field.readOnly = true;
    field.setAttribute('aria-label', 'Full reference to copy'); el.append(field);
    const close = document.createElement('button'); close.type = 'button'; close.className = 'btn s o'; close.textContent = 'Close';
    close.addEventListener('click', () => { el.remove(); if (source.isConnected) source.focus({ preventScroll: true }); });
    el.append(close); field.focus({ preventScroll: true }); field.select();
  };
  const legacyCopy = (full, source) => {
    const input = document.createElement('textarea'); const focus = document.activeElement;
    input.className = 'sr-ref-clipboard'; input.readOnly = true; input.value = full;
    input.setAttribute('aria-label', 'Copy full reference');
    (source.closest('dialog[open]') || document.body).append(input);
    try { input.focus({ preventScroll: true }); input.select(); return document.execCommand?.('copy') === true; }
    catch { return false; }
    finally { input.remove(); if (focus?.isConnected) focus.focus({ preventScroll: true }); }
  };
  const copy = async (source, full) => {
    let ok = false;
    try { if (navigator.clipboard?.writeText) { await navigator.clipboard.writeText(full); ok = true; } } catch { /* use the local fallback */ }
    if (!ok) ok = legacyCopy(full, source);
    hidePreview(); if (source.isConnected) tell(source, ok, full);
  };
  // A select remains a select: the companion button copies exactly the selected
  // order's full value, never changes the selection or triggers a form action.
  const syncSelect = select => {
    const id = select.id; if (!id) return;
    for (const b of document.querySelectorAll('[data-sr-ref-select]')) {
      if (b.dataset.srRefSelect !== id) continue;
      b.disabled = !select.value; b.title = select.value || 'Select an order first';
      select.title = select.value || '';
    }
  };
  // The browser's title is retained, but a real visible preview also works
  // with keyboard focus and cannot be clipped by the table's scroll container.
  const refControl = el => el?.closest?.('button[data-sr-ref],button[data-sr-ref-select]');
  const fullRef = b => b.dataset.srRef ?? document.getElementById(b.dataset.srRefSelect)?.value;
  let preview = null;
  const hidePreview = () => { preview?.el.remove(); preview = null; };
  const showPreview = b => {
    if (!b || b.disabled) return;
    const full = fullRef(b); if (!full) return;
    if (preview?.button === b && preview.el.isConnected) return;
    hidePreview();
    const el = document.createElement('div'); el.className = 'sr-ref-preview';
    el.setAttribute('role', 'tooltip'); el.textContent = full;
    (b.closest('dialog[open]') || document.body).append(el);
    preview = { button: b, el };
  };
  document.addEventListener('pointerover', e => { if (e.pointerType !== 'touch') showPreview(refControl(e.target)); });
  document.addEventListener('pointerout', e => { if (preview && !preview.button.contains(e.relatedTarget)) hidePreview(); });
  document.addEventListener('focusin', e => showPreview(refControl(e.target)));
  document.addEventListener('focusout', e => { if (preview && !preview.button.contains(e.relatedTarget)) hidePreview(); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') hidePreview(); });
  // On a refresh/tab change the original control can be replaced without a
  // pointerout event. Never leave a previous record's preview on the new view.
  const clearRemovedPreview = () => { if (preview && !preview.button.isConnected) hidePreview(); };
  document.addEventListener('change', e => { if (e.target.matches('select[id]')) syncSelect(e.target); });
  document.addEventListener('click', e => {
    const b = refControl(e.target);
    if (!b || b.disabled) return;
    const full = fullRef(b);
    if (!full) return;
    hidePreview();
    // Prevent a clickable record/card, row action or form handler from also
    // running. Other controls continue to receive their original events.
    e.preventDefault(); e.stopPropagation(); void copy(b, full);
  }, true);

  // Full business references are often plain text in table cells, summaries,
  // comparison rows and product metadata. Enhance these visible text nodes,
  // not arbitrary application state, attributes, URLs, form values or messages.
  const candidates = '#view td, #view dd, #view h2, #view h3, #view h4, #view .hit, dialog td, dialog dd, dialog h2, dialog h3, dialog h4, dialog li, .pc-meta, .pd-identity, .qt-i, .as-sku, #view .nt p, .pp-page .facts dd, [data-sr-visible-ref]';
  const skip = 'button,a,input,textarea,select,option,label,form,script,style,svg,pre,[contenteditable], [role="button"], .sr-ref-feedback, .sr-ref-clipboard, .sr-ref-preview';
  const token = /\b(?:SRTS-[A-Za-z0-9]+(?:[-_.]+[A-Za-z0-9]+)+|SRE_REQ_[A-Za-z0-9]+(?:_[A-Za-z0-9]+)*|SV-[A-Za-z0-9]+(?:[-_.]+[A-Za-z0-9]+)+)\b/g;
  const fullLabel = /^(?:(?:order|invoice|credit note|against invoice|rfq|quotation|quote|request|ticket|requirement|tracking|supplier tracking|contract|amc|amc contract|receipt|goods receipt|lead|purchase order|po|supplier sku|sku|sku \/ item|serial|serial number|bank reference|payment reference|transaction|utr|reference|ref|number|id)(?: (?:id|no\.?|number|ref\.?|reference))?)$/i;
  const cleanLabel = value => String(value ?? '').replace(/\s+/g, ' ').trim();
  const labelOf = el => {
    if (el.hasAttribute('data-sr-visible-ref')) return el.dataset.srVisibleRef;
    if (el.matches('.as-sku')) return 'SKU';
    if (el.matches('dd')) return cleanLabel(el.previousElementSibling?.matches('dt') ? el.previousElementSibling.textContent : '');
    if (!el.matches('td')) return '';
    if (el.dataset.label) return cleanLabel(el.dataset.label);
    const row = el.parentElement, th = row?.querySelector('th[scope=row]');
    if (th) return cleanLabel(th.textContent);
    const head = [...(el.closest('table')?.rows || [])].find(r => [...r.cells].every(c => c.tagName === 'TH'));
    return cleanLabel(head?.cells[el.cellIndex]?.textContent);
  };
  const exact = (v, label) => {
    if (!fullLabel.test(label) || !/^[A-Za-z0-9][A-Za-z0-9._/-]{0,119}$/.test(v)) return false;
    // Do not claim that an eight-character order preview is a full ID.
    if (/^order(?: id| number)?$/i.test(label) && /^[0-9a-f]{8}$/i.test(v)) return false;
    return (/\d|[-_./]/.test(v) || (/sku/i.test(label) && /^[A-Z]{2,}$/.test(v))) && !/^(?:n\/a|not-added|not-recorded)$/i.test(v);
  };
  const enhance = el => {
    if (el.closest(skip)) return;
    const label = labelOf(el), kind = fullLabel.test(label) ? label : 'reference';
    // Existing document links must still open their original PDF/PO. Add a
    // separate copy affordance only for a displayed reference, never the href.
    if (fullLabel.test(label)) for (const link of el.querySelectorAll('a.btn:not([data-sr-copy-attached])')) {
      const value = link.textContent.trim();
      if (!exact(value, label)) continue;
      link.dataset.srCopyAttached = ''; link.after(button(value, kind, true));
    }
    const walker = document.createTreeWalker(el, 4 /* SHOW_TEXT */);
    const nodes = []; while (walker.nextNode()) nodes.push(walker.currentNode);
    for (const node of nodes) {
      if (!node.parentElement || node.parentElement.closest(skip)) continue;
      const text = node.nodeValue, value = text.trim();
      if (!value) continue;
      // Only standalone values in labelled cells qualify for non-standard
      // reference formats (tracking numbers, serials, UTRs and the like).
      const parent = node.parentElement;
      const standalone = parent === el || parent.classList.contains('sr-cell-value') || parent.matches('b,strong,code');
      let visibleSku = '';
      if (el.matches('.pc-meta') && node === el.lastChild) visibleSku = value;
      else if (el.matches('.pd-identity') && parent.matches('span')) visibleSku = value.replace(/^·\s*/, '');
      else if (el.matches('.qt-i') && parent.matches('small') && value.includes(' · HSN/SAC ')) visibleSku = value.split(' · HSN/SAC ')[0];
      const matches = visibleSku && exact(visibleSku, 'SKU')
        ? [{ index: text.indexOf(visibleSku), value: visibleSku }]
        : standalone && exact(value, label)
          ? [{ index: text.indexOf(value), value }]
          : [...text.matchAll(token)].map(m => ({ index: m.index, value: m[0] }));
      if (!matches.length) continue;
      const fragment = document.createDocumentFragment(); let start = 0;
      for (const m of matches) {
        fragment.append(document.createTextNode(text.slice(start, m.index)), button(m.value, kind));
        start = m.index + m.value.length;
      }
      fragment.append(document.createTextNode(text.slice(start))); node.replaceWith(fragment);
    }
  };
  let scheduled = false; const pending = new Set();
  const queue = node => {
    const el = node.nodeType === 1 ? node : node.parentElement;
    if (!el || el.closest(skip)) return;
    pending.add(el.closest(candidates) || el);
    if (!scheduled) { scheduled = true; (window.requestAnimationFrame || (fn => setTimeout(fn, 0)))(flush); }
  };
  function flush() {
    scheduled = false;
    const roots = [...pending]; pending.clear();
    const found = new Set();
    for (const el of roots) {
      if (!el.isConnected) continue;
      if (el.matches(candidates)) found.add(el);
      for (const candidate of el.querySelectorAll(candidates)) found.add(candidate);
      if (el.matches('select[id]')) syncSelect(el);
      for (const select of el.querySelectorAll('select[id]')) syncSelect(select);
    }
    found.forEach(enhance);
    clearRemovedPreview();
  }
  const start = () => {
    queue(document.body);
    new MutationObserver(changes => {
      clearRemovedPreview();
      for (const change of changes) {
        if (change.type === 'characterData') { queue(change.target); continue; }
        for (const n of change.addedNodes) queue(n);
      }
    }).observe(document.body, { childList: true, subtree: true, characterData: true });
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true }); else start();
})();
