'use strict';
// ===== Sri Ranga UI: light/dark theme + glass dropdowns (shared by storefront, account and admin) =====
(() => {
  'use strict';
  // ---------- theme ----------
  const root = document.documentElement, KEY = 'sr_theme';
  const saved = () => { try { const v = localStorage.getItem(KEY); return v === 'light' || v === 'dark' ? v : null; } catch (e) { return null; } };
  const mq = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;
  const applyTheme = (t, persist) => {
    root.setAttribute('data-theme', t);
    const m = document.querySelector('meta[name="theme-color"]');
    if (m) m.setAttribute('content', t === 'dark' ? '#1C130A' : '#FFF8EA');
    document.querySelectorAll('[data-theme-toggle]').forEach(b => b.setAttribute('aria-pressed', String(t === 'dark')));
    if (persist) { try { localStorage.setItem(KEY, t); } catch (e) { /* storage blocked: theme still applies for this visit */ } }
  };
  applyTheme(saved() || (mq && mq.matches ? 'dark' : 'light'), false);
  document.addEventListener('click', e => {
    const b = e.target.closest && e.target.closest('[data-theme-toggle]');
    if (b) applyTheme(root.getAttribute('data-theme') === 'dark' ? 'light' : 'dark', true);
  });
  if (mq && mq.addEventListener) mq.addEventListener('change', e => { if (!saved()) applyTheme(e.matches ? 'dark' : 'light', false); });

  // ---------- glass dropdown (replaces the browser's un-styleable native <select> popup) ----------
  if (!window.HTMLSelectElement) return;
  const SP = HTMLSelectElement.prototype;
  const vDesc = Object.getOwnPropertyDescriptor(SP, 'value'), iDesc = Object.getOwnPropertyDescriptor(SP, 'selectedIndex');
  const hasPopover = typeof HTMLElement.prototype.showPopover === 'function';
  const CHEV = '<svg class="sel-chev" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 8 5 5 5-5"/></svg>';
  let cur = null, seq = 0, typed = '', typedAt = 0;

  const labelOf = sel => {
    const a = sel.getAttribute('aria-label'); if (a) return a;
    const labelled = (sel.getAttribute('aria-labelledby') || '').split(/\s+/).map(id => document.getElementById(id)?.textContent.trim()).filter(Boolean).join(' ');
    if (labelled) return labelled;
    const l = sel.labels?.[0] || sel.closest('label');
    if (!l) return '';
    return [...l.childNodes].filter(n => n.nodeType === 3 || n.nodeType === 1 && !n.matches('select,.sel,input,button,a,textarea')).map(n => n.textContent.trim()).filter(Boolean).join(' ');
  };
  const unavailable = o => o.disabled || o.hidden || !!o.closest('optgroup[disabled]');
  // Do not create an actual option or change a value: optional fields and filters
  // may legitimately use empty-string values ("All", "None", "New review").
  const emptyOptions = sel => ![...sel.options].some(o => !unavailable(o) && (o.value !== '' || (o.textContent.trim() !== '' && !/^(?:choose|select|loading)(?:\s|$)/i.test(o.textContent.trim()))));
  const emptyText = sel => { const label = labelOf(sel); return label ? 'No options for ' + label : 'Nothing to display'; };
  const refresh = sel => {
    const st = sel._sr; if (!st) return;
    const o = sel.options[sel.selectedIndex];
    const empty = emptyOptions(sel);
    st.val.textContent = empty ? emptyText(sel) : o?.textContent.trim() || 'Select an option';
    st.trig.title = st.val.textContent;
    st.trig.parentElement.hidden = sel.hidden;
    st.trig.classList.toggle('is-empty', empty || !sel.value);
    st.trig.setAttribute('aria-disabled', String(sel.disabled));
    st.trig.tabIndex = sel.disabled ? -1 : 0;
  };
  // Keep the platform's normal property descriptors. A select is a legacy
  // indexed/named platform object: adding per-instance accessors can break
  // assignments in DOM implementations and in form-driven editors.
  Object.defineProperties(SP, {
    value: { ...vDesc, set(v) { vDesc.set.call(this, v); refresh(this); } },
    selectedIndex: { ...iDesc, set(v) { iDesc.set.call(this, v); refresh(this); } }
  });
  const closePop = (refocus) => {
    if (!cur) return;
    const { sel, pop } = cur, st = sel._sr;
    document.removeEventListener('pointerdown', onDoc, true);
    window.removeEventListener('resize', onMove); window.removeEventListener('scroll', onMove, true);
    if (hasPopover) { try { pop.hidePopover(); } catch (e) { /* already hidden */ } }
    pop.remove(); cur = null;
    if (st) { st.trig.setAttribute('aria-expanded', 'false'); st.trig.removeAttribute('aria-activedescendant'); if (refocus && st.trig.isConnected) st.trig.focus(); }
  };
  const onDoc = e => { if (cur && !cur.pop.contains(e.target) && !cur.sel._sr.trig.contains(e.target)) closePop(); };
  let raf = 0;
  const onMove = e => {
    if (!cur) return;
    if (e && e.target && e.target.nodeType === 1 && cur.pop.contains(e.target)) return;   // scrolling the list itself must not re-measure it (that reset it to the top)
    if (!cur.sel._sr.trig.isConnected) return closePop();
    cancelAnimationFrame(raf); raf = requestAnimationFrame(place);
  };
  const place = () => {
    if (!cur) return;
    const { sel, pop } = cur, r = sel._sr.trig.getBoundingClientRect(), vh = window.innerHeight, vw = window.innerWidth;
    pop.style.minWidth = r.width + 'px'; pop.style.maxWidth = Math.min(vw - 16, Math.max(r.width, 440)) + 'px';
    const keep = pop.scrollTop;
    pop.style.maxHeight = 'none';
    const want = Math.min(pop.scrollHeight + 2, 300), below = vh - r.bottom - 10, above = r.top - 10;
    const up = below < Math.min(want, 200) && above > below;
    const mh = Math.max(110, Math.min(300, up ? above : below));
    pop.style.maxHeight = mh + 'px'; pop.scrollTop = keep;
    const h = Math.min(pop.scrollHeight + 2, mh);
    pop.style.left = Math.max(8, Math.min(r.left, vw - pop.offsetWidth - 8)) + 'px';
    pop.style.top = Math.max(8, up ? r.top - h - 6 : r.bottom + 6) + 'px';
  };
  const setActive = (i, scroll) => {
    if (!cur) return;
    cur.act = i;
    cur.opts.forEach((o, k) => o.el.classList.toggle('act', k === i));
    const el = cur.opts[i] && cur.opts[i].el, trig = cur.sel._sr.trig;
    if (el) { trig.setAttribute('aria-activedescendant', el.id); if (scroll) el.scrollIntoView?.({ block: 'nearest' }); }
  };
  const step = d => {
    const n = cur.opts.length; if (!n) return;
    let i = cur.act;
    for (let k = 0; k < n; k++) { i = (i + d + n) % n; if (!unavailable(cur.opts[i].opt)) break; }
    setActive(i, true);
  };
  const choose = i => {
    if (!cur) return;
    const { sel } = cur, o = cur.opts[i] && cur.opts[i].opt;
    if (!o || unavailable(o)) return;
    const changed = sel.selectedIndex !== o.index;
    iDesc.set.call(sel, o.index); refresh(sel); closePop(true);
    if (changed) { sel.dispatchEvent(new Event('input', { bubbles: true })); sel.dispatchEvent(new Event('change', { bubbles: true })); }
  };
  const openPop = sel => {
    const st = sel._sr; if (!st || sel.disabled || sel.closest('[hidden]')) return;
    if (cur) closePop();
    const pop = document.createElement('ul'); pop.className = 'sel-pop'; pop.id = 'sel-pop-' + (++seq);
    pop.setAttribute('role', 'listbox'); pop.setAttribute('aria-label', labelOf(sel) || 'Options');
    const opts = [];
    const add = (o, parent) => {
      const li = document.createElement('li'); li.className = 'sel-opt'; li.id = pop.id + '-' + opts.length; li.setAttribute('role', 'option');
      li.setAttribute('aria-selected', String(o.selected)); if (unavailable(o)) li.setAttribute('aria-disabled', 'true');
      li.textContent = o.textContent.trim(); li.dataset.i = String(opts.length); parent.appendChild(li); opts.push({ opt: o, el: li });
    };
    if (emptyOptions(sel)) {
      const li = document.createElement('li'); li.className = 'sel-opt'; li.setAttribute('role', 'option'); li.setAttribute('aria-disabled', 'true'); li.textContent = emptyText(sel); pop.appendChild(li);
    } else [...sel.children].forEach(c => {
      if (c.tagName === 'OPTGROUP') { const g = document.createElement('li'); g.className = 'sel-grp'; g.setAttribute('role', 'presentation'); g.textContent = c.label; pop.appendChild(g); [...c.children].filter(o => !o.hidden).forEach(o => add(o, pop)); }
      else if (c.tagName === 'OPTION' && !c.hidden) add(c, pop);
    });
    pop.addEventListener('mousedown', e => { if (e.target.closest('.sel-opt')) e.preventDefault(); });           // keep focus on the control
    pop.addEventListener('click', e => { const li = e.target.closest('.sel-opt'); if (li) choose(+li.dataset.i); });
    pop.addEventListener('mousemove', e => { const li = e.target.closest('.sel-opt'); if (li && cur && cur.act !== +li.dataset.i) setActive(+li.dataset.i, false); });
    if (hasPopover) pop.setAttribute('popover', 'manual');                 // top layer: never clipped by cards/tables, sits above dialogs
    (st.trig.closest('dialog[open]') || document.body).appendChild(pop);
    if (hasPopover) { try { pop.showPopover(); } catch (e) { /* falls back to fixed positioning */ } }
    cur = { sel, pop, opts, act: 0 };
    st.trig.setAttribute('aria-expanded', 'true'); st.trig.setAttribute('aria-controls', pop.id);
    place(); setActive(Math.max(0, opts.findIndex(o => o.opt.selected)), true);
    document.addEventListener('pointerdown', onDoc, true);
    window.addEventListener('resize', onMove); window.addEventListener('scroll', onMove, true);
  };
  const typeahead = ch => {
    const now = Date.now(); typed = now - typedAt > 700 ? ch : typed + ch; typedAt = now;
    const n = cur.opts.length, q = typed.toLowerCase();
    for (let k = 1; k <= n; k++) { const i = (cur.act + (typed.length > 1 ? 0 : k)) % n; if (!unavailable(cur.opts[i].opt) && cur.opts[i].el.textContent.toLowerCase().startsWith(q)) { setActive(i, true); return; } }
  };

  const build = sel => {
    if ((sel.dataset.ui && !(sel.dataset.ui === 'native' && sel.hasAttribute('data-page-size'))) || sel.multiple || sel.size > 1 || !sel.parentNode) return;
    try {
      sel.dataset.ui = '1';
      const wrap = document.createElement('div'); wrap.className = 'sel';
      sel.parentNode.insertBefore(wrap, sel); wrap.appendChild(sel);
      sel.classList.add('sel-native'); sel.tabIndex = -1; sel.setAttribute('aria-hidden', 'true');
      const trig = document.createElement('div'); trig.className = 'sel-trig'; trig.tabIndex = 0;
      trig.setAttribute('role', 'combobox'); trig.setAttribute('aria-haspopup', 'listbox'); trig.setAttribute('aria-expanded', 'false');
      const lab = labelOf(sel); if (lab) trig.setAttribute('aria-label', lab);
      const val = document.createElement('span'); val.className = 'sel-val'; trig.appendChild(val); trig.insertAdjacentHTML('beforeend', CHEV);
      wrap.appendChild(trig);
      sel._sr = { trig, val };
      new MutationObserver(() => { refresh(sel); if (cur && cur.sel === sel) closePop(); }).observe(sel, { childList: true, subtree: true, attributes: true, characterData: true, attributeFilter: ['disabled', 'selected', 'hidden', 'label', 'value'] });
      sel.addEventListener('focus', () => { if (!sel.disabled) trig.focus(); });
      sel.addEventListener('change', () => refresh(sel));
      sel.addEventListener('input', () => refresh(sel));
      trig.addEventListener('click', () => { if (cur && cur.sel === sel) closePop(); else openPop(sel); });
      trig.addEventListener('keydown', e => {
        const k = e.key, open = cur && cur.sel === sel;
        if (open && ['ArrowDown','ArrowUp','Home','End','Enter',' ','Escape'].includes(k)) e.stopPropagation();
        if (!open) { if (k === 'ArrowDown' || k === 'ArrowUp' || k === 'Enter' || k === ' ') { e.preventDefault(); openPop(sel); } return; }
        if (k === 'Escape') { e.preventDefault(); e.stopPropagation(); closePop(true); }
        else if (k === 'ArrowDown') { e.preventDefault(); step(1); }
        else if (k === 'ArrowUp') { e.preventDefault(); step(-1); }
        else if (k === 'Home') { e.preventDefault(); setActive(0, true); }
        else if (k === 'End') { e.preventDefault(); setActive(cur.opts.length - 1, true); }
        else if (k === 'Enter' || k === ' ') { e.preventDefault(); choose(cur.act); }
        else if (k === 'Tab') closePop();
        else if (k.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) typeahead(k);
      });
      const l = sel.labels?.[0] || sel.closest('label');
      if (l && !l._srl) {
        l._srl = 1;
        l.addEventListener('click', e => {
          const proxy = l.querySelector('.sel-trig');
          if (!proxy || e.target.closest('button,a,input,textarea,select')) return;
          e.preventDefault(); if (!e.target.closest('.sel')) proxy.focus();
        });
      }
      refresh(sel);
    } catch (err) { /* never break the page: fall back to the native select */ }
  };
  const scan = n => { if (n.nodeType !== 1) return; if (n.tagName === 'SELECT') build(n); if (n.querySelectorAll) n.querySelectorAll('select').forEach(build); };
  new MutationObserver(ms => {
    ms.forEach(m => m.addedNodes.forEach(scan));
    if (cur && !cur.sel.isConnected) closePop();
  }).observe(document.body, { childList: true, subtree: true });
  document.addEventListener('reset', e => setTimeout(() => { if (e.target.querySelectorAll) e.target.querySelectorAll('select').forEach(refresh); }, 0), true);
  document.addEventListener('close', () => closePop(), true);   // a dialog closing takes its open dropdown with it
  scan(document.body);
})();
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const inr = p => '₹' + (p / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const when = d => new Date(d).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });
const TKS = ['open', 'assigned', 'in_progress', 'pending_customer', 'waiting_supplier', 'resolved', 'closed'], TKL = { pending_customer: 'waiting for customer', waiting_supplier: 'waiting for supplier', in_progress: 'in progress' }, tpill = s => `<span class="pill ${esc(s)}">${esc(TKL[s] || s)}</span>`;
const CAT = { general: 'General', installation: 'Installation', amc: 'AMC', warranty: 'Warranty' };
const TABS = { overview: 'Overview', rfqs: 'RFQs & quotations', orders: 'Orders & invoices', products: 'Products', support: 'Support', reports: 'Reports', audit: 'Audit log' };
const ROLE_TABS = { super_admin: Object.keys(TABS), quotation_manager: ['overview', 'rfqs'], sales_manager: ['overview', 'rfqs', 'support'], support_engineer: ['overview', 'rfqs', 'support'], order_manager: ['overview', 'orders', 'reports'], finance_manager: ['overview', 'orders', 'reports'], product_manager: ['overview', 'products'], auditor: ['overview', 'rfqs', 'orders', 'support', 'reports', 'audit'] };
const NEXT = { pending_payment: ['confirmed', 'cancelled'], confirmed: ['processing', 'cancelled'], processing: ['ready_for_dispatch', 'dispatched'], ready_for_dispatch: ['dispatched'], dispatched: ['in_transit', 'delivered'], in_transit: ['delivered'], delivered: ['installation_scheduled', 'completed'], installation_scheduled: ['installation_completed'], installation_completed: ['completed'] };
let csrf = '', me = null, tab = 'overview';
const can = (...roles) => roles.includes(me.role) || me.role === 'super_admin'; // UI hint only; the server enforces every permission

