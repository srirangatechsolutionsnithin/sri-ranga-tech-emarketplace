/* One shared, CSP-safe paginator for data tables, not comparison matrices or
   editable forms. Existing row nodes stay intact (listeners, inputs, exports
   and calculations keep working); only the current page participates in layout.
   Large API lists use the same controls and fetch the requested page on demand. */
(() => {
  'use strict';
  const PAGE_SIZE = 20, local = new WeakMap(), remembered = new Map(), remote = new Map();
  const excluded = '[data-sr-no-page], [data-sr-server-page], #as-screen, .compare-table, .sp-data-pages, .pd-spec-group';
  const show = (bar, { number, size, total, count, has_next }) => {
    const first = count ? (number - 1) * size + 1 : 0, last = count ? first + count - 1 : 0;
    bar.querySelector('[role=status]').textContent = total != null ? (total ? first + '–' + last + ' of ' + total + ' · Page ' + number + ' of ' + Math.max(1, Math.ceil(total / size)) : '0 records') : (count ? first + '–' + last + ' · Page ' + number : 'No records · Page ' + number);
    bar.querySelector('[data-dir="-1"]').disabled = number <= 1;
    bar.querySelector('[data-dir="1"]').disabled = !has_next;
  };
  const controls = onPage => {
    const bar = document.createElement('nav');
    bar.className = 'sr-pages'; bar.setAttribute('aria-label', 'Table pagination');
    bar.innerHTML = '<span role="status" aria-live="polite" aria-atomic="true"></span><div class="sr-pages-controls"><button type="button" class="btn s o" data-dir="-1">‹ Previous</button><button type="button" class="btn s o" data-dir="1">Next ›</button></div>';
    bar.addEventListener('click', e => {
      const b = e.target.closest('button[data-dir]');
      if (b && !b.disabled) onPage(Number(b.dataset.dir));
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
    const rows = records(table), total = rows.length, pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
    state.number = Math.max(1, Math.min(state.number, pages));
    const start = (state.number - 1) * PAGE_SIZE;
    rows.forEach((row, i) => {
      row.classList.toggle('sr-page-hidden', i < start || i >= start + PAGE_SIZE);
      row.querySelectorAll('img:not([loading])').forEach(img => img.loading = 'lazy');
    });
    show(state.bar, { number: state.number, size: PAGE_SIZE, total, count: Math.min(PAGE_SIZE, total - start), has_next: state.number < pages });
    state.bar.hidden = total <= PAGE_SIZE;
    if (state.key) {
      if (remembered.size >= 200 && !remembered.has(state.key)) remembered.delete(remembered.keys().next().value);
      remembered.set(state.key, state.number);
    }
  };
  const enhance = table => {
    const rows = records(table), old = local.get(table);
    if (rows.length <= PAGE_SIZE) {
      if (old) { table.querySelectorAll('.sr-page-hidden').forEach(r => r.classList.remove('sr-page-hidden')); old.bar.remove(); local.delete(table); }
      return;
    }
    if (old) {
      if (!old.bar.isConnected) table.after(old.bar);
      apply(table, old); return;
    }
    const key = keyFor(table), state = { number: remembered.get(key) || 1, key, bar: null };
    state.bar = controls(delta => { state.number += delta; apply(table, state); });
    local.set(table, state); table.after(state.bar); apply(table, state);
  };
  // Optional, backwards-compatible API pagination. No speculative downloads.
  const fetchPage = async (api, path, key = path) => {
    let state = remote.get(key);
    if (!state || state.path !== path) { state = { path, number: 1 }; remote.set(key, state); }
    const number = state.number;
    let result = await api('GET', path + (path.includes('?') ? '&' : '?') + 'page=' + number);
    // A deletion on the final page must not strand the user on an empty page.
    if (result.page_info && !result.items.length && number > 1) {
      state.number = number - 1;
      result = await api('GET', path + (path.includes('?') ? '&' : '?') + 'page=' + state.number);
    }
    return { ...result, srPageKey: key };
  };
  const bindPage = (table, result, refresh, canLeave = () => true) => {
    if (!table || !result?.page_info) return;
    const info = result.page_info, state = remote.get(result.srPageKey);
    if (!state) return;
    table.dataset.srServerPage = '';
    let busy = false;
    const bar = controls(async delta => {
      if (busy || !canLeave()) return;
      busy = true; state.number = Math.max(1, info.number + delta);
      bar.querySelectorAll('button').forEach(b => b.disabled = true);
      try { await refresh(); }
      catch { state.number = info.number; if (bar.isConnected) { bar.querySelector('[role=status]').textContent = 'Could not load this page. Please try again.'; } }
      finally { busy = false; if (bar.isConnected) { bar.querySelector('[data-dir="-1"]').disabled = info.number <= 1; bar.querySelector('[data-dir="1"]').disabled = !info.has_next; } }
    });
    table.after(bar); show(bar, { ...info, count: result.items.length });
    bar.hidden = info.number === 1 && !info.has_next;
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
    document.querySelectorAll('table').forEach(table => { alignRecordCells(table); enhance(table); });
  };
  const schedule = () => {
    if (scheduled || !window.document?.body) return;
    scheduled = true;
    (window.requestAnimationFrame || (fn => setTimeout(fn, 0)))(scan);
  };
  const start = () => {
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
