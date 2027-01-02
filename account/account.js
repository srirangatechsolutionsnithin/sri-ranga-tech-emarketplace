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
const day = d => new Date(d).toLocaleDateString('en-IN', { dateStyle: 'medium' });
// Signed-in profile and planning state is private to the authenticated account.
let accountWorkspace = {}, workspaceOwner = null;
async function loadWorkspace() {
  const owner = me?.id; if (!owner) return;
  try { const w = await api('GET', '/me/workspace'); if (me?.id === owner) { accountWorkspace = w; workspaceOwner = owner; window.dispatchEvent(new Event('srts-logo')); } }
  catch { if (workspaceOwner !== owner) accountWorkspace = {}; }
}
async function saveWorkspace(kind, value) {
  const owner = me?.id; if (!owner || workspaceOwner !== owner) throw Error('workspace_unavailable');
  const r = await api('PUT', '/me/workspace/' + kind, { value, revision: accountWorkspace[kind]?.revision ?? 0 });
  if (owner !== me?.id) throw Error('account_changed');
  accountWorkspace[kind] = r; return r;
}
window.srtsLogo = {
  get() { return me?.id && workspaceOwner === me.id ? accountWorkspace.logo?.value || null : null; },
  async set(v) { await saveWorkspace('logo', v); window.dispatchEvent(new Event('srts-logo')); return true; },
  async clear() { await saveWorkspace('logo', null); window.dispatchEvent(new Event('srts-logo')); }
};
// The page's Content-Security-Policy allows data: images but not blob: ones, so the file is read as a data URL (never an object URL) before it is drawn.
const readDataUrl = file => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result)); r.onerror = () => no(new Error('That file could not be read.')); r.readAsDataURL(file); });
const loadImage = src => new Promise((ok, no) => { const im = new Image(); im.onload = () => ok(im); im.onerror = () => no(new Error('That file could not be read as an image. Try a PNG or JPG.')); im.src = src; });
const logoFromFile = async file => {
  if (!/^image\/(png|jpeg|webp)$/.test(file.type)) throw new Error('Choose a PNG, JPG or WebP image.');
  if (file.size > 5 * 1024 * 1024) throw new Error('That image is over 5 MB. Choose a smaller one.');
  const im = await loadImage(await readDataUrl(file)), r = Math.min(1, 256 / Math.max(im.width, im.height)), c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(im.width * r)); c.height = Math.max(1, Math.round(im.height * r)); c.getContext('2d').drawImage(im, 0, 0, c.width, c.height);
  let d = c.toDataURL('image/png'); if (d.length > 300000) d = c.toDataURL('image/jpeg', 0.85); return d;
};
const STATES = { '29': 'Karnataka', '27': 'Maharashtra', '33': 'Tamil Nadu', '36': 'Telangana', '32': 'Kerala', '37': 'Andhra Pradesh', '07': 'Delhi', '24': 'Gujarat', '09': 'Uttar Pradesh', '19': 'West Bengal', '08': 'Rajasthan', '03': 'Punjab', '06': 'Haryana', '23': 'Madhya Pradesh', '21': 'Odisha', '10': 'Bihar', '30': 'Goa' };
const stateOpts = sel => Object.entries(STATES).map(([k, v]) => `<option value="${k}" ${k === sel ? 'selected' : ''}>${v}</option>`).join('');
const CAT = { general: 'General', installation: 'Installation', amc: 'AMC', warranty: 'Warranty' };
const TABS = { home: 'Home', new: 'Request a quote', rfqs: 'My requests', quotes: 'Quotations', orders: 'Orders', invoices: 'Invoices', support: 'Support', profile: 'Profile' };
let csrf = '', me = null, tab = 'home', items = [];
async function api(method, path, body) {
  const liveRead = method === 'GET' ? window.SRTS_LIVE?.captureRead() : null;
  const owner = me?.id;
  const r = await fetch('/api/v1' + path, { method, credentials: 'same-origin', headers: { 'content-type': 'application/json', ...(csrf ? { 'x-csrf-token': csrf } : {}), ...(me?.id ? { 'x-workspace-account': me.id } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  let j = null; try { j = await r.json(); } catch { /* empty */ }
  if (r.ok) window.SRTS_LIVE?.assertRead(liveRead);
  if (!r.ok) { if ((r.status === 401 && (j?.error === 'unauthenticated' || j?.error === 'unauthorized') || j?.error === 'account_changed') && !path.startsWith('/auth') && path !== '/me') { showAuth(); amsg('Your session has expired. Please sign in again.'); } throw Object.assign(new Error(j?.error || 'error_' + r.status), { detail: j?.detail }); }
  if (owner && owner !== me?.id) throw Error('account_changed');
  return j;
}
const openDlg = d => { const h = d.querySelector('h3'); if (h) { h.id = 'dlgt'; d.setAttribute('aria-labelledby', 'dlgt'); } if (!d.open) d.showModal(); };
// A modal <dialog> sits in the browser's top layer, above the fixed toast, so a message raised while a dialog is open would be invisible. While one is open, show the message inside it instead.
const dlgMsg = (dlg, m) => { let n = dlg.querySelector('.dlg-msg'); if (!n) { n = document.createElement('p'); n.className = 'dlg-msg'; n.setAttribute('role', 'alert'); dlg.insertBefore(n, dlg.firstChild); } n.textContent = m; n.hidden = false; if (n.scrollIntoView) n.scrollIntoView({ block: 'nearest' }); clearTimeout(n.h); n.h = setTimeout(() => { n.hidden = true; }, 8000); };
const toast = m => { const dlg = document.querySelector('dialog[open]'); if (dlg) return dlgMsg(dlg, m); const t = $('#toast'); t.textContent = m; t.classList.add('on'); clearTimeout(toast.h); toast.h = setTimeout(() => t.classList.remove('on'), 2800); };
const isNet = e => !!e && e.name === 'TypeError'; // fetch rejects with a TypeError when the network is down
const fail = e => toast(isNet(e) ? 'Network problem. Check your connection and try again.' : (ERR[e.message] || 'Error: ' + e.message) + (e.detail ? ' (' + [].concat(e.detail).map(x => x && typeof x === 'object' && x.min_order_qty ? x.sku + ': minimum ' + x.min_order_qty : x).join('; ') + ')' : ''));
const TKL = { pending_customer: 'waiting for customer', waiting_supplier: 'waiting for supplier', in_progress: 'in progress' }, tpill = s => `<span class="pill ${esc(s)}">${esc(TKL[s] || String(s).replace(/_/g, ' '))}</span>`;
const pill = s => `<span class="pill ${esc(s)}">${esc(String(s).replace(/_/g, ' '))}</span>`;
const amsg = (m, ok) => { const e = $('#amsg'); e.textContent = m; e.className = 'msg ' + (ok ? 'ok' : 'err'); };
// The second step is revealed only by the server's MFA challenge. Credentials
// remain in the form until verification, never in browser storage or a URL.
function setLoginMfa(on, recovery = false) {
  const box = $('#customer-mfa-login'), form = $('#f-login'), code = form.elements.totp, backup = form.elements.backup_code;
  $('#customer-credentials').hidden = on;
  $('#auth .login .tabs').hidden = on;
  box.hidden = !on;
  $('#customer-mfa-email').textContent = on ? form.elements.email.value : '';
  $('#customer-totp-label').hidden = recovery; $('#customer-backup-label').hidden = !recovery;
  code.disabled = !on || recovery; backup.disabled = !on || !recovery;
  code.required = !code.disabled; backup.required = !backup.disabled;
  if (code.disabled) code.value = ''; if (backup.disabled) backup.value = '';
  $('#customer-mfa-switch').textContent = recovery ? 'Use authenticator code instead' : 'Use a recovery code instead';
  $('#customer-mfa-hint').textContent = recovery ? 'Enter one unused recovery code saved when you set up two-factor authentication.' : 'Enter the 6-digit code from your authenticator app.';
}
$('#customer-mfa-switch').addEventListener('click', () => { amsg(''); setLoginMfa(true, !$('#f-login [name=totp]').disabled); $('#customer-mfa-login input:not([disabled])')?.focus(); });
$('#customer-mfa-back').addEventListener('click', () => { amsg(''); setLoginMfa(false); $('#f-login [name=password]').value = ''; $('#f-login [name=password]').focus(); });
function showAuth(which = 'login') { 
  setLoginMfa(false); $('#f-login [name=password]').value = ''; if ($('#customer-mfa-after-login')) $('#customer-mfa-after-login').checked = false; accountWorkspace = {}; workspaceOwner = null; items = []; lost = []; basketRevision = null; basketDirty = false; basketChain = Promise.resolve(); ++navSeq; 
  const dialog = $('#dlg'); if (dialog?.open) dialog.close(); if (dialog) dialog.textContent = ''; $('#view').textContent = ''; $('#app').hidden = true; $('#auth').hidden = false; csrf = ''; me = null; document.querySelectorAll('[data-form]').forEach(f => { f.hidden = f.dataset.form !== which; }); document.querySelectorAll('.tabs button').forEach(b => { const on = b.dataset.a === which; b.classList.toggle('on', on); b.setAttribute('aria-selected', String(on)); }); }
document.querySelector('.tabs').addEventListener('click', e => { const b = e.target.closest('[data-a]'); if (b) { amsg(''); showAuth(b.dataset.a); } });
const ERR = { invalid_credentials: 'Email or password is incorrect, or the email is not verified yet.', account_locked: 'Too many attempts. Try again in 15 minutes.', rate_limited: 'Too many attempts. Please wait a few minutes.', weak_password: 'That password is too weak.', mfa_required: 'This is a staff account. Taking you to the Admin sign-in…', mfa_not_enrolled: 'This is a staff account. Taking you to the Admin sign-in…', invalid_token: 'This link is invalid or has expired.' };
Object.assign(ERR, { below_min_qty: 'Some items are below their minimum order quantity. Raise the quantity and try again.', unknown_sku: 'One or more items are no longer available. Please review your list.', csrf: 'Your session changed. Please refresh the page and try again.', invalid_request: 'Please check the details you entered.', error_500: 'The server could not complete that. Please try again.', customer_mfa_required: 'Enter the code from your authenticator app or a recovery code.', invalid_mfa_code: 'That code is invalid or already used. Try a fresh code.', mfa_setup_expired: 'Setup expired. Close this dialog and start again.', mfa_encryption_unavailable: 'Authenticator setup is not available yet. Contact support.', workspace_conflict: 'Your account was updated on another device. Reload the latest saved state before editing.', workspace_unavailable: 'Your account workspace could not be loaded. Refresh and try again.', account_changed: 'Your signed-in account changed. Refresh and sign in again.' });
let authBusy = false;
document.querySelectorAll('[data-form]').forEach(f => f.addEventListener('submit', async e => {
  e.preventDefault();
  if (authBusy) return;
  const v = Object.fromEntries([...new FormData(f)].filter(([, x]) => x)), k = f.dataset.form;
  const controls = [...f.querySelectorAll('button'), ...document.querySelectorAll('#auth .tabs button')], disabled = controls.map(b => b.disabled);
  authBusy = true; controls.forEach(b => b.disabled = true); amsg('');
  try {
    if (k === 'login') { const setupMfa = !!$('#customer-mfa-after-login')?.checked; const explicit = !setupMfa && new URLSearchParams(location.search).get('next'); const target = SRTSPageRoutes.readPortal('account'); const nx = explicit || (/^\/account\/[^/]+$/.test(location.pathname) ? SRTSPageRoutes.portalPath('account',target.tab,target) : null); const r = await api('POST', '/auth/login', nx ? { ...v, next: nx } : v); f.reset(); setLoginMfa(false); if (r.redirect && new URL(r.redirect, location.origin).pathname !== location.pathname) { location.assign(r.redirect); return; } await boot(setupMfa, true); }
    else if (k === 'register') { if (v.gstin) v.gstin = v.gstin.toUpperCase(); await api('POST', '/auth/register', { ...v, ...( $('#customer-mfa-register')?.checked ? { mfa_setup_requested: true } : {} ) }); f.reset(); amsg('Thanks. If this email can be registered, we have sent a verification link. Please open it, then sign in.', true); }
    else if (k === 'forgot') { await api('POST', '/auth/password-reset/request', v); amsg('If that email is registered, a reset link is on its way.', true); }
    else if (k === 'reset') { await api('POST', '/auth/password-reset/confirm', { token: location.hash.split('=')[1], password: v.password }); history.replaceState(null, '', location.pathname); showAuth('login'); amsg('Password updated. Please sign in.', true); }
  } catch (er) {
    if (k === 'login' && er.message === 'customer_mfa_required') {
      setLoginMfa(true); $('#f-login [name=totp]').focus(); return;
    }
    if (k === 'login' && (er.message === 'mfa_required' || er.message === 'mfa_not_enrolled')) { f.reset(); setLoginMfa(false); setTimeout(() => location.assign('/admin/'), 1500); }
    const verifying = k === 'login' && !$('#customer-mfa-login').hidden;
    if (verifying) { const factor = $('#customer-mfa-login input:not([disabled])'); if (factor) { factor.value = ''; factor.focus(); } }
    amsg(verifying && er.message === 'invalid_credentials' ? 'Sign-in verification failed. Try a fresh code or go back to sign in again.' : ERR[er.message] || (er.detail ? [].concat(er.detail).join('; ') : 'Something went wrong. Please check your details.'));
  } finally { authBusy = false; controls.forEach((b,i) => b.disabled = disabled[i]); }
}));
async function boot(setupMfa = false, signedIn = false) {
  try {
    me = await api('GET', '/me');
    if (me.role !== 'customer') { location.replace('/admin/'); return; } // staff belong in the admin dashboard (same session, same origin)
    csrf = me.csrfToken; setLoginMfa(false); await loadWorkspace(); if (!me) return; $('#auth').hidden = true; $('#app').hidden = false; $('#who').textContent = me.organisation || me.email;
    $('#nav').innerHTML = Object.entries(TABS).map(([k, v]) => `<button data-tab="${k}">${v}</button>`).join(''); const requested = SRTSPageRoutes.readPortal('account');
    try { if (sessionStorage.getItem('sr_next') === 'new') { sessionStorage.removeItem('sr_next'); if (!requested.legacy && location.pathname === '/account/') requested.tab = 'new'; } } catch { /* private mode */ }
    tab = Object.hasOwn(TABS, requested.tab) ? requested.tab : 'home';
    go(tab, { replace:true, section:requested.section, filter:'' }); window.askJoin?.();
    if (signedIn && !me.mfa_enabled && (setupMfa || me.mfa_setup_requested)) { const owner = me.id; await navChain; if (me?.id === owner && !document.querySelector('dialog[open]')) showCustomerMfa().catch(fail); }
  } catch { showAuth(); }
}
async function start() {
  const h = location.hash;
  if (h === '#digilocker=mfa_required') { history.replaceState(null, '', location.pathname); showAuth(); amsg('Two-factor authentication is enabled. Sign in with your password and authenticator or recovery code.'); return; }
  if (h.startsWith('#verify=')) { try { await api('POST', '/auth/verify-email', { token: h.slice(8) }); showAuth(); amsg('Email verified. You can sign in now.', true); } catch { showAuth(); amsg(ERR.invalid_token); } history.replaceState(null, '', location.pathname); return; }
  if (h.startsWith('#reset=')) { showAuth('reset'); return; }
  if (h.startsWith('#join=')) { const tok = h.slice(6); if (window.showJoin) await window.showJoin(tok); else await boot(); return; } // team.js has loaded before start()
  await boot();
}
$('#dlg').addEventListener('cancel', e => { if (e.currentTarget.dataset.mfaConfirming) e.preventDefault(); });
$('#dlg').addEventListener('click', e => { const d = e.currentTarget, r = d.getBoundingClientRect(); if (!d.dataset.mfaConfirming && e.target === d && (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)) d.close(); }); // click on the dim backdrop closes the dialog
$('#out').onclick = async () => { await basketChain; if (basketDirty && !confirm('Your latest quote basket changes were not saved. Sign out anyway?')) return; try { await api('POST', '/auth/logout'); } catch (err) { if (err.message!=='unauthenticated') return toast('Could not sign out. Please retry.'); } showAuth(); };
$('#nav').addEventListener('click', e => { const b = e.target.closest('[data-tab]'); if (b) go(b.dataset.tab, {}); });
let navSeq = 0, navChain = Promise.resolve(); // screens are drawn one after another, so a slower, older tab can never overwrite a newer one (and a tab clicked past before it started is skipped)
function go(t, routeOptions = {}) { if (!me || !Object.hasOwn(VIEWS, t) || ![...$('#nav').querySelectorAll('[data-tab]')].some(b => b.dataset.tab === t)) return; SRTSPageRoutes.writePortal('account', t, routeOptions); const same = tab === t && !!$('#view').children.length; tab = t; const mine = ++navSeq; document.querySelectorAll('#nav button').forEach(b => { const on = b.dataset.tab === t; b.classList.toggle('on', on); on ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current'); }); if (!same) $('#view').innerHTML = '<p class="muted loading" role="status">Loading…</p>'; navChain = navChain.then(() => mine === navSeq ? VIEWS[t]() : null).catch(e => { if (mine === navSeq) $('#view').innerHTML = `<p class="err">Could not load: ${esc(e.message)}</p>`; }); }
// Back/Forward and legacy email/bookmark links use the same authorized view dispatcher.
function routeFromHistory() {
  if (!me || $('#app').hidden) return;
  const route = SRTSPageRoutes.readPortal('account');
  if (location.hash.includes('=') && !route.legacy) return;
  const allowed = [...$('#nav').querySelectorAll('[data-tab]')].map(b => b.dataset.tab);
  if (!allowed.length) return;
  const target = allowed.includes(route.tab) ? route.tab : allowed[0];
  go(target, { replace:true, section:target===route.tab?route.section:'', workflow:target===route.tab?route.workflow:'', filter:target===route.tab?route.filter:'' });
}
addEventListener('popstate', routeFromHistory);
addEventListener('hashchange', () => { if (SRTSPageRoutes.readPortal('account').legacy) routeFromHistory(); });
// Sub-tabs inside a view (e.g. New request / Tickets): a tablist under the page header; switching only swaps the panel. The chosen tab is remembered in SUB so a live refresh or a Back button returns to it.
const SUB = {};
// Programmatic sub-tab change (e.g. show the list after saving): remember it and keep the address in step so a reload or Back lands on the same panel.
function pickSub(key, k) { SUB[key] = k; if (key === tab) SRTSPageRoutes.writePortal('account', key, { section: k, replace: true }); }
function subTabs(key, host, tabs, html, after) {
  const requested = SRTSPageRoutes.section();
  const has = k => tabs.some(t => t[0] === k), cur = has(requested) ? requested : has(SUB[key]) ? SUB[key] : tabs[0][0], bar = document.createElement('div'), panel = document.createElement('div');
  bar.className = 'subtabs'; bar.setAttribute('role', 'tablist'); panel.className = 'st-panel'; panel.setAttribute('role', 'tabpanel');
  bar.innerHTML = tabs.map(([k, label, n]) => `<button type="button" role="tab" id="st-${key}-${k}" data-st="${k}" aria-controls="st-${key}-p">${esc(label)}${n === undefined ? '' : `<span class="st-n">${esc(n)}</span>`}</button>`).join('');
  panel.id = `st-${key}-p`; host.replaceWith(bar); bar.after(panel);
  const paint = (k, focus, navigate = false) => {
    if (navigate && key === tab) SRTSPageRoutes.writePortal('account', tab, {section:k});
    SUB[key] = k; bar.querySelectorAll('[role=tab]').forEach(b => { const on = b.dataset.st === k; b.setAttribute('aria-selected', String(on)); b.tabIndex = on ? 0 : -1; if (on && focus) b.focus(); });
    panel.setAttribute('aria-labelledby', `st-${key}-${k}`); panel.innerHTML = html(k); if (after) after(k, panel);
  };
  bar.addEventListener('click', e => { const b = e.target.closest('[role=tab]'); if (b && b.dataset.st !== SUB[key]) paint(b.dataset.st, false, true); });
  bar.addEventListener('keydown', e => {
    const i = tabs.findIndex(t => t[0] === SUB[key]), n = e.key === 'ArrowRight' ? (i + 1) % tabs.length : e.key === 'ArrowLeft' ? (i + tabs.length - 1) % tabs.length : e.key === 'Home' ? 0 : e.key === 'End' ? tabs.length - 1 : -1;
    if (n >= 0) { e.preventDefault(); paint(tabs[n][0], true, true); }
  });
  paint(cur);
}
const table = (head, rows, empty) => `<div class="glass panel tw"><table><tr>${head.map(h => `<th>${h}</th>`).join('')}</tr>${rows.join('') || `<tr><td colspan="${head.length}" class="muted">${empty}</td></tr>`}</table></div>`;
const refreshPage = key => {
  const mine = navSeq;
  const task = navChain.then(() => mine === navSeq && tab === key ? VIEWS[key]() : null);
  navChain = task.catch(() => {});
  return task;
};
const paged = (path, key) => window.SRTSPages.fetchPage(api, path, key);
const bindPaged = (result, refresh, table = $('#view').querySelector('table')) => window.SRTSPages.bindPage(table, result, refresh);
window.addEventListener('pageshow', e => { if (e.persisted && me) checkAccountIdentity(); });
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && me) checkAccountIdentity(); });
async function checkAccountIdentity() {
  const owner=me?.id;if(!owner)return;
  try { const current=await api('GET','/me'); if (me?.id===owner&&current.id!==owner) { showAuth(); amsg('Your account changed. Please sign in again.'); } }
  catch(err) { if (me?.id===owner && ['unauthenticated','unauthorized','account_changed'].includes(err.message)) { showAuth(); amsg('Your session changed. Please sign in again.'); } }
}
const VIEWS = {
  async home() {
    const [r, q, o, i, t] = await Promise.all([api('GET', '/rfqs'), api('GET', '/quotations'), api('GET', '/orders'), api('GET', '/invoices'), api('GET', '/tickets')]);
    const wait = q.items.filter(x => x.status === 'sent'), openTk = t.items.filter(x => !['resolved', 'closed'].includes(x.status)).length, saved = (await api('GET', '/basket').catch(() => ({ items: [] }))).items.filter(x => x.available !== false).length;
    const line = (main, sub, right, btn) => `<div class="hit"><span>${main}<div class="muted">${sub}</div></span><span class="row">${right}${btn}</span></div>`;
    $('#view').innerHTML = `<h2>Welcome${me.full_name ? ', ' + esc(me.full_name) : ''}</h2><p class="muted">${esc(me.organisation || me.email)}</p>
    <div class="grid">${[['Quote requests', r.items.length], ['Quotations awaiting your decision', wait.length], ['Orders', o.items.length], ['Invoices', i.items.length], ['Open support tickets', openTk]].map(([a, b]) => `<div class="glass tile"><b>${b}</b><span>${a}</span></div>`).join('')}</div>
    <div class="dash">
      <section class="glass panel" aria-label="Your saved list"><h3>Your list</h3>${saved ? `<p class="muted">${saved} ${saved === 1 ? 'item is' : 'items are'} saved from the shop and ready to request.</p><div class="row"><button class="btn" data-tab="new">Review and request a quote</button></div>` : `<p class="muted">Nothing saved yet. Browse the shop, add products or services to your quote, and they will wait for you here.</p><div class="row"><a class="btn o" href="/">Browse the shop</a><button class="btn o" data-tab="new">Search and add</button></div>`}</section>
      <section class="glass panel" aria-label="Awaiting your decision"><h3>Awaiting your decision</h3>${wait.length ? wait.slice(0, 5).map(x => line(esc(x.number), 'Valid until ' + day(x.valid_until), `<b>${inr(x.total_paise)}</b>`, `<button class="btn s o" data-quote="${esc(x.id)}">Review</button>`)).join('') : '<p class="muted">No quotations are waiting for you.</p>'}</section>
      <section class="glass panel" aria-label="Recent requests"><h3>Recent requests</h3>${r.items.length ? r.items.slice(0, 5).map(x => line(esc(x.number), day(x.created_at), pill(x.status), `<button class="btn s o" data-rfq="${esc(x.id)}">View</button>`)).join('') : '<p class="muted">You have not sent a request yet.</p>'}${r.items.length > 5 ? '<div class="row mt-12"><button class="btn s o" data-tab="rfqs">See all requests</button></div>' : ''}</section>
      <section class="glass panel" aria-label="Quick actions"><h3>Quick actions</h3><div class="row"><button class="btn" data-tab="new">Request a quote</button><button class="btn o" data-tab="support">Get support</button><button class="btn o" data-tab="profile">My profile</button><a class="btn o" href="tel:+918147719129">Call +91 81477 19129</a></div><p class="muted mt-12">Hardware is billed at transparent market cost, and every quotation is itemised with GST.</p></section>
    </div>`;
  },
  async new() {
    $('#view').innerHTML = `<h2>Request a quote</h2><div class="qwork"><section class="glass panel qfind" aria-label="Find products and services"><h3>Find products and services</h3><div class="form"><label>Search<input id="sq" maxlength="100" placeholder="e.g. 48-port switch, UniFi, firewall, AMC" autocomplete="off"></label><label>Show<select id="sk"><option value="">Products and services</option><option value="product">Products only</option><option value="service">Services only</option></select></label></div><div id="hits" aria-live="polite"></div></section><section class="glass panel qlist" id="lp" aria-label="Your list"><h3>Your list <span class="count" id="lc"></span></h3><div id="bnote" aria-live="polite"></div><div id="sel"></div>
    <div class="form"><label>Delivery location<input id="dl" required placeholder="Office address or area" value="${esc(me.billing_address || '')}"></label><label>Place of supply<select id="ps">${stateOpts(me.billing_state || '29')}</select></label><label>GSTIN (optional)<input id="gs" maxlength="15" value="${esc(me.gstin || '')}"></label><label><input id="in" type="checkbox"> Include installation</label></div>
    <label class="mt-12">Notes<textarea id="nt" rows="3" placeholder="Users, floors, existing equipment, deadlines"></textarea></label><div class="row mt-16"><button class="btn" id="send">Send request</button></div></section></div>`;
    await loadWorkspace(); if (!me || tab!=='new') return; const plan = readPlan(); if (plan) { $('#nt').value = plan; $('#bnote').insertAdjacentHTML('beforeend', '<p class="muted" role="status">We added your planning estimate to the notes. It is preliminary. Please review and edit it before sending.</p>'); }
    drawSel(); await loadBasket(); let h; $('#sq').addEventListener('input', () => { clearTimeout(h); h = setTimeout(search, 300); }); $('#sk').addEventListener('change', search); search();
  },
  async rfqs() { const result = await paged('/rfqs', 'account-rfqs'), { items: l } = result; $('#view').innerHTML = `<h2>My requests</h2>` + table(['Request', 'Status', 'Date', ''], l.map(r => `<tr><td>${esc(r.number)}</td><td>${pill(r.status)}</td><td>${day(r.created_at)}</td><td><button class="btn s o" data-rfq="${esc(r.id)}">View</button></td></tr>`), 'No requests yet.'); bindPaged(result, () => refreshPage('rfqs')); },
  async quotes() { const result = await paged('/quotations', 'account-quotes'), { items: l } = result; $('#view').innerHTML = `<h2>Quotations</h2>` + table(['Quotation', 'Request', 'Status', 'Total', 'Valid until', ''], l.map(q => `<tr><td>${esc(q.number)}</td><td>${esc(q.rfq_number)}</td><td>${pill(q.status)}</td><td>${inr(q.total_paise)}</td><td>${day(q.valid_until)}</td><td><button class="btn s ${q.status === 'sent' ? '' : 'o'}" data-quote="${esc(q.id)}">${q.status === 'sent' ? 'Review' : 'View'}</button></td></tr>`), 'No quotations yet. Once we send one it will appear here.'); bindPaged(result, () => refreshPage('quotes')); },
  async orders() { const [result, cfg] = await Promise.all([paged('/orders', 'account-orders'), api('GET', '/payments/config')]), { items: l } = result; $('#view').innerHTML = `<h2>Orders</h2>` + table(['Order', 'Total', 'Status', 'Payment', 'Invoice', 'Purchase order', 'Actions'], l.map(o => `<tr><td>${window.SRTSRefs?.html(o.id, String(o.id).slice(0, 8), "order ID") ?? esc(o.id)}</td><td>${inr(o.total_paise)}</td><td>${pill(o.status)}</td><td><div class="sr-payment-actions">${pill(o.payment_status)}${(cfg.enabled || cfg.manual) && o.status === 'pending_payment' && o.payment_status === 'unpaid' ? (o.pay_review === 'submitted' ? ` <button class="btn s o" data-pay="${esc(o.id)}">Payment under review</button>` : ` <button class="btn s" data-pay="${esc(o.id)}">Pay now</button>${o.pay_review === 'rejected' ? ' <span class="muted">last payment not confirmed</span>' : ''}`) : ''}</div></td><td>${o.invoice_id ? `<a class="btn s o" target="_blank" rel="noopener" href="/api/v1/invoices/${esc(o.invoice_id)}/pdf">${esc(o.invoice_number)}</a>` : '<span class="muted">Not issued yet</span>'}</td><td>${o.po_file_id ? `<a class="btn s o" target="_blank" rel="noopener" href="/api/v1/files/${esc(o.po_file_id)}">${esc(o.po_number || 'View PO')}</a> ` : ''}${o.status !== 'cancelled' ? `<button class="btn s o" data-po="${esc(o.id)}">Attach PO</button>` : ''}</td><td><button class="btn s o" data-order="${esc(o.id)}">Track</button></td></tr>`), 'No orders yet.') + `<p class="muted">${!cfg.enabled && cfg.manual ? 'Pay by UPI QR or bank transfer, then enter the bank reference. We check it against our bank account and confirm by email. By paying you accept our <a href="/legal/terms" target="_blank" rel="noopener">Terms</a> and <a href="/legal/refund-cancellation" target="_blank" rel="noopener">Refund, Cancellation and Returns Policy</a>.' : cfg.enabled ? 'Pay securely by UPI, card or net banking. Payment details are entered on Razorpay and never reach our servers. By paying you accept our <a href="/legal/terms" target="_blank" rel="noopener">Terms</a> and <a href="/legal/refund-cancellation" target="_blank" rel="noopener">Refund, Cancellation and Returns Policy</a>.' : 'Online payment is not enabled yet. Our team will contact you about payment after you accept a quotation.'}</p>`; bindPaged(result, () => refreshPage('orders')); },
  async invoices() {
    const [result, credits] = await Promise.all([paged('/invoices', 'account-invoices'), paged('/credit-notes', 'account-credits')]), { items: l } = result, { items: c } = credits;
    $('#view').innerHTML = `<h2>Invoices</h2>` + table(['Invoice', 'Date', 'Total', ''], l.map(i => `<tr><td>${esc(i.number)}</td><td>${day(i.issued_on)}</td><td>${inr(i.total_paise)}</td><td><a class="btn s o" target="_blank" rel="noopener" href="/api/v1/invoices/${esc(i.id)}/pdf">Download PDF</a></td></tr>`), 'No invoices yet.')
      + (c.length ? `<h2 class="mt-24">Credit notes</h2>` + table(['Credit note', 'Against invoice', 'Date', 'Amount', ''], c.map(n => `<tr><td>${esc(n.number)}</td><td>${esc(n.invoice_number)}</td><td>${day(n.issued_on)}</td><td>${inr(n.total_paise)}</td><td><a class="btn s o" target="_blank" rel="noopener" href="/api/v1/credit-notes/${esc(n.id)}/pdf">Download PDF</a></td></tr>` ), '') : '');
    const tables = $('#view').querySelectorAll('table'); bindPaged(result, () => refreshPage('invoices'), tables[0]); if (c.length) bindPaged(credits, () => refreshPage('invoices'), tables[1]);
  },
  async support() {
    const [result, { items: o }] = await Promise.all([paged('/tickets', 'account-support'), api('GET', '/orders')]), { items: t } = result;
    $('#view').innerHTML = `<h2>Support</h2><p class="muted">Raise a request or follow the tickets you have already sent.</p><div id="st-host"></div>`;
    subTabs('support', $('#st-host'), [['new', 'New request'], ['tickets', 'Your tickets', result.page_info?.total ?? t.length]], k => k === 'new' ? `<div class="glass panel"><h3>New request</h3><div class="form"><label>Request type<select id="tc"><option value="general">General support</option><option value="installation">Installation</option><option value="amc">AMC / maintenance</option><option value="warranty">Warranty</option></select></label><label>Subject<input id="ts" maxlength="200"></label><div class="sr-ref-field"><label>Related order (optional)<select id="to"><option value="">None</option>${o.map(x => `<option value="${esc(x.id)}">Order ${esc(x.id.slice(0, 8))}</option>`).join('')}</select></label><button type="button" class="btn s o sr-ref-select" data-sr-ref-select="to" disabled>Copy selected order ID</button></div></div><label class="mt-12">Message<textarea id="tb" rows="4" maxlength="5000"></textarea></label><div class="row mt-12"><button class="btn" id="tnew">Send</button></div></div>` : table(['Ticket', 'Type', 'Subject', 'Status', 'Updated', ''], t.map(x => `<tr><td>${esc(x.number)}</td><td>${esc(CAT[x.category] || 'General')}</td><td>${esc(x.subject)}</td><td>${tpill(x.status)}</td><td>${when(x.updated_at)}</td><td><button class="btn s o" data-tkt="${esc(x.id)}">Open</button></td></tr>`), 'No support requests yet.'), (k, panel) => { if (k === 'tickets') bindPaged(result, () => refreshPage('support'), panel.querySelector('table')); });
  },
  async profile() {
    me = await api('GET', '/me'); const v = k => esc(me[k] || ''), val = k => me[k] ? esc(me[k]) : '<span class="none">Not added</span>';
    await loadWorkspace(); if (!me) return; const logoSrc = window.srtsLogo.get(), initials = ((me.full_name || me.organisation || me.email || '?').split(/[^A-Za-z0-9]+/).filter(Boolean).slice(0, 2).map(w => w[0]).join('') || '?').toUpperCase();
    $('#view').innerHTML = `<h2>Profile</h2><p class="muted">These details appear on your quotations and invoices.</p>
    <div class="pro"><aside class="panel pro-card" aria-label="Saved profile"><div class="pro-hd"><input type="file" id="logo-in" class="logo-in" accept="image/png,image/jpeg,image/webp"><label for="logo-in" class="pro-edit" title="${logoSrc ? 'Change company logo' : 'Upload company logo'}"><span class="vh">${logoSrc ? 'Change company logo' : 'Upload company logo'}</span>${logoSrc ? `<span class="pro-av has-logo"><img src="${esc(logoSrc)}" alt="Company logo"></span>` : `<span class="pro-av">${esc(initials)}</span>`}<span class="pro-pen"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M17 3a2.85 2.85 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5z"/><path d="m15 5 4 4"/></svg></span></label><div><b>${esc(me.full_name || me.organisation || me.email)}</b><span>${esc(me.organisation && me.full_name ? me.organisation : me.email)}</span><small class="pro-hint" id="logo-msg" role="status">${logoSrc ? 'Click the logo to change it' : 'Click the picture to add your company logo'}${logoSrc ? ' · <button type="button" class="lnk" id="logo-rm">Remove</button>' : ''}</small></div></div>
      <div class="pro-chips"><span class="chip">${me.gstin ? 'GSTIN ' + esc(me.gstin) : 'No GSTIN added'}</span><span class="chip">${esc(STATES[me.billing_state] || STATES['29'])}</span></div>
      <dl class="kv"><div><dt>Contact name</dt><dd>${val('full_name')}</dd></div><div><dt>Organisation</dt><dd>${val('organisation')}</dd></div><div><dt>Email</dt><dd>${val('email')}</dd></div><div><dt>Phone</dt><dd>${val('phone')}</dd></div><div><dt>GSTIN</dt><dd>${val('gstin')}</dd></div><div><dt>Billing address</dt><dd>${val('billing_address')}${me.billing_pincode ? ', ' + esc(me.billing_pincode) : ''}</dd></div></dl></aside>
    <form id="pf" class="panel"><h3>Edit details</h3><div class="form"><label>Contact name<input name="full_name" value="${v('full_name')}"></label><label>Organisation<input name="organisation" value="${v('organisation')}"></label><label>Phone<input name="phone" value="${v('phone')}"></label><label>GSTIN<input name="gstin" maxlength="15" value="${v('gstin')}"></label><label>Billing state<select name="billing_state">${stateOpts(me.billing_state || '29')}</select></label><label>PIN code<input name="billing_pincode" pattern="\\d{6}" maxlength="6" value="${v('billing_pincode')}"></label></div><label class="mt-12">Billing address<textarea name="billing_address" rows="3">${v('billing_address')}</textarea></label><div class="row mt-12"><button class="btn">Save profile</button><span id="pfmsg" class="pf-ok" role="status" aria-live="polite"></span></div></form></div>`;
    const li = $('#logo-in'), lm = $('#logo-msg');
    // Offer the existing device logo as an explicit import, not an automatic upload.
    if (!logoSrc) try {
      const key='srts-logo:'+me.email, prior=localStorage.getItem(key);
      if(prior&&/^data:image\/(png|jpeg);base64,/.test(prior)) {
        const importer=document.createElement('button');importer.type='button';importer.className='btn s o';importer.textContent='Import device logo';lm.after(importer);
        importer.onclick=async()=>{if(!confirm('Import the company logo previously saved on this device?'))return;try{await window.srtsLogo.set(prior);localStorage.removeItem(key);await VIEWS.profile();}catch(err){fail(err);}};
      }
    } catch {}
    if (li) li.addEventListener('change', async () => { const f = li.files && li.files[0]; if (!f) return; try { const d = await logoFromFile(f); await window.srtsLogo.set(d); await VIEWS.profile(); const m = $('#logo-msg'); if (m) m.textContent = 'Logo updated'; } catch (er) { lm.textContent = er.message; lm.classList.add('bad'); } });
    const lr = $('#logo-rm'); if (lr) lr.addEventListener('click', async () => { try { await window.srtsLogo.clear(); await VIEWS.profile(); } catch (er) { fail(er); } });
  },
};
function updateCustomerMfa(enabled) {
  if (!me) return;
  me.mfa_enabled = enabled;
  if (enabled) me.mfa_setup_requested = false;
  const status = $('#customer-mfa-status'), button = $('#customer-mfa-manage');
  if (status) { status.textContent = enabled ? 'Enabled' : 'Not enabled'; status.dataset.enabled = String(enabled); }
  if (button) button.textContent = enabled ? 'Manage authenticator' : 'Set up authenticator';
}
async function showCustomerMfa() {
  const owner = me?.id, state = await api('GET', '/me/mfa'), d = $('#dlg');
  if (!owner || owner !== me?.id || d.open) return;
  updateCustomerMfa(state.enabled);
  const footer = '<div class="row mt-12"><button class="btn o" type="button" data-close>Close</button></div>';
  const draw = (content, allowDefer = false) => {
    d.innerHTML = '<h3>Two-factor authentication</h3>' + content + (allowDefer && me.mfa_setup_requested ? '<button type="button" class="btn o" id="mfa-defer">Set up later</button>' : '') + footer; openDlg(d);
    $('#mfa-defer')?.addEventListener('click', async () => { try { await api('POST', '/me/mfa/defer', {}); if (current()) { me.mfa_setup_requested = false; d.close(); } } catch (err) { if (current()) dlgMsg(d, ERR[err.message] || 'Could not save your preference. Try again.'); } });
  };
  const current = () => d.open && me?.id === owner;
  d.addEventListener('close', () => { d.textContent = ''; }, { once:true });
  const handle = (fn) => {
    const form = d.querySelector('form'); form.onsubmit = async e => {
      e.preventDefault(); const v = Object.fromEntries([...new FormData(form)].filter(([,x]) => x)), btn = form.querySelector('[type=submit]');
      btn.disabled = true; try { await fn(v); } catch (err) { if (current()) dlgMsg(d, ERR[err.message] || 'Could not complete this security change. Try again.'); } finally { btn.disabled = false; }
    };
  };
  if (state.enabled) {
    draw('<p class="muted">Two-factor authentication is enabled. To disable it, confirm your password and a fresh authenticator or unused recovery code. Other sessions will be signed out.</p><form><label>Current password<input name="password" type="password" autocomplete="current-password" required></label><label>Authenticator code<input name="totp" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" maxlength="6" required></label><label hidden>Recovery code<input name="backup_code" autocomplete="off" maxlength="19" disabled></label><button type="button" class="btn o s" id="mfa-use-backup">Use recovery code instead</button><div class="row mt-12"><button type="submit" class="btn o">Disable two-factor authentication</button></div></form>');
    const form = d.querySelector('form'), totp = form.elements.totp, backup = form.elements.backup_code;
    $('#mfa-use-backup').onclick = e => { const use = backup.disabled; totp.disabled = use; totp.required = !use; totp.closest('label').hidden = use; backup.disabled = !use; backup.required = use; backup.closest('label').hidden = !use; totp.value = backup.value = ''; e.target.textContent = use ? 'Use authenticator code instead' : 'Use recovery code instead'; };
    handle(async v => { if (!confirm('Disable two-factor authentication?')) return; await api('POST', '/me/mfa/disable', v); if (current()) { updateCustomerMfa(false); d.close(); toast('Two-factor authentication disabled.'); } });
    return;
  }
  if (!state.enrollment_available) { draw('<p class="muted">Secure authenticator setup has not been configured on the server yet. Please contact support or try again later. Your existing sign-in remains unchanged.</p>', true); return; }
  draw('<p class="muted">Confirm your password to create a private authenticator setup key.</p><form><label>Current password<input type="password" name="password" autocomplete="current-password" required></label><div class="row mt-12"><button class="btn" type="submit">Generate setup key</button></div></form>', true);
  handle(async v => {
    const setup = await api('POST', '/me/mfa/start', v); if (!current()) return;
    // No remote QR service or secret in a URL: this is an in-memory data
    // image produced by our authenticated setup endpoint.
    const qr = typeof setup.qr_image === 'string' && setup.qr_image.length < 524288 &&
      /^data:image\/svg\+xml;base64,[A-Za-z0-9+/]+={0,2}$/.test(setup.qr_image);
    draw(`<div class="mfa-setup">
      <p class="muted" id="mfa-setup-intro" tabindex="-1">Add your account in an authenticator app, then enter the code it generates.</p>
      <div class="mfa-setup-grid${qr ? ' has-qr' : ''}">
        ${qr ? `<section class="mfa-scan" aria-labelledby="mfa-scan-title"><h4 id="mfa-scan-title">Scan QR code</h4><div class="mfa-qr-frame"><img id="mfa-qr-image" src="${esc(setup.qr_image)}" alt="Authenticator setup QR code"></div><p class="muted">Open your authenticator app and scan this code.</p></section>` : ''}
        <section class="mfa-manual" aria-labelledby="mfa-manual-title"><h4 id="mfa-manual-title">${qr ? 'Or enter the setup key' : 'Enter the setup key'}</h4>
          <p class="muted">Choose a time-based account (6 digits, 30 seconds).</p>
          <div class="mfa-account"><span class="muted">Account name</span><strong>${esc(setup.issuer)} · ${esc(setup.account)}</strong></div>
          <label for="mfa-setup-key">Private setup key</label>
          <textarea id="mfa-setup-key" readonly rows="2" autocomplete="off" spellcheck="false" autocapitalize="off">${esc(setup.setup_key)}</textarea>
          <div class="row"><button type="button" class="btn o s" id="mfa-copy-key">Copy setup key</button><span class="muted" role="status" id="mfa-copy-status"></span></div>
          <p class="muted">Keep this key and QR code private. Setup expires in 10 minutes.</p>
        </section>
      </div>
      <form class="mfa-verify"><label>Authenticator code<input class="auth-code" name="totp" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" maxlength="6" required placeholder="000000"></label><button class="btn" type="submit">Verify and enable</button></form>
    </div>`);
    const image = d.querySelector('#mfa-qr-image');
    const loseQr = () => {
      if (!current() || !image?.isConnected) return;
      image.closest('.mfa-scan').remove();
      d.querySelector('.mfa-setup-grid').classList.remove('has-qr');
      d.querySelector('#mfa-manual-title').textContent = 'Enter the setup key';
    };
    if (image) {
      image.addEventListener('error', loseQr, { once: true });
      if (image.complete && !image.naturalWidth) loseQr();
    }
    d.querySelector('#mfa-copy-key').onclick = async () => {
      const key = d.querySelector('#mfa-setup-key'), status = d.querySelector('#mfa-copy-status');
      try {
        await navigator.clipboard.writeText(key.value);
        if (current() && status.isConnected) status.textContent = 'Copied';
      } catch {
        if (current() && key.isConnected) { key.focus(); key.select(); status.textContent = 'Select and copy the key manually.'; }
      }
    };
    // Move focus to the new setup view instead of leaving it on the removed password form.
    d.querySelector('#mfa-setup-intro').focus({ preventScroll: true });
    d.scrollTop = 0;
    handle(async code => {
      d.dataset.mfaConfirming = '1'; const close = d.querySelector('[data-close]'); if (close) close.disabled = true;
      let result;
      try { result = await api('POST','/me/mfa/confirm', code); }
      finally { delete d.dataset.mfaConfirming; if (close) close.disabled = false; }
      if (me?.id === owner) updateCustomerMfa(true); if (!current()) return;
      draw('<p><b>Two-factor authentication enabled.</b> Store these one-time recovery codes securely, separately from your password. They are displayed only once. Other sessions have been signed out.</p><label>Recovery codes<textarea readonly rows="8" autocomplete="off">' + esc(result.backup_codes.join('\n')) + '</textarea></label>');
    });
  });
}
// The storefront keeps its quote list in localStorage (key sr_cart). When both live on one domain, carry it over once.
// Uploads send the raw file bytes; the server checks the real file type, size and (optionally) scans for malware.
async function upload(path, file) {
  if (file.size > 5 * 1024 * 1024) throw new Error('file_too_large');
  const r = await fetch('/api/v1' + path, { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/octet-stream', 'x-csrf-token': csrf, 'x-filename': encodeURIComponent(file.name) }, body: file });
  const j = await r.json().catch(() => ({})); if (!r.ok) throw Object.assign(new Error(j.error || 'upload_failed'), { detail: j.detail }); return j;
}
const nl = s => esc(s).replace(/\n/g, '<br>');
async function showTicket(id) {
  const t = await api('GET', '/tickets/' + id), d = $('#dlg');
  d.innerHTML = `<h3>${esc(t.number)} ${tpill(t.status)}</h3><p class="muted">${esc(t.subject)}</p><div>${t.messages.map(m => `<div class="hit"><span><b>${m.staff ? 'Sri Ranga' : 'You'}</b> · ${when(m.created_at)}<br>${nl(m.body)}${m.file_id ? `<br><a target="_blank" rel="noopener" href="/api/v1/files/${esc(m.file_id)}">📎 ${esc(m.file_name)}</a>` : ''}</span></div>`).join('')}</div>`
    + (t.status === 'closed' ? '<p class="muted">This request is closed. Please open a new one if you need more help.</p>' : `<label class="mt-12">Reply<textarea id="tr" rows="3" maxlength="5000"></textarea></label><label>Attachment (PDF, PNG or JPG, max 5 MB)<input id="tf" type="file" accept=".pdf,.png,.jpg,.jpeg,application/pdf,image/png,image/jpeg"></label><div class="row mt-12"><button class="btn" data-reply="${esc(id)}">Send reply</button><button class="btn o" data-close>Close</button></div>`);
  if (!d.open) openDlg(d);
}
function poDialog(id) {
  const d = $('#dlg'); d.innerHTML = `<h3>Attach purchase order</h3><p class="muted">PDF, PNG or JPG, up to 5 MB. We use your PO number on the invoice.</p><label>PO number<input id="pon" maxlength="60"></label><label>File<input id="pof" type="file" accept=".pdf,.png,.jpg,.jpeg,application/pdf,image/png,image/jpeg"></label><div class="row mt-16"><button class="btn" data-poup="${esc(id)}">Upload</button><button class="btn o" data-close>Close</button></div>`; openDlg(d);
}
const loadRz = () => window.Razorpay ? Promise.resolve() : new Promise((ok, no) => { const s = document.createElement('script'); s.src = 'https://checkout.razorpay.com/v1/checkout.js'; s.onload = ok; s.onerror = () => no(new Error('checkout_unavailable')); document.head.appendChild(s); });
async function pay(id) {
  if (!(await api('GET', '/payments/config')).enabled && typeof window.manualPay === 'function') return window.manualPay(id); // no card gateway: UPI QR / bank transfer
  const g = await api('POST', `/orders/${id}/pay`); await loadRz();
  await new Promise((ok, no) => new window.Razorpay({ key: g.key_id, order_id: g.gateway_order_id, amount: g.amount_paise, currency: g.currency, name: g.name, description: g.description, prefill: g.prefill, theme: { color: '#D4811A' },
    handler: async r => { try { await api('POST', `/orders/${id}/pay/verify`, r); ok(); } catch (e) { no(e); } }, modal: { ondismiss: () => no(new Error('payment_cancelled')) } }).open());
  toast('Payment received. Thank you!'); go('orders');
}
let lost = [], sending = false, sseq = 0, basketRevision = null, basketChain = Promise.resolve(), basketDirty = false;
window.addEventListener('beforeunload',e=>{if(basketDirty&&me){e.preventDefault();e.returnValue='';}});
const LOST_WHY = { retired: 'is no longer sold', unknown_sku: 'is not in our catalogue' };
function persist() { return pushBasket(); }
function pushBasket() {
  const owner = me?.id, next = SRBasket.toList(SRBasket.fromList(items)); basketDirty = true;
  const task = basketChain.then(async () => {
    if (!owner || me?.id !== owner || basketRevision === null) throw Error('workspace_unavailable');
    const r = await api('PUT', '/basket', { items: next, revision: basketRevision });
    if (me?.id !== owner) throw Error('account_changed');
    basketRevision = r.revision ?? 0;
    if (r.rejected?.length) { lost = r.rejected; drawNote(); throw Error('unknown_sku'); }
    if (JSON.stringify(next) === JSON.stringify(SRBasket.toList(SRBasket.fromList(items)))) { basketDirty = false; drawNote(); }
    return true;
  });
  basketChain = task.catch(err => { if (me?.id === owner) { drawNote(ERR[err.message] || 'Your latest changes were not saved. Retry or reload the account basket.'); toast(ERR[err.message] || 'Quote basket not saved. Please retry.'); } return false; });
  return basketChain;
}
function readPlan() { const p = accountWorkspace.plan_note?.value; return typeof p === 'string' && p ? ('Preliminary planning estimate (not a confirmed specification): ' + p).slice(0, 2000) : ''; }
function drawNote(err) {
  const n = $('#bnote'); if (!n) return; n.querySelectorAll('[data-bn]').forEach(x => x.remove());
  if (err) n.insertAdjacentHTML('afterbegin', `<div class="glass panel" data-bn role="alert"><p class="err">${esc(err)}</p><div class="row"><button class="btn s o" data-retry-basket>Retry save</button><button class="btn s o" data-reload-basket>Reload saved list</button></div></div>`);
  if (Object.keys(SRBasket.read(localStorage)).length) n.insertAdjacentHTML('beforeend','<div class="glass panel" data-bn><p class="muted">This device also has a guest quote basket. Import it only if it is yours.</p><button class="btn s o" data-import-basket>Import device basket</button></div>');
  try { if (JSON.parse(localStorage.getItem(SRBasket.PLAN_KEY))?.text && !accountWorkspace.plan_note?.value) n.insertAdjacentHTML('beforeend','<div data-bn class="glass panel"><p class="muted">A guest planning note is available on this device.</p><button class="btn s o" data-import-plan>Import device planning note</button></div>'); } catch {}
  if (lost.length) n.insertAdjacentHTML('afterbegin', `<div class="glass panel" data-bn role="alert"><h3>Some items could not be kept</h3><ul>${lost.map(x => `<li>${esc(x.sku)} ${esc(LOST_WHY[x.reason] || 'could not be verified')}</li>`).join('')}</ul><p class="muted">Remove unavailable items or search for replacements.</p><button class="btn s o" data-dismiss-lost>Remove unavailable items</button></div>`);
}
async function loadBasket(discard = false) {
  await basketChain;
  if (basketDirty && !discard) { drawSel(); drawNote('Unsaved changes. Retry saving, or reload the account basket.'); return; }
  const owner = me?.id;
  try {
    const r = await api('GET', '/basket'); if (owner !== me?.id) return;
    items = r.items.filter(i => i.available !== false).map(i => ({ sku:i.sku,qty:i.qty,name:i.name || i.sku }));
    lost = r.items.filter(i => i.available === false); basketRevision = r.revision ?? 0; basketDirty = false; drawSel(); drawNote();
  } catch (err) { if (me?.id === owner) drawNote('We could not load your account basket. Reload the saved list before making changes.'); }
}
async function search() {
  const n = ++sseq, box = $('#hits'); if (!box) return; const q = $('#sq').value.trim().slice(0, 100), kind = $('#sk')?.value || '';
  box.innerHTML = '<p class="muted loading" role="status">Searching…</p>';
  try {
    const { items: l } = await api('GET', '/catalogue?limit=12&q=' + encodeURIComponent(q) + (kind ? '&kind=' + kind : '')); if (n !== sseq || !$('#hits')) return;
    box.innerHTML = l.map(p => `<div class="hit"><span>${esc(p.name)}<div class="muted">${esc(p.brand || p.kind)} · ${esc(p.sku)}${p.price_type === 'contact_availability' ? ' · contact us for availability' : p.quote_only ? ' · price on quotation' : ''}</div></span><button class="btn s o" data-add="${esc(p.sku)}" data-n="${esc(p.name)}">Add</button></div>`).join('') || (!q && !kind ? '<p class="muted" role="status">Our catalogue is not available to browse right now. Please describe what you need in the notes below and we will quote it, or contact us.</p>' : `<p class="muted">No products or services match “${esc(q)}”. Try fewer letters, a brand or model, or describe it in the notes.</p><div class="row"><button class="btn s o" data-browse-all>Show all items</button></div>`);
  } catch (er) { if (n !== sseq || !$('#hits')) return; box.innerHTML = `<p class="err" role="alert">Search is unavailable right now (${esc(isNet(er) ? 'network problem' : ERR[er.message] || er.message)}). This is not an empty result.</p><div class="row"><button class="btn s o" data-retry-search>Try again</button></div>`; }
}
function drawSel() { const lc = $('#lc'); if (lc) lc.textContent = items.length ? '(' + items.length + (items.length === 1 ? ' item)' : ' items)') : ''; $('#sel').innerHTML = items.length ? `<table class="sel-table"><tr><th>Item</th><th>Qty</th><th></th></tr>${items.map((x, i) => `<tr><td>${esc(x.name)}<div class="muted">${esc(x.sku)}</div></td><td><input type="number" min="1" max="10000" value="${x.qty}" data-qty="${i}"></td><td><button class="btn s o" data-del="${i}">Remove</button></td></tr>`).join('')}</table>` : '<p class="muted">Nothing added yet. Search above and press Add.</p>'; }
const rows = (l, k) => l.map(x => `<tr><td>${esc(x.description)}<div class="muted">HSN/SAC ${esc(x.hsn_sac || '')}</div></td><td>${x.qty}</td><td class="right">${inr(x.unit_paise)}</td><td>${x.gst_bps / 100}%</td><td class="right">${inr(x.qty * x.unit_paise)}</td></tr>`).join('');
async function showQuote(id) {
  const q = await api('GET', '/quotations/' + id), d = $('#dlg'), tax = q.cgst_paise + q.sgst_paise + q.igst_paise;
  d.innerHTML = `<h3>${esc(q.number)} ${pill(q.status)}</h3><p class="muted">Valid until ${day(q.valid_until)} · ${esc(q.payment_terms)}</p>${q.change_note ? `<p><strong>What changed:</strong> ${esc(q.change_note)}</p>` : ''}${q.revision_note ? `<p><strong>Your requested changes:</strong> ${esc(q.revision_note)}</p>` : ''}<div class="tw"><table><tr><th>Item</th><th>Qty</th><th class="right">Unit</th><th>GST</th><th class="right">Amount</th></tr>${rows(q.lines)}</table></div>
  <table><tr><td>Discount</td><td class="right">${inr(q.discount_paise)}</td></tr><tr><td>Taxable value</td><td class="right">${inr(q.taxable_paise)}</td></tr>${q.igst_paise ? `<tr><td>IGST</td><td class="right">${inr(q.igst_paise)}</td></tr>` : `<tr><td>CGST</td><td class="right">${inr(q.cgst_paise)}</td></tr><tr><td>SGST</td><td class="right">${inr(q.sgst_paise)}</td></tr>`}<tr class="tot"><td>Total (incl. ${inr(tax)} GST)</td><td class="right">${inr(q.total_paise)}</td></tr></table>
  <div class="row mt-16"><a class="btn o" target="_blank" rel="noopener" href="/api/v1/quotations/${esc(q.id)}/pdf">Open PDF</a>${q.status === 'sent' ? `<button class="btn" data-decide="accept" data-id="${esc(q.id)}">Accept quotation</button><button class="btn o" data-decide="revise" data-id="${esc(q.id)}">Request changes</button><button class="btn o" data-decide="reject" data-id="${esc(q.id)}">Decline</button>` : ''}<button class="btn o" data-close>Close</button></div>`; openDlg(d);
}
async function showOrder(id) {
  const o = await api('GET', '/orders/' + id), d = $('#dlg'), tr = o.tracking_number || o.carrier || o.expected_dispatch_date || o.expected_delivery_date;
  d.innerHTML = `<h3>Order ${window.SRTSRefs?.html(o.id, String(o.id).slice(0, 8), "order ID") ?? esc(o.id)} ${pill(o.status)}</h3>${tr ? `<table>${o.carrier ? `<tr><th>Carrier</th><td>${esc(o.carrier)}</td></tr>` : ''}${o.tracking_number ? `<tr><th>Tracking number</th><td>${window.SRTSRefs?.html(o.tracking_number, o.tracking_number, "tracking number") ?? esc(o.tracking_number)}</td></tr>` : ''}${o.expected_dispatch_date ? `<tr><th>Expected dispatch</th><td>${day(o.expected_dispatch_date)}</td></tr>` : ''}${o.expected_delivery_date ? `<tr><th>Expected delivery</th><td>${day(o.expected_delivery_date)}</td></tr>` : ''}</table>` : '<p class="muted">Tracking details will appear here once your order is dispatched.</p>'}<h3 class="mt-16">Progress</h3><table><tr><th>Status</th><th>When</th></tr>${o.history.map(h => `<tr><td>${pill(h.status)}</td><td>${when(h.at)}</td></tr>`).join('')}</table><div class="row mt-16"><button class="btn o" data-close>Close</button></div>`; openDlg(d);
}
async function showRfq(id) { const r = await api('GET', '/rfqs/' + id), d = $('#dlg'); d.innerHTML = `<h3>${esc(r.number)} ${pill(r.status)}</h3><p class="muted">Deliver to ${esc(r.delivery_location)}${r.installation ? ' · installation requested' : ''}</p><table><tr><th>Item</th><th>Qty</th></tr>${r.items.map(i => `<tr><td>${esc(i.name)}</td><td>${i.qty}</td></tr>`).join('')}</table><h3 class="mt-16">Progress</h3><table><tr><th>Status</th><th>When</th></tr>${(r.history || []).map(h => `<tr><td>${pill(h.status)}</td><td>${when(h.at)}</td></tr>`).join('')}</table><div class="row mt-16"><button class="btn o" data-close>Close</button></div>`; openDlg(d); }
document.addEventListener('input', e => { const i = e.target.dataset?.qty; if (i !== undefined && items[i]) { items[i].qty = Math.max(1, Math.min(10000, parseInt(e.target.value, 10) || 1)); persist(); } });
document.addEventListener('submit', async e => { if (e.target.id !== 'pf') return; e.preventDefault(); const v = Object.fromEntries([...new FormData(e.target)].filter(([, x]) => x)); if (v.gstin) v.gstin = v.gstin.toUpperCase(); try { await api('PATCH', '/me', v); toast('Profile saved'); await VIEWS.profile(); $('#who').textContent = me.organisation || me.email; const m = $('#pfmsg'); if (m) m.textContent = 'Saved at ' + new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }); } catch (er) { fail(er); } });
document.addEventListener('click', async e => {
  const b = e.target.closest('button'); if (!b) return; const d = b.dataset;
  try {
    if (d.close !== undefined && !$('#dlg').dataset.mfaConfirming) $('#dlg').close();
    else if (d.tab) go(d.tab);
    else if (d.add) { if (basketRevision === null) return toast('Load your saved list first.'); const x = items.find(i => i.sku === d.add); x ? x.qty++ : items.push({ sku: d.add, name: d.n, qty: 1 }); persist(); drawSel(); }
    else if (d.del !== undefined && b.hasAttribute('data-del')) { items.splice(+d.del, 1); persist(); drawSel(); }
    else if (d.dismissLost !== undefined) { const invalid = new Set(lost.map(x=>x.sku)); items = items.filter(x=>!invalid.has(x.sku)); lost = []; persist(); drawSel(); drawNote(); }
    else if (d.reloadBasket !== undefined) { if (!basketDirty || confirm('Discard unsaved basket changes and load the saved list?')) await loadBasket(true); }
    else if (d.retryBasket !== undefined) await pushBasket();
    else if (d.importBasket !== undefined) {
      if (basketRevision === null || basketDirty || !confirm('Import the quote basket saved on this device into your account?')) return;
      const map = SRBasket.merge(SRBasket.fromList(items), SRBasket.read(localStorage));
      const names = new Map(items.map(i=>[i.sku,i.name])); items = SRBasket.toList(map).map(i=>({...i,name:names.get(i.sku)||i.sku})); drawSel();
      if (await pushBasket()) { try { localStorage.removeItem(SRBasket.KEY); } catch {} await loadBasket(); }
    }
    else if (d.importPlan !== undefined) {
      if (!confirm('Import this device’s planning note into your account?')) return;
      const note=JSON.parse(localStorage.getItem(SRBasket.PLAN_KEY)); if (!note?.text) return;
      await saveWorkspace('plan_note', String(note.text).slice(0,2000)); try { localStorage.removeItem(SRBasket.PLAN_KEY); } catch {}
      const field=$('#nt'); if(field&&!field.value) field.value=readPlan(); drawNote();
    }
    else if (d.retrySearch !== undefined) await search();
    else if (d.browseAll !== undefined) { $('#sq').value = ''; if ($('#sk')) $('#sk').value = ''; await search(); }
    else if (d.po) poDialog(d.po);
    else if (d.poup) { const f = $('#pof').files[0]; if (!f) return toast('Choose a file first.'); b.disabled = true; await upload(`/orders/${d.poup}/po?po_number=${encodeURIComponent($('#pon').value.trim())}`, f); $('#dlg').close(); toast('Purchase order uploaded'); go('orders'); }
    else if (d.tkt) await showTicket(d.tkt);
    else if (d.reply) { const body = $('#tr').value.trim(), f = $('#tf').files[0]; if (!body) return toast('Please type a message.'); b.disabled = true; const file_id = f ? (await upload(`/tickets/${d.reply}/files`, f)).id : undefined; await api('POST', `/tickets/${d.reply}/messages`, { body, ...(file_id ? { file_id } : {}) }); toast('Reply sent'); await showTicket(d.reply); }
    else if (b.id === 'tnew') { const subject = $('#ts').value.trim(), body = $('#tb').value.trim(); if (subject.length < 3 || !body) return toast('Please add a subject and a message.'); b.disabled = true; const o = $('#to').value; const r = await api('POST', '/tickets', { subject, body, category: $('#tc').value, ...(o ? { order_id: o } : {}) }); toast(`Request ${r.number} sent. We will reply soon.`); pickSub('support', 'tickets'); go('support'); }
    else if (d.pay) { b.disabled = true; await pay(d.pay); }
    else if (d.rfq) await showRfq(d.rfq);
    else if (d.order) await showOrder(d.order);
    else if (d.quote) await showQuote(d.quote);
    else if (d.decide === 'revise' && !b.dataset.note) { b.parentElement.insertAdjacentHTML('beforebegin', '<label class="mt-12">What should we change?<textarea id="rvn" rows="3" maxlength="1000"></textarea></label>'); b.textContent = 'Send change request'; b.dataset.note = '1'; $('#rvn').focus(); }
    else if (d.decide) { const note = d.decide === 'revise' ? $('#rvn').value.trim() : ''; if (d.decide === 'revise' && note.length < 3) return toast('Please describe the changes you need.'); b.disabled = true; const r = await api('POST', `/quotations/${d.id}/respond`, { decision: d.decide, ...(note ? { note } : {}) }); $('#dlg').close(); toast(r.status === 'accepted' ? 'Quotation accepted. We will be in touch about payment.' : r.status === 'revision_requested' ? 'Change request sent. We will send a revised quotation.' : 'Quotation declined'); go(d.decide === 'accept' ? 'orders' : 'quotes'); }
    else if (b.id === 'send') {
      if (sending) return; if (basketRevision===null) return toast('Load your account basket first.'); if (basketDirty) return toast('Wait for your basket to save, or retry before sending the request.'); if (!items.length) return toast('Add at least one item first.');
      const body = { items: items.map(({ sku, qty }) => ({ sku, qty })), delivery_location: $('#dl').value.trim(), place_of_supply: $('#ps').value, installation: $('#in').checked };
      if ($('#gs').value.trim()) body.gstin = $('#gs').value.trim().toUpperCase(); if ($('#nt').value.trim()) body.notes = $('#nt').value.trim();
      if (body.delivery_location.length < 3) return toast('Please enter the delivery location.');
      sending = true; b.disabled = true; const label = b.textContent; b.textContent = 'Sending…';
      try {
        const r = await api('POST', '/rfqs', body); if (!r || !r.number) throw new Error('error_500'); // success is shown only once the server has returned an RFQ number
        const rest = SRBasket.removeSubmitted(SRBasket.fromList(items), body.items); items = SRBasket.toList(rest).map(i => ({ sku: i.sku, qty: i.qty, name: i.sku }));
        const cleared=await pushBasket(); if (!cleared) toast('Request sent. Your basket changed on another device; reload before requesting again.'); if (accountWorkspace.plan_note?.value) try { await saveWorkspace('plan_note', null); } catch { toast('Request sent; planning note could not be cleared.'); }
        toast(`Request ${r.number} sent. We will reply with a quotation.`); go('rfqs');
      } finally { sending = false; b.textContent = label; }
    }
  } catch (er) { fail(er); b.disabled = false; }
});
// The authenticated shell is revealed only after all its local scripts have
// built the navigation, identity and responsive action row. A cached /me must
// not paint the legacy header while shell.js is still loading.
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true });
else start();