// Step-up: refunds and credit notes ask for the password again. The dialog is built here (the admin page allows no inline script) and the request is retried once.
function askPassword() {
  return new Promise(resolve => {
    const d = document.createElement('dialog'); d.className = 'glass'; d.setAttribute('aria-labelledby', 'rat');
    d.innerHTML = '<h3 id="rat">Confirm your password</h3><p class="muted">This action needs you to confirm it is you.</p><label>Password<input id="rapw" type="password" autocomplete="current-password" maxlength="128"></label><div class="row mt-16"><button class="btn" id="raok">Confirm</button><button class="btn o" id="racancel">Cancel</button></div>';
    const done = v => { d.close(); d.remove(); resolve(v); };
    d.addEventListener('cancel', () => done(null));
    document.body.appendChild(d); d.showModal(); d.querySelector('#rapw').focus();
    d.querySelector('#raok').onclick = () => done(d.querySelector('#rapw').value || null);
    d.querySelector('#racancel').onclick = () => done(null);
    d.querySelector('#rapw').addEventListener('keydown', e => { if (e.key === 'Enter') d.querySelector('#raok').click(); });
  });
}
async function api(method, path, body, retried) {
  const liveRead = method === 'GET' ? window.SRTS_LIVE?.captureRead() : null;
  const r = await fetch('/api/v1' + path, { method, credentials: 'same-origin', headers: { 'content-type': 'application/json', ...(csrf ? { 'x-csrf-token': csrf } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  let j = null; try { j = await r.json(); } catch { /* empty body */ }
  if (r.ok) window.SRTS_LIVE?.assertRead(liveRead);
  if (!r.ok && r.status === 403 && j?.error === 'reauth_required' && !retried) { const pw = await askPassword(); if (pw === null) throw Object.assign(new Error('Cancelled: password not confirmed'), { status: 403 }); await api('POST', '/auth/reauth', { password: pw }, true); return api(method, path, body, true); }
  if (!r.ok) { if (r.status === 401 && !path.startsWith('/auth') && path !== '/me') { showLogin(); const m = $('#lmsg'); m.textContent = 'Your session has expired. Please sign in again.'; m.className = 'msg err'; } throw Object.assign(new Error(j?.error || 'error_' + r.status), { detail: j?.detail }); }
  return j;
}
// Details open in a popup (same look as the customer's Quotations / Requests "View"); an action re-draws it in place and keeps the scroll position.
const pop = html => { const d = $('#dlg'), st = d.open ? d.scrollTop : 0; d.innerHTML = html; if (!d.open) openDlg(d); else { const h = d.querySelector('h3'); if (h) { h.id = 'dlgt'; d.setAttribute('aria-labelledby', 'dlgt'); } } d.dataset.pv = '1'; d.scrollTop = st; };
const openDlg = d => { delete d.dataset.pv; const h = d.querySelector('h3'); if (h) { h.id = 'dlgt'; d.setAttribute('aria-labelledby', 'dlgt'); } d.showModal(); };
// A modal <dialog> sits in the browser's top layer, above the fixed toast, so a message raised while a dialog is open would be invisible. While one is open, show the message inside it instead.
const dlgMsg = (dlg, m) => { let n = dlg.querySelector('.dlg-msg'); if (!n) { n = document.createElement('p'); n.className = 'dlg-msg'; n.setAttribute('role', 'alert'); dlg.insertBefore(n, dlg.firstChild); } n.textContent = m; n.hidden = false; if (n.scrollIntoView) n.scrollIntoView({ block: 'nearest' }); clearTimeout(n.h); n.h = setTimeout(() => { n.hidden = true; }, 8000); };
const toast = m => { const dlg = document.querySelector('dialog[open]'); if (dlg) return dlgMsg(dlg, m); const t = $('#toast'); t.textContent = m; t.classList.add('on'); clearTimeout(toast.h); toast.h = setTimeout(() => t.classList.remove('on'), 2600); };
const fail = e => toast('Error: ' + e.message + (e.detail ? ' (' + [].concat(e.detail).join('; ') + ')' : ''));
function setStaffMfa(on, recovery = false) {
  const form = $('#lf'), code = form.elements.totp, backup = form.elements.backup_code;
  $('#staff-credentials').hidden = on; $('#staff-mfa-login').hidden = !on;
  $('#staff-mfa-email').textContent = on ? form.elements.email.value : '';
  $('#staff-totp-label').hidden = recovery; $('#staff-backup-label').hidden = !recovery;
  code.disabled = !on || recovery; backup.disabled = !on || !recovery;
  code.required = !code.disabled; backup.required = !backup.disabled;
  if (code.disabled) code.value = ''; if (backup.disabled) backup.value = '';
  $('#staff-mfa-switch').textContent = recovery ? 'Use authenticator code instead' : 'Use a recovery code instead';
  $('#staff-mfa-hint').textContent = recovery ? 'Enter an unused recovery (backup) code saved when MFA was configured.' : 'Enter the 6-digit code from your authenticator app.';
}
const staffMsg = (text = '') => { const m = $('#lmsg'); m.textContent = text; m.className = text ? 'msg err' : 'msg'; };
$('#staff-mfa-switch').addEventListener('click', () => { staffMsg(); setStaffMfa(true, !$('#lf [name=totp]').disabled); $('#staff-mfa-login input:not([disabled])')?.focus(); });
$('#staff-mfa-back').addEventListener('click', () => { staffMsg(); setStaffMfa(false); $('#lf [name=password]').value = ''; $('#lf [name=password]').focus(); });
const showLogin = () => { setStaffMfa(false); $('#lf').reset(); $('#app').hidden = true; $('#login').hidden = false; csrf = ''; me = null; };

async function boot() {
  try {
    me = await api('GET', '/me');
    if (me.role === 'customer') { location.replace('/account/'); return; } // customers belong in their account; the server still refuses every admin API call
    csrf = me.csrfToken; $('#login').hidden = true; $('#app').hidden = false; $('#who').textContent = `${me.email} · ${me.role.replace(/_/g, ' ')}`;
    const tabs = ROLE_TABS[me.role] || ['overview']; $('#nav').innerHTML = tabs.map(t => `<button data-tab="${t}">${TABS[t]}</button>`).join(''); const route = SRTSPageRoutes.readPortal('admin');
    const target = tabs.includes(route.tab) ? route.tab : 'overview';
    go(target, { replace:true, section:target===route.tab?route.section:'', workflow:target===route.tab?route.workflow:'', filter:target===route.tab?route.filter:'' });
  } catch { showLogin(); }
}
let staffLoginBusy = false;
$('#lf').addEventListener('submit', async e => {
  e.preventDefault(); if (staffLoginBusy) return;
  const form = e.target, f = Object.fromEntries(new FormData(form)), buttons = [...form.querySelectorAll('button')];
  staffLoginBusy = true; buttons.forEach(b => b.disabled = true); staffMsg();
  try { const target = SRTSPageRoutes.readPortal('admin'); const nx = new URLSearchParams(location.search).get('next') || (/^\/admin\/[^/]+$/.test(location.pathname) ? SRTSPageRoutes.portalPath('admin',target.tab,target) : null); const r = await api('POST', '/auth/login', nx ? { ...f, next: nx } : f); form.reset(); setStaffMfa(false); if (r.redirect && new URL(r.redirect, location.origin).pathname !== location.pathname) { location.assign(r.redirect); return; } await boot(); }
  catch (er) {
    if (er.message === 'mfa_required' || er.message === 'customer_mfa_required') { setStaffMfa(true); $('#lf [name=totp]').focus(); return; }
    const verifying = !$('#staff-mfa-login').hidden;
    if (verifying) { const factor = $('#staff-mfa-login input:not([disabled])'); if (factor) { factor.value = ''; factor.focus(); } }
    staffMsg({ invalid_credentials: verifying ? 'Sign-in verification failed. Try a fresh code or go back to sign in again.' : 'Email or password is incorrect.', account_locked: 'Too many attempts. Try again in 15 minutes.', rate_limited: 'Too many attempts. Please wait.', mfa_not_enrolled: 'MFA is not set up for this account.' }[er.message] || 'Sign-in failed. Please try again.');
  } finally { staffLoginBusy = false; buttons.forEach(b => b.disabled = false); }
});
$('#dlg').addEventListener('click', e => { const d = e.currentTarget, r = d.getBoundingClientRect(); if (e.target === d && (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)) d.close(); }); // click on the dim backdrop closes the dialog
$('#out').onclick = async () => { try { await api('POST', '/auth/logout'); } catch { /* already signed out */ } showLogin(); };
$('#nav').addEventListener('click', e => { const b = e.target.closest('[data-tab]'); if (b) go(b.dataset.tab, { filter: '' }); });
let navSeq = 0, navChain = Promise.resolve(); // screens are drawn one after another, so a slower, older tab can never overwrite a newer one (and a tab clicked past before it started is skipped)
function go(t, routeOptions = {}) { if (!me || !Object.hasOwn(VIEWS, t) || ![...$('#nav').querySelectorAll('[data-tab]')].some(b => b.dataset.tab === t)) return; SRTSPageRoutes.writePortal('admin', t, routeOptions); const same = tab === t && !!$('#view').children.length; tab = t; const mine = ++navSeq; document.querySelectorAll('#nav button').forEach(b => { const on = b.dataset.tab === t; b.classList.toggle('on', on); on ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current'); }); if (!same) $('#view').innerHTML = '<p class="muted loading" role="status">Loading…</p>'; navChain = navChain.then(() => mine === navSeq ? VIEWS[t]() : null).catch(e => { if (mine === navSeq) $('#view').innerHTML = `<p class="err">Could not load: ${esc(e.message)}</p>`; }); }
// Back/Forward and legacy email/bookmark links use the same authorized view dispatcher.
function routeFromHistory() {
  if (!me || $('#app').hidden) return;
  const route = SRTSPageRoutes.readPortal('admin');
  if (location.hash.includes('=') && !route.legacy) return;
  const allowed = [...$('#nav').querySelectorAll('[data-tab]')].map(b => b.dataset.tab);
  if (!allowed.length) return;
  const target = allowed.includes(route.tab) ? route.tab : allowed[0];
  go(target, { replace:true, section:target===route.tab?route.section:'', workflow:target===route.tab?route.workflow:'', filter:target===route.tab?route.filter:'' });
}
addEventListener('popstate', routeFromHistory);
addEventListener('hashchange', () => { if (SRTSPageRoutes.readPortal('admin').legacy) routeFromHistory(); });
const pill = s => `<span class="pill ${esc(s)}">${esc(String(s).replace(/_/g, ' '))}</span>`;

const refreshPage = key => {
  const mine = navSeq;
  const task = navChain.then(() => mine === navSeq && tab === key ? VIEWS[key]() : null);
  navChain = task.catch(() => {});
  return task;
};
const paged = (path, key) => window.SRTSPages.fetchPage(api, path, key);
const bindPaged = (result, refresh, table = $('#view').querySelector('table'), canLeave) => window.SRTSPages.bindPage(table, result, refresh, canLeave);
const VIEWS = {
  async overview() {
    const s = await api('GET', '/admin/stats'), t = [['Pending RFQs', s.pending_rfqs], ['Draft quotations', s.draft_quotations], ['Quotations awaiting customer', s.open_quotations], ['Open orders', s.open_orders], ['Unpaid orders', s.unpaid_orders], ['Invoiced to date', inr(s.invoiced_paise), s.invoices_paid !== undefined ? `${s.invoices_paid} paid · ${s.invoices_unpaid} unpaid` : ''], ['Customers', s.customers], ...(s.procurement_open !== undefined ? [['Supplier orders open', s.procurement_open], ...(Number(s.procurement_overdue) > 0 ? [['Supplier dispatches overdue', s.procurement_overdue]] : [])] : []), ...(s.payables_paise !== undefined && (Number(s.payables_paise) > 0) ? [['Supplier payables', inr(s.payables_paise)], ...(Number(s.payables_overdue) > 0 ? [['Supplier invoices overdue', s.payables_overdue]] : [])] : []), ...(Number(s.mail_failed) > 0 ? [['Emails that could not be sent', s.mail_failed]] : []), ...(Number(s.tickets_overdue) > 0 ? [['Tickets past first-reply target', s.tickets_overdue]] : [])];
    $('#view').innerHTML = `<h2>Overview</h2><div class="grid ov">${t.map(([a, b, c]) => `<div class="glass tile"><b>${esc(b)}</b><span>${a}</span>${c ? `<small class="sub">${esc(c)}</small>` : ''}</div>`).join('')}</div><p class="muted panel glass">Figures come straight from the database. Nothing here is estimated.</p>`;
  },
  async rfqs() {
    const result = await paged('/admin/rfqs' + (window.SRTSRecordFilter?.('rfqs') ? '?status=pending' : ''), 'admin-rfqs'), { items } = result;
    $('#view').innerHTML = `<h2>RFQs & quotations</h2><div class="glass panel tw"><table><tr><th>RFQ</th><th>Customer</th><th>Status</th><th>Received</th><th></th></tr>${items.map(r => `<tr><td>${esc(r.number)}</td><td>${esc(r.organisation || r.email)}</td><td>${pill(r.status)}</td><td>${when(r.created_at)}</td><td><button class="btn s o" data-open="${esc(r.id)}">Open</button></td></tr>`).join('') || '<tr><td colspan="5" class="muted">No RFQs yet.</td></tr>'}</table></div>`;
    bindPaged(result, () => refreshPage('rfqs'));
  },
  async orders() {
    const result = await paged('/admin/orders' + (window.SRTSRecordFilter?.('orders') ? '?status=unpaid' : ''), 'admin-orders'), { items } = result, ctl = can('order_manager'), inv = can('finance_manager');
    $('#view').innerHTML = `<div class="row"><h2>Orders & invoices</h2><a class="btn s o" href="/api/v1/admin/orders?format=csv" download>Download CSV</a></div><div class="glass panel tw"><table><tr><th>Order</th><th>Customer</th><th>Total</th><th>Status</th><th>Payment</th><th>Invoice</th><th>Purchase order</th><th>Actions</th></tr>${items.map(o => `<tr><td>${window.SRTSRefs?.html(o.id, String(o.id).slice(0, 8), "order ID") ?? esc(String(o.id).slice(0, 8))}</td><td>${esc(o.organisation || '')}</td><td>${inr(o.total_paise)}</td>
      <td>${pill(o.status)}${ctl && NEXT[o.status] ? `<div class="row"><select aria-label="New status" data-st="${esc(o.id)}">${NEXT[o.status].map(n => `<option value="${esc(n)}">${esc(n.replace(/_/g, ' '))}</option>`).join('')}</select><button class="btn s o" data-apply="${esc(o.id)}">Apply</button></div>` : ''}</td>
      <td>${pill(o.payment_status)}</td><td>${o.invoice_id ? `<a class="btn s o" target="_blank" rel="noopener" href="/api/v1/invoices/${esc(o.invoice_id)}/pdf">${esc(o.invoice_number)}</a>` : inv && o.status !== 'cancelled' ? `<button class="btn s" data-inv="${esc(o.id)}">Issue invoice</button>` : '<span class="muted">–</span>'}</td><td>${o.po_file_id ? `<a class="btn s o" target="_blank" rel="noopener" href="/api/v1/files/${esc(o.po_file_id)}">${esc(o.po_number || 'View PO')}</a>` : '<span class="muted">–</span>'}</td><td><div class="row"><button class="btn s o" data-otr="${esc(o.id)}">Track</button>${o.invoice_id && inv ? `<button class="btn s o" data-cn="${esc(o.invoice_id)}">Credit note</button>` : ''}</div></td></tr>`).join('') || '<tr><td colspan="8" class="muted">No orders yet.</td></tr>'}</table></div>`;
    bindPaged(result, () => refreshPage('orders'));
  },
  async reports() {
    const f = ($('#rf')?.value || '') && ($('#rt')?.value || '') ? `?from=${$('#rf').value}&to=${$('#rt').value}` : '', r = await api('GET', '/admin/reports' + f), pct = b => b == null ? '–' : (b / 100).toFixed(2) + '%', m = r.margin, calc = can('finance_manager');
    $('#view').innerHTML = `<h2>Reports</h2><div class="glass panel rp"><section class="rp-sec"><h3>Period</h3><div class="rp-per"><label>From<input id="rf" type="date" value="${esc(r.from)}"></label><label>To<input id="rt" type="date" value="${esc(r.to)}"></label><button class="btn" data-rpt>Show</button></div></section>
  <section class="rp-sec"><h3>Downloads for this period</h3><div class="rp-dl"><a class="btn o" id="rcsv" href="/api/v1/admin/reports?format=csv&from=${esc(r.from)}&to=${esc(r.to)}" download>Report (CSV)</a><a class="btn o" id="rgst" href="/api/v1/admin/reports/gst-register?from=${esc(r.from)}&to=${esc(r.to)}" download>GST register (CSV)</a><a class="btn o" href="/api/v1/admin/reports/gst-register?from=${esc(r.from)}&to=${esc(r.to)}&detail=lines" download>GST register by line (CSV)</a></div></section>
  <section class="rp-sec"><h3>GSTR-1 for one month</h3><div class="rp-per"><label>Month<input id="rgm" type="month" value="${esc(r.to.slice(0, 7))}"></label><a class="btn o" id="rg1c" href="/api/v1/admin/reports/gstr1?month=${esc(r.to.slice(0, 7))}&format=csv" download>Working papers (CSV)</a><a class="btn o" id="rg1p" href="/api/v1/admin/reports/gstr1?month=${esc(r.to.slice(0, 7))}&format=pdf" download>Summary (PDF)</a></div></section><p class="muted">GSTR-1 working papers follow the tables of the return (B2B, B2C, credit notes, HSN, documents issued) for one calendar month, from issued invoices and credit notes only. They are for your accountant to review and file; they are not a filed return.</p><p class="muted">The CSV files cover the period shown (press Show after changing the dates). Orders and RFQs are counted by the date they were created (India time). Everything comes from the database; nothing is estimated. The GST register lists issued invoices and credit notes by GST rate for your accountant; it is not a GST return.</p></div>
    <div class="grid ov mt-16"><div class="glass tile"><b>${r.sales.orders}</b><span>Orders (not cancelled)</span></div><div class="glass tile"><b>${inr(r.sales.total_paise)}</b><span>Order value incl. GST</span></div><div class="glass tile"><b>${inr(r.sales.paid_paise)}</b><span>of which paid</span></div><div class="glass tile"><b>${r.rfq.received}</b><span>RFQs received</span></div><div class="glass tile"><b>${r.rfq.quoted}</b><span>RFQs quoted</span></div><div class="glass tile"><b>${r.rfq.converted}</b><span>RFQs that became orders</span></div><div class="glass tile"><b>${pct(r.rfq.conversion_bps)}</b><span>RFQ to order</span></div><div class="glass tile"><b>${r.outstanding.orders}</b><span>Unpaid orders (all dates)${r.outstanding.oldest ? ', oldest ' + esc(new Date(r.outstanding.oldest).toLocaleDateString('en-IN')) : ''}</span></div><div class="glass tile"><b>${inr(r.outstanding.total_paise)}</b><span>Outstanding payments</span></div></div>
    <div class="glass panel mt-16"><h3>Order fulfilment in this period</h3><div class="tw"><table><tr><th>Status</th><th>Orders</th></tr>${r.orders_by_status.map(x => `<tr><td>${pill(x.status)}</td><td>${x.n}</td></tr>`).join('') || '<tr><td colspan="2" class="muted">No orders in this period.</td></tr>'}</table></div></div>
    <div class="glass panel mt-16"><h3>GST on issued documents</h3><div class="tw"><table><tr><th></th><th>Documents</th><th>Taxable</th><th>CGST</th><th>SGST</th><th>IGST</th><th>Total</th></tr>${[['Invoices', r.gst.invoices], ['Credit notes', r.gst.credit_notes]].map(([n, g]) => `<tr><td>${n}</td><td>${g.documents}</td><td>${inr(g.taxable_paise)}</td><td>${inr(g.cgst_paise)}</td><td>${inr(g.sgst_paise)}</td><td>${inr(g.igst_paise)}</td><td>${inr(g.total_paise)}</td></tr>`).join('')}</table></div><p class="muted">${esc(r.gst.note)}</p></div>
    <div class="glass panel mt-16"><h3>Product performance</h3><div class="tw"><table><tr><th>SKU</th><th>Product</th><th>Orders</th><th>Units</th><th>Sales excl. GST</th></tr>${r.products.top.map(x => `<tr><td>${esc(x.sku)}</td><td>${esc(x.name)}</td><td>${x.orders}</td><td>${x.units}</td><td>${inr(x.revenue_ex_gst_paise)}</td></tr>`).join('') || '<tr><td colspan="5" class="muted">No product sales in this period.</td></tr>'}</table></div><p class="muted">${esc(r.products.note)}${r.products.services_and_custom_ex_gst_paise ? ` Lines without a catalogue SKU: ${inr(r.products.services_and_custom_ex_gst_paise)} excl. GST.` : ''}</p></div>
    <div class="glass panel mt-16"><h3>Supplier performance</h3>${(() => { const sp = r.suppliers.items.some(x => x.purchase_total_paise !== undefined); return `<div class="tw"><table><tr><th>Supplier</th><th>Items</th><th>Open</th><th>Received</th><th>Cancelled</th><th>Avg days to confirm</th><th>On-time dispatch</th>${sp ? '<th>Purchase total</th>' : ''}</tr>${r.suppliers.items.map(x => `<tr><td>${esc(x.supplier)}${x.kind ? `<div class="muted">${esc(x.kind)}</div>` : ''}</td><td>${x.items}</td><td>${x.open}</td><td>${x.received}</td><td>${x.cancelled}</td><td>${x.avg_days_to_confirm == null ? '–' : x.avg_days_to_confirm}</td><td>${x.dispatch_dated ? `${x.dispatched_on_time} of ${x.dispatch_dated}${x.avg_days_late != null ? `<div class="muted">late ones avg ${x.avg_days_late} d</div>` : ''}` : '–'}</td>${sp ? `<td>${inr(x.purchase_total_paise)}</td>` : ''}</tr>`).join('') || `<tr><td colspan="${sp ? 8 : 7}" class="muted">No procurement recorded in this period.</td></tr>`}</table></div>`; })()}<p class="muted">${esc(r.suppliers.note)}</p></div>
    ${m ? `<div class="glass panel mt-16"><h3>Gross margin (internal)</h3><p><strong>${inr(m.gross_profit_paise)}</strong> on ${inr(m.revenue_ex_gst_paise)} sales excl. GST: <strong>${pct(m.margin_bps)}</strong>, from ${m.orders_counted} order(s) with recorded purchase costs${m.orders_without_costs ? `; ${m.orders_without_costs} order(s) have no cost recorded and are not included` : ''}.</p><p class="muted">${esc(m.note)}</p></div>` : ''}
    ${calc ? `<div class="glass panel mt-16"><h3>Margin calculator (internal)</h3><p class="muted">Enter costs and prices excluding GST. GST is shown separately and is not part of the margin.</p><div class="form"><label>Distributor purchase price (₹)<input id="mg-p" type="number" min="0" step="0.01"></label><label>Freight (₹)<input id="mg-f" type="number" min="0" step="0.01"></label><label>Other procurement costs (₹)<input id="mg-o" type="number" min="0" step="0.01"></label><label>Selling price (₹)<input id="mg-s" type="number" min="0" step="0.01"></label><label>Discount (₹)<input id="mg-d" type="number" min="0" step="0.01"></label><label>Additional service charges (₹)<input id="mg-v" type="number" min="0" step="0.01"></label><label>GST rate (%)<input id="mg-g" type="number" min="0" max="40" step="0.01" value="18"></label></div><div class="row mt-12"><button class="btn s" data-mgcalc>Calculate</button></div><div id="mg-out" class="mt-12" aria-live="polite"></div></div>` : ''}`;
  },
  async products() {
    $('#view').innerHTML = `<h2>Products</h2><div class="glass panel"><label>Search<input id="pq" placeholder="name, brand, model or SKU"></label><div id="plist" class="tw"></div></div>`;
    const search = $('#pq'), list = $('#plist'); let sequence = 0;
    const canLeave = () => ![...list.querySelectorAll('[data-f]')].some(el => el.tagName === 'SELECT' ? [...el.options].some(o => o.selected !== o.defaultSelected) : el.value !== el.defaultValue) || confirm('Leave this page and discard unsaved product edits?');
    const load = async () => { const mine = ++sequence, result = await paged('/catalogue?limit=50&q=' + encodeURIComponent(search.value), 'admin-products'), { items } = result; if (sequence !== mine || !list.isConnected) return; list.innerHTML = `<table><tr><th>SKU</th><th>Product</th><th>List price (₹)</th><th>Price type</th><th>Price verified</th><th>Availability</th><th>Min qty</th><th>Datasheet</th><th></th></tr>${items.map(p => `<tr data-sku="${esc(p.sku)}"><td>${esc(p.sku)}</td><td>${esc(p.name)}<div class="muted">${esc(p.brand || '')} ${esc(p.model || '')}</div></td><td><input data-f="price" type="number" min="0" step="0.01" value="${p.list_price_paise == null ? '' : p.list_price_paise / 100}"></td><td><select data-f="pt" aria-label="Price type">${[['indicative', 'Indicative price'], ['quote_required', 'Quote required'], ['contact_availability', 'Contact for availability']].map(([v, l]) => `<option value="${v}"${p.price_type === v ? ' selected' : ''}>${l}</option>`).join('')}</select></td><td><input data-f="pv" type="date" aria-label="Price last verified" value="${esc(p.price_verified_on || '')}"></td><td><input data-f="av" value="${esc(p.availability || '')}"></td><td><input data-f="moq" type="number" min="1" max="10000" step="1" aria-label="Minimum order quantity" value="${p.min_order_qty || 1}"></td><td>${p.has_datasheet ? `<a class="btn s o" target="_blank" rel="noopener" href="/api/v1/catalogue/${encodeURIComponent(p.sku)}/datasheet">View</a> ` : ''}<button class="btn s o" data-ds="${esc(p.sku)}">${p.has_datasheet ? 'Replace' : 'Upload'}</button></td><td><button class="btn s" data-save="${esc(p.sku)}">Save</button></td></tr>`).join('')}</table>`; bindPaged(result, load, list.querySelector('table'), canLeave); };
    let h; $('#pq').addEventListener('input', () => { clearTimeout(h); h = setTimeout(load, 300); }); await load();
  },
  async support() {
    const sf = window.__tkS || '', af = window.__tkA || '', result = await paged('/admin/tickets' + (sf || af ? '?' + new URLSearchParams({ ...(sf ? { status: sf } : {}), ...(af ? { assigned: af } : {}) }) : ''), 'admin-support'), { items } = result;
    $('#view').innerHTML = `<h2>Support tickets</h2><div class="glass panel"><div class="form"><label>Status<select id="tkf-s"><option value="">All</option>${TKS.map(x => `<option value="${x}"${sf === x ? ' selected' : ''}>${esc(TKL[x] || x)}</option>`).join('')}</select></label><label>Assigned<select id="tkf-a"><option value="">Anyone</option><option value="me"${af === 'me' ? ' selected' : ''}>To me</option><option value="none"${af === 'none' ? ' selected' : ''}>Unassigned</option></select></label></div></div><div class="glass panel tw mt-16"><table><tr><th>Ticket</th><th>Type</th><th>Customer</th><th>Subject</th><th>Status</th><th>First reply</th><th>Assigned to</th><th>Updated</th><th></th></tr>${items.map(t => `<tr><td>${esc(t.number)}</td><td>${esc(CAT[t.category] || 'General')}</td><td>${esc(t.organisation || t.email)}</td><td>${esc(t.subject)}${t.priority === 'high' ? ' <span class="pill unpaid">high</span>' : ''}</td><td>${tpill(t.status)}</td><td>${{ met: '<span class="pill paid">On time</span>', late: '<span class="pill unpaid">Late</span>', overdue: '<span class="pill overdue">Overdue</span>', due: '<span class="muted">due ' + esc(when(t.due_at)) + '</span>', na: '–' }[t.sla] || '–'}</td><td>${esc(t.assigned_email || '–')}</td><td>${when(t.updated_at)}</td><td><button class="btn s o" data-tkt="${esc(t.id)}">Open</button></td></tr>`).join('') || '<tr><td colspan="8" class="muted">No tickets.</td></tr>'}</table></div>`;
    bindPaged(result, () => refreshPage('support'));
  },
  async audit() {
    const result = await paged('/admin/audit', 'admin-audit'), { items } = result;
    $('#view').innerHTML = `<h2>Audit log</h2><div class="glass panel tw"><table><tr><th>Time</th><th>Action</th><th>Entity</th><th>Actor</th></tr>${items.map(a => `<tr><td>${when(a.at)}</td><td>${esc(a.action)}</td><td>${esc(a.entity || '')} ${window.SRTSRefs?.html(a.entity_id || '', String(a.entity_id || '').slice(0, 13), "entity ID") ?? esc(String(a.entity_id || '').slice(0, 13))}</td><td>${window.SRTSRefs?.html(a.actor || '', String(a.actor || '').slice(0, 8), "actor ID") ?? esc(String(a.actor || '').slice(0, 8))}</td></tr>`).join('')}</table></div>`;
    bindPaged(result, () => refreshPage('audit'));
  },
};

async function openOrder(id) {
  const o = await api('GET', '/orders/' + id), w = can('order_manager'), v = x => esc(x || '');
  let mg = null; if (can('finance_manager')) { try { mg = await api('GET', `/admin/orders/${id}/margin`); } catch { mg = null; } } // internal; the server decides who may read it
  let pr = null; if (can('order_manager', 'finance_manager', 'auditor')) { try { pr = await api('GET', `/admin/orders/${id}/procurement`); } catch { pr = null; } } // internal only; the server decides who may read it
  pop(`<h3>Order ${window.SRTSRefs?.html(o.id, String(o.id).slice(0, 8), "order ID") ?? esc(String(o.id).slice(0, 8))} ${pill(o.status)}</h3><p class="muted">Payment: ${esc(o.payment_status)} · Total ${inr(o.total_paise)}</p>
  ${w ? `<section class="dl-sec"><h4>Dispatch and tracking (shown to the customer)</h4><div class="form"><label>Carrier / courier<input id="otc" maxlength="80" value="${v(o.carrier)}"></label><label>Tracking number<input id="otn" maxlength="80" value="${v(o.tracking_number)}"></label><label>Expected dispatch<input id="ods" type="date" value="${v(o.expected_dispatch_date)}"></label><label>Expected delivery<input id="odd" type="date" value="${v(o.expected_delivery_date)}"></label></div><div class="row mt-12"><button class="btn s o" data-otk="${esc(id)}">Save tracking details</button></div></section>
  ${o.next_statuses.length ? `<section class="dl-sec"><h4>Change status</h4><div class="form"><label>Move to<select id="ost">${o.next_statuses.map(s => `<option value="${esc(s)}">${esc(s.replace(/_/g, ' '))}</option>`).join('')}</select></label><label>Internal note (not shown to the customer)<input id="osn" maxlength="500"></label></div><div class="row mt-12"><button class="btn s" data-ost="${esc(id)}">Update status</button></div></section>` : ''}` : `<section class="dl-sec"><h4>Tracking</h4><p>${o.tracking_number ? `${v(o.carrier)} ${window.SRTSRefs?.html(o.tracking_number, o.tracking_number, "tracking number") ?? esc(o.tracking_number)}` : 'No tracking details yet.'}</p></section>`}
  <section class="dl-sec"><h4>History</h4><div class="tw"><table><tr><th>Status</th><th>When</th><th>By</th><th>Note</th></tr>${o.history.map(h => `<tr><td>${pill(h.status)}</td><td>${when(h.at)}</td><td>${esc(h.by || (h.at === o.created_at ? '' : 'System'))}</td><td>${esc(h.note || '')}</td></tr>`).join('')}</table></div></section>${pr ? `<section class="dl-sec">${procHtml(id, pr)}</section>` : ''}${mg ? `<section class="dl-sec"><h4>Gross margin (internal)</h4><p>${mg.cost_paise == null ? 'No purchase cost recorded for this order yet, so no margin can be shown.' : `${inr(mg.gross_profit_paise)} on ${inr(mg.revenue_ex_gst_paise)} excl. GST (${mg.margin_bps == null ? '–' : (mg.margin_bps / 100).toFixed(2) + '%'}), from ${mg.cost_rows} cost line(s).`}</p></section>` : ''}<div class="row"><button class="btn o" data-close>Close</button></div>`);
}
const pl = s => esc(String(s).replace(/_/g, ' '));
function procHtml(id, pr) {
  const wr = !!pr.vendors;
  return `<h4>Procurement (internal, never shown to customers)</h4><div class="tw"><table><tr><th>Supplier</th><th>Supplier SKU</th><th>PO ref.</th><th>Cost</th><th>Status</th><th>Confirmed</th><th>Supplier tracking</th><th></th></tr>${pr.items.map(p => `<tr><td>${esc(p.vendor_name || '–')}</td><td>${esc(p.supplier_sku || '')}</td><td>${esc(p.po_reference || '')}</td><td>${p.purchase_cost_paise == null ? '–' : inr(p.purchase_cost_paise)}</td><td>${pill(p.status)}${wr ? `<div class="row"><select aria-label="Procurement status" id="prs-${esc(p.id)}">${pr.statuses.map(s => `<option value="${esc(s)}"${s === p.status ? ' selected' : ''}>${pl(s)}</option>`).join('')}</select><button class="btn s o" data-prup="${esc(p.id)}" data-order="${esc(id)}">Update</button></div>` : ''}</td><td>${p.supplier_confirmed_at ? when(p.supplier_confirmed_at) : '–'}${wr ? `<div class="row"><button class="btn s o" data-prcf="${esc(p.id)}" data-on="${p.supplier_confirmed_at ? '' : '1'}" data-order="${esc(id)}">${p.supplier_confirmed_at ? 'Clear' : 'Mark confirmed'}</button></div>` : ''}</td><td>${esc(p.supplier_tracking_number || '')}</td><td>${p.vendor_id && p.status !== 'cancelled' ? `<a class="btn s o" target="_blank" rel="noopener" href="/api/v1/admin/procurement/${esc(p.id)}/po.pdf">Purchase order PDF</a>` : ''}${p.expected_dispatch_date ? `<div>Exp. ${esc(p.expected_dispatch_date)}</div>` : ''}${p.actual_dispatch_date ? `<div class="muted">Dispatched ${esc(p.actual_dispatch_date)}</div>` : ''}${p.received_on ? `<div class="muted">Received ${esc(p.received_on)}</div>` : ''}${p.note ? `<div class="muted">${esc(p.note)}</div>` : ''}</td></tr>`).join('') || '<tr><td colspan="8" class="muted">No procurement recorded yet.</td></tr>'}</table></div><h4 class="mt-16">Supplier invoices</h4><div class="tw"><table><tr><th>Supplier</th><th>Invoice</th><th>Date</th><th>Due</th><th>Amount (incl. GST)</th><th>Payment</th></tr>${(pr.invoices || []).map(i => `<tr><td>${esc(i.vendor_name || '–')}</td><td>${esc(i.invoice_number)}</td><td>${esc(i.invoice_date)}</td><td>${esc(i.due_date || '–')}${i.overdue ? ' <span class="pill overdue">Overdue</span>' : ''}</td><td>${inr(i.amount_paise)}${Number(i.gst_paise) ? `<div class="muted">GST ${inr(i.gst_paise)}</div>` : ''}</td><td>${i.paid_on ? `Paid ${esc(i.paid_on)}${i.payment_reference ? `<div class="muted">${esc(i.payment_reference)}</div>` : ''}` : (wr ? `<div class="row"><input aria-label="Payment reference" id="sir-${esc(i.id)}" maxlength="120" placeholder="Reference"><button class="btn s o" data-sipay="${esc(i.id)}" data-order="${esc(id)}">Mark paid</button></div>` : 'Unpaid')}</td></tr>`).join('') || '<tr><td colspan="6" class="muted">No supplier invoices recorded yet.</td></tr>'}</table></div>${wr && pr.items.some(p => p.vendor_id && p.status !== 'cancelled') ? `<h4 class="mt-16">Record supplier invoice</h4><div class="form"><label>Supplier order<select id="sip">${pr.items.filter(p => p.vendor_id && p.status !== 'cancelled').map(p => `<option value="${esc(p.id)}">${esc(p.vendor_name || '')} ${esc(p.po_reference || p.supplier_sku || '')}</option>`).join('')}</select></label><label>Invoice number<input id="sin" maxlength="120"></label><label>Invoice date<input id="sid" type="date"></label><label>Due date<input id="siu" type="date"></label><label>Amount (₹, incl. GST)<input id="sia" type="number" min="0" step="0.01"></label><label>of which GST (₹)<input id="sig" type="number" min="0" step="0.01"></label></div><div class="row mt-12"><button class="btn s" data-siadd="${esc(id)}">Record invoice</button></div>` : ''}${wr ? `<h4 class="mt-16">Add supplier order</h4><div class="form"><label>Supplier<select id="pvn"><option value="">– choose –</option>${pr.vendors.map(v => `<option value="${esc(v.id)}">${esc(v.name)}</option>`).join('')}</select></label><label>Supplier SKU<input id="psk" maxlength="120"></label><label>PO reference<input id="ppo" maxlength="120"></label><label>Purchase cost (₹, excl. GST)<input id="pco" type="number" min="0" step="0.01"></label><label>Expected dispatch<input id="ped" type="date"></label><label>Supplier tracking<input id="ptn" maxlength="120"></label><label>Internal note<input id="pnt" maxlength="1000"></label></div><div class="row mt-12"><button class="btn s" data-pradd="${esc(id)}">Add</button></div>` : ''}`;
}
async function openRfq(id) {
  const [r, q] = await Promise.all([api('GET', '/rfqs/' + id), api('GET', `/admin/rfqs/${id}/quotations`)]), w = can('quotation_manager');
  pop(`<h3>${esc(r.number)} ${pill(r.status)}</h3><p class="muted">The customer's request and your quotations for it.</p>
  <section class="dl-sec"><h4>Request</h4><dl class="kv"><div><dt>Deliver to</dt><dd>${esc(r.delivery_location)}</dd></div><div><dt>Place of supply</dt><dd>${esc(r.place_of_supply)}</dd></div><div><dt>GSTIN</dt><dd>${esc(r.gstin || '-')}</dd></div><div><dt>Installation</dt><dd>${r.installation ? 'Requested' : 'Not requested'}</dd></div>${r.notes ? `<div><dt>Notes</dt><dd>${esc(r.notes)}</dd></div>` : ''}</dl></section>
  <section class="dl-sec"><h4>Status and history</h4>${w && r.next_statuses.length ? `<div class="form"><label>Move to<select id="rst">${r.next_statuses.map(s => `<option value="${esc(s)}">${esc(s.replace(/_/g, ' '))}</option>`).join('')}</select></label><label>Internal note (not shown to the customer)<input id="rsn" maxlength="500"></label></div><div class="row mt-12"><button class="btn s" data-rst="${esc(id)}">Update status</button></div>` : ''}<div class="tw mt-12"><table><tr><th>Status</th><th>When</th><th>By</th><th>Note</th></tr>${r.history.map(h => `<tr><td>${pill(h.status)}</td><td>${when(h.at)}</td><td>${esc(h.by || (h.status === 'submitted' ? 'Customer' : '-'))}</td><td>${esc(h.note || '')}</td></tr>`).join('')}</table></div></section>
  <section class="dl-sec"><h4>Existing quotations</h4><div class="tw"><table><tr><th>Number</th><th>Status</th><th>Total</th><th>Notes</th><th></th></tr>${q.items.map(x => `<tr><td>${esc(x.number)}</td><td>${pill(x.status)}</td><td>${inr(x.total_paise)}</td><td>${x.revision_note ? `<div><strong>Customer asked:</strong> ${esc(x.revision_note)}</div>` : ''}${x.change_note ? `<div class="muted">Changes: ${esc(x.change_note)}</div>` : ''}${x.responded_at ? `<div class="muted">Responded ${when(x.responded_at)}</div>` : ''}</td><td class="row"><a class="btn s o" target="_blank" rel="noopener" href="/api/v1/quotations/${esc(x.id)}/pdf">PDF</a>${w && x.status === 'draft' ? `<button class="btn s" data-send="${esc(x.id)}">Send to customer</button>` : ''}</td></tr>`).join('') || '<tr><td colspan="5" class="muted">None yet.</td></tr>'}</table></div></section>
  ${w ? `<section class="dl-sec"><h4>Prepare a ${q.items.length ? 'revised ' : ''}quotation</h4><p class="muted">Enter unit prices excluding GST. GST rates and HSN/SAC come from the catalogue and are calculated on the server.</p><div class="tw"><table><tr><th>Item</th><th>Qty</th><th>Unit price (₹)</th></tr>${r.items.map(i => `<tr data-sku="${esc(i.sku)}"><td>${esc(i.name)}<div class="muted">${esc(i.sku)}</div></td><td><input data-f="qty" type="number" min="1" value="${i.qty}"></td><td><input data-f="price" type="number" min="0" step="0.01" value="${i.list_price_paise == null ? '' : i.list_price_paise / 100}" placeholder="required"></td></tr>`).join('')}</table></div>
  <div class="form" id="qf"><label>Discount (₹)<input name="discount" type="number" min="0" step="0.01"></label><label>Installation charge (₹)<input name="install" type="number" min="0" step="0.01"></label><label>Delivery charge (₹)<input name="delivery" type="number" min="0" step="0.01"></label><label>Valid for (days)<input name="valid" type="number" min="1" max="90" value="15"></label><label>Hardware lead time (days)<input name="hw" type="number" min="0"></label><label>Installation time (days)<input name="inst" type="number" min="0"></label><label>Workmanship warranty (months)<input name="wm" type="number" min="0"></label><label>Attention (contact name)<input name="att"></label></div>
  <label class="mt-12">Notes for the customer (printed on the PDF)<input id="qnt" maxlength="1000"></label><label class="mt-12">Subject<input id="qs" placeholder="Supply, installation and configuration of …"></label>${q.items.length ? '<label class="mt-12">What changed in this revision (shown to the customer)<input id="qcn" maxlength="500"></label>' : ''}<div class="row mt-16"><button class="btn" data-make="${esc(id)}">Create draft quotation</button></div></section>` : ''}<div id="qmsg" class="msg" role="alert"></div><div class="row"><button class="btn o" data-close>Close</button></div>`);
}
const paise = v => Math.round(parseFloat(v) * 100);
async function makeQuote(id) {
  const lines = [...document.querySelectorAll('#dlg tr[data-sku]')].map(tr => ({ sku: tr.dataset.sku, qty: parseInt(tr.querySelector('[data-f=qty]').value, 10), unit_price_paise: paise(tr.querySelector('[data-f=price]').value) }));
  if (lines.some(l => !Number.isFinite(l.unit_price_paise) || !l.qty)) return toast('Enter a quantity and unit price for every item.');
  const v = n => document.querySelector(`#qf [name=${n}]`).value, body = { lines, valid_days: parseInt(v('valid'), 10) || 15 };
  for (const [k, n] of [['discount_paise', 'discount'], ['installation_charge_paise', 'install'], ['delivery_charge_paise', 'delivery']]) if (v(n)) body[k] = paise(v(n));
  for (const [k, n] of [['hardware_days', 'hw'], ['install_days', 'inst'], ['workmanship_months', 'wm']]) if (v(n)) body[k] = parseInt(v(n), 10);
  if (v('att')) body.attention = v('att'); if ($('#qs').value) body.subject = $('#qs').value; if ($('#qcn')?.value.trim()) body.change_note = $('#qcn').value.trim(); if ($('#qnt').value.trim()) body.notes = $('#qnt').value.trim();
  const c = await api('POST', `/admin/rfqs/${id}/quotations`, body); toast(`Draft ${c.number} created. Total ${inr(c.total_paise)}`); await openRfq(id);
}
function invoiceDialog(id) {
  const d = $('#dlg'); d.innerHTML = `<h3>Issue tax invoice</h3><p class="muted">An issued invoice cannot be edited or deleted.</p><form id="if" class="form"><label>Customer PO number<input name="po_no" maxlength="60"></label><label>PO date<input name="po_date" type="date"></label><label>Mode of transportation<input name="transport_mode" maxlength="60"></label><label>Delivery note / despatch details<input name="despatch_note" maxlength="300"></label></form><div class="row mt-16"><button class="btn" id="iok">Issue invoice</button><button class="btn o" id="ino">Cancel</button></div>`;
  openDlg(d); $('#ino').onclick = () => d.close();
  $('#iok').onclick = async () => { const f = Object.fromEntries([...new FormData($('#if'))].filter(([, v]) => v)); try { const r = await api('POST', `/admin/orders/${id}/invoice`, f); d.close(); toast(`Invoice ${r.number} issued`); go('orders'); } catch (e) { fail(e); } };
}
const nl = s => esc(s).replace(/\n/g, '<br>');
async function ticketDialog(id) {
  const [t, as] = await Promise.all([api('GET', '/tickets/' + id), can('support_engineer') ? api('GET', '/admin/ticket-assignees') : { items: [] }]), d = $('#dlg'), w = can('support_engineer');
  d.innerHTML = `<h3>${esc(t.number)} ${tpill(t.status)}</h3><p class="muted">${esc(t.subject)} · ${esc(t.organisation || '')} · ${esc(t.email)}${t.assigned_to ? ' · assigned to ' + esc(t.assigned_to.email) : ' · unassigned'}</p><div>${t.messages.map(m => `<div class="hit"><span><b>${m.staff ? 'Sri Ranga' : 'Customer'}</b> · ${when(m.created_at)}<br>${nl(m.body)}${m.file_id ? `<br><a target="_blank" rel="noopener" href="/api/v1/files/${esc(m.file_id)}">📎 ${esc(m.file_name)}</a>` : ''}</span></div>`).join('')}</div>`
    + (w && t.status !== 'closed' ? `<label class="mt-12">Reply to customer<textarea id="tr" rows="3" maxlength="5000"></textarea></label><div class="row my-12"><button class="btn" data-reply="${esc(id)}">Send reply</button></div><div class="form"><label>Status<select id="tst">${TKS.map(s => `<option value="${s}"${s === t.status ? ' selected' : ''}>${esc(TKL[s] || s)}</option>`).join('')}</select></label><label>Assigned to<select id="tas" data-was="${esc(t.assigned_to?.id || '')}"><option value="">Unassigned</option>${as.items.map(a => `<option value="${esc(a.id)}"${t.assigned_to?.id === a.id ? ' selected' : ''}>${esc(a.email)}</option>`).join('')}</select></label><label>Priority<select id="tpr">${['normal', 'high'].map(s => `<option ${s === t.priority ? 'selected' : ''}>${s}</option>`).join('')}</select></label></div><div class="row mt-12"><button class="btn o" data-tset="${esc(id)}">Update ticket</button><button class="btn o" data-close>Close</button></div>` : '<div class="row mt-12"><button class="btn o" data-close>Close</button></div>');
  if (!d.open) openDlg(d);
}
function dsDialog(sku) { const d = $('#dlg'); d.innerHTML = `<h3>Upload datasheet</h3><p class="muted">Official manufacturer PDF for ${esc(sku)}, up to 5 MB. Customers can download it from the product page.</p><label>PDF file<input id="dsf" type="file" accept=".pdf,application/pdf"></label><div class="row mt-16"><button class="btn" data-dsup="${esc(sku)}">Upload</button><button class="btn o" data-close>Close</button></div>`; openDlg(d); }
let curInv = '';
async function creditDialog(invId) {
  curInv = invId; const [inv, cn] = await Promise.all([api('GET', '/invoices/' + invId), api('GET', `/admin/invoices/${invId}/credit-notes`)]), d = $('#dlg'), rem = new Map(cn.remaining.map(r => [r.invoice_line_no, r.remaining_qty]));
  d.innerHTML = `<h3>Credit notes · ${esc(inv.number)}</h3>${cn.items.length ? `<div class="tw"><table><tr><th>Credit note</th><th>Total</th><th>Refund</th><th></th></tr>${cn.items.map(n => `<tr><td>${esc(n.number)}<div class="muted">${esc(n.reason)}</div></td><td>${inr(n.total_paise)}</td><td>${n.refund ? pill(n.refund.status) + (n.refund.reference ? `<div class="muted">${esc(n.refund.reference)}${n.refund.paid_on ? ' · ' + esc(n.refund.paid_on) : ''}</div>` : '') : n.failed_refund ? '<span class="err">last attempt failed</span>' : '<span class="muted">not refunded</span>'}</td><td><div class="row"><a class="btn s o" target="_blank" rel="noopener" href="/api/v1/credit-notes/${esc(n.id)}/pdf">PDF</a>${n.refund ? (n.refund.status === 'pending' && n.refund.provider !== 'razorpay' ? `<button class="btn s" data-rfrec="${esc(n.refund.id)}">Record refund sent</button><button class="btn s o" data-rfcan="${esc(n.refund.id)}">Cancel</button>` : '') : `<button class="btn s" data-refund="${esc(n.id)}">Refund ${inr(n.total_paise)}</button>`}</div></td></tr>`).join('')}</table></div>` : '<p class="muted">No credit notes yet.</p>'}
  <h3 class="mt-16">New credit note</h3><p class="muted">Enter the quantity to credit per line. GST is reversed proportionally and the original invoice is not changed.</p><div class="tw"><table><tr><th>Item</th><th>Invoiced</th><th>Left to credit</th><th>Credit qty</th></tr>${inv.lines.map(l => { const left = rem.get(l.line_no) ?? l.qty; return `<tr data-ln="${l.line_no}"><td>${esc(l.description)}</td><td>${l.qty}</td><td>${left}</td><td><input type="number" min="0" max="${left}" value="0" data-f="cq"></td></tr>`; }).join('')}</table></div>
  <label>Reason<input id="cnr" maxlength="300" placeholder="e.g. Goods returned, price correction"></label><div class="row mt-16"><button class="btn" data-cnmk="${esc(invId)}">Issue credit note</button><button class="btn o" data-close>Close</button></div>`;
  if (!d.open) openDlg(d);
}
document.addEventListener('change', e => { if (e.target.id === 'tkf-s') { window.__tkS = e.target.value; go('support'); } if (e.target.id === 'tkf-a') { window.__tkA = e.target.value; go('support'); } });
document.addEventListener('change', e => { if (e.target.id !== 'rgm' || !e.target.value) return; for (const [id, f] of [['rg1c', 'csv'], ['rg1p', 'pdf']]) { const a = document.getElementById(id); if (a) a.href = '/api/v1/admin/reports/gstr1?month=' + encodeURIComponent(e.target.value) + '&format=' + f; } });
document.addEventListener('click', async e => {
  const b = e.target.closest('button[data-open],button[data-send],button[data-make],button[data-apply],button[data-inv],button[data-save],button[data-cn],button[data-cnmk],button[data-refund],button[data-close],button[data-tkt],button[data-reply],button[data-tset],button[data-ds],button[data-dsup],button[data-rpt],button[data-mgcalc],button[data-rst],button[data-otr],button[data-ost],button[data-otk],button[data-pradd],button[data-prup],button[data-prcf]'); if (!b) return; b.disabled = true;
  try {
    const d = b.dataset;
    if (d.close !== undefined) $('#dlg').close();
    else if (d.tkt) await ticketDialog(d.tkt);
    else if (d.reply) { const body = $('#tr').value.trim(); if (!body) return toast('Please type a reply.'); await api('POST', `/tickets/${d.reply}/messages`, { body }); toast('Reply sent to the customer'); await ticketDialog(d.reply); }
    else if (d.tset) { const was = $('#tas').dataset.was || '', nowA = $('#tas').value; await api('PATCH', `/admin/tickets/${d.tset}`, { status: $('#tst').value, priority: $('#tpr').value, ...(nowA !== was ? { assigned_to: nowA || null } : {}) }); toast('Ticket updated'); await ticketDialog(d.tset); }
    else if (d.ds) dsDialog(d.ds);
    else if (d.dsup) { const f = $('#dsf').files[0]; if (!f) return toast('Choose a PDF first.'); if (f.size > 5 * 1024 * 1024) return toast('File is larger than 5 MB.'); const r = await fetch(`/api/v1/admin/products/${encodeURIComponent(d.dsup)}/datasheet`, { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/octet-stream', 'x-csrf-token': csrf, 'x-filename': encodeURIComponent(f.name) }, body: f }); const jj = await r.json().catch(() => ({})); if (!r.ok) throw Object.assign(new Error(jj.error || 'upload_failed'), { detail: jj.detail }); $('#dlg').close(); toast('Datasheet uploaded'); go('products'); }
    else if (d.cn) await creditDialog(d.cn);
    else if (d.cnmk) {
      const lines = [...document.querySelectorAll('#dlg tr[data-ln]')].map(tr => ({ invoice_line_no: +tr.dataset.ln, qty: parseInt(tr.querySelector('[data-f=cq]').value, 10) || 0 })).filter(l => l.qty > 0), reason = $('#cnr').value.trim();
      if (!lines.length) return toast('Enter a quantity for at least one line.'); if (reason.length < 3) return toast('Please enter a reason.');
      const r = await api('POST', `/admin/invoices/${d.cnmk}/credit-notes`, { reason, lines }); toast(`Credit note ${r.number} issued (${inr(r.total_paise)})`); await creditDialog(d.cnmk);
    } else if (d.refund) { const r = await api('POST', `/admin/credit-notes/${d.refund}/refund`); toast(r.manual ? 'Refund started. Send the money from your bank, then record the reference.' : 'Refund ' + r.status); await creditDialog(curInv); }
    else if (d.open) await openRfq(d.open);
    else if (d.otr) await openOrder(d.otr);
    else if (d.rpt !== undefined) await VIEWS.reports();
    else if (d.mgcalc !== undefined) { const v = id => $(id).value === '' ? undefined : paise($(id).value), body = { purchase_paise: v('#mg-p'), freight_paise: v('#mg-f'), other_cost_paise: v('#mg-o'), selling_paise: v('#mg-s') ?? 0, discount_paise: v('#mg-d'), service_paise: v('#mg-v'), gst_bps: Math.round(parseFloat($('#mg-g').value || '0') * 100) }; Object.keys(body).forEach(k => body[k] === undefined && delete body[k]); let r; try { r = await api('POST', '/admin/margin/calculate', body); } catch (e) { $('#mg-out').innerHTML = `<p class="msg err">${esc(e.message === 'discount_exceeds_selling' ? 'The discount is larger than the selling price.' : 'Please check the numbers.')}</p>`; return; } const p = b => b == null ? '–' : (b / 100).toFixed(2) + '%'; $('#mg-out').innerHTML = `<table><tr><td>Total procurement cost</td><td>${inr(r.procurement_cost_paise)}</td></tr><tr><td>Selling value excl. GST</td><td>${inr(r.selling_ex_gst_paise)}</td></tr><tr><td>GST</td><td>${inr(r.gst_paise)}</td></tr><tr><td>Selling value incl. GST</td><td>${inr(r.selling_incl_gst_paise)}</td></tr><tr><td><strong>Gross profit</strong></td><td><strong>${inr(r.gross_profit_paise)}</strong></td></tr><tr><td><strong>Margin</strong></td><td><strong>${p(r.margin_bps)}</strong></td></tr><tr><td>Markup on cost</td><td>${p(r.markup_bps)}</td></tr></table>`; }
    else if (d.pradd) { const t = { vendor_id: $('#pvn').value, supplier_sku: $('#psk').value.trim(), po_reference: $('#ppo').value.trim(), expected_dispatch_date: $('#ped').value, supplier_tracking_number: $('#ptn').value.trim(), note: $('#pnt').value.trim() }, body = Object.fromEntries(Object.entries(t).filter(([, v]) => v)); if ($('#pco').value !== '') body.purchase_cost_paise = paise($('#pco').value); if (!Object.keys(body).length) return toast('Enter at least one detail.'); await api('POST', `/admin/orders/${d.pradd}/procurement`, body); toast('Supplier order added'); await openOrder(d.pradd); }
    else if (d.siadd) { if (!$('#sin').value.trim() || !$('#sid').value || $('#sia').value === '') return toast('Enter the invoice number, date and amount.'); const body = { invoice_number: $('#sin').value.trim(), invoice_date: $('#sid').value, amount_paise: paise($('#sia').value) }; if ($('#siu').value) body.due_date = $('#siu').value; if ($('#sig').value !== '') body.gst_paise = paise($('#sig').value); await api('POST', `/admin/procurement/${$('#sip').value}/invoices`, body); toast('Supplier invoice recorded'); await openOrder(d.siadd); }
    else if (d.sipay) { const body = { paid_on: new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }) }, ref = $(`#sir-${d.sipay}`).value.trim(); if (ref) body.payment_reference = ref; await api('PATCH', `/admin/supplier-invoices/${d.sipay}`, body); toast('Marked as paid'); await openOrder(d.order); }
    else if (d.prup) { await api('PATCH', `/admin/procurement/${d.prup}`, { status: $(`#prs-${d.prup}`).value }); toast('Procurement updated'); await openOrder(d.order); }
    else if (d.prcf) { await api('PATCH', `/admin/procurement/${d.prcf}`, { supplier_confirmed: !!d.on }); toast('Procurement updated'); await openOrder(d.order); }
    else if (d.ost || d.otk) { const id = d.ost || d.otk, f = { carrier: $('#otc').value.trim(), tracking_number: $('#otn').value.trim(), expected_dispatch_date: $('#ods').value, expected_delivery_date: $('#odd').value }, t = Object.fromEntries(Object.entries(f).filter(([, v]) => v)); if (d.ost) { const sr = await api('PATCH', `/admin/orders/${id}/status`, { status: $('#ost').value, ...($('#osn').value.trim() ? { note: $('#osn').value.trim() } : {}), ...t }); toast('Order status updated' + (sr && sr.stock_not_issued && sr.stock_not_issued.length ? '. Stock was not reduced for ' + sr.stock_not_issued.join(', ') + ' (not enough on hand): check the Stock tab.' : '')); } else { await api('PATCH', `/admin/orders/${id}/tracking`, t); toast('Tracking details saved'); } await openOrder(id); }
    else if (d.rst) { await api('PATCH', `/admin/rfqs/${d.rst}/status`, { status: $('#rst').value, ...($('#rsn').value.trim() ? { note: $('#rsn').value.trim() } : {}) }); toast('RFQ status updated'); await openRfq(d.rst); }
    else if (d.make) await makeQuote(d.make);
    else if (d.send) { await api('POST', `/admin/quotations/${d.send}/send`); toast('Quotation sent to the customer'); await openRfq(document.querySelector('[data-make]')?.dataset.make || ''); }
    else if (d.apply) { const s = document.querySelector(`select[data-st="${d.apply}"]`).value; const sr = await api('PATCH', `/admin/orders/${d.apply}/status`, { status: s }); toast('Order updated' + (sr && sr.stock_not_issued && sr.stock_not_issued.length ? '. Stock was not reduced for ' + sr.stock_not_issued.join(', ') + ' (not enough on hand).' : '')); go('orders'); }
    else if (d.inv) invoiceDialog(d.inv);
    else if (d.save) { const tr = b.closest('tr'), pt = tr.querySelector('[data-f=pt]').value, p = tr.querySelector('[data-f=price]').value, pv = tr.querySelector('[data-f=pv]').value; if (pt === 'indicative' && p === '') return toast('Enter a price, or choose Quote required.'); await api('PUT', '/admin/products/' + encodeURIComponent(d.save), { list_price_paise: pt !== 'indicative' || p === '' ? null : paise(p), price_type: pt, price_verified_on: pv || null, availability: tr.querySelector('[data-f=av]').value || undefined, min_order_qty: Math.max(1, Math.floor(Number(tr.querySelector('[data-f=moq]').value) || 1)) }); toast('Product saved'); }
  } catch (er) { fail(er); } finally { b.disabled = false; }
});
// The authenticated shell is revealed only after all its local scripts have
// built the navigation, identity and responsive action row. A cached /me must
// not paint the legacy header while shell.js is still loading.
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot, { once: true });
else boot();
