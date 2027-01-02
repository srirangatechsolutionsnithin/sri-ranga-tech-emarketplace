/* Storefront navigation: mega menus (hover on desktop, tap/keyboard everywhere), mobile drawer, filter rail default state. */
(() => {
  'use strict';
  const nav = document.getElementById('mainnav'), mnav = document.getElementById('mnav'), btn = document.getElementById('menu-btn');
  if (!nav) return;
  const items = [...nav.querySelectorAll('.mi')];
  const fine = () => !!(window.matchMedia && window.matchMedia('(hover:hover) and (pointer:fine) and (min-width:64rem)').matches);
  let timer = 0;

  const setOpen = (mi, on, focusTrigger) => {
    const t = mi.querySelector('.mt'), p = mi.querySelector('.mega');
    if (!t || !p) return;
    t.setAttribute('aria-expanded', String(on));
    p.hidden = !on;
    mi.classList.toggle('open', on);
    if (!on && focusTrigger) t.focus();
  };
  const closeAll = except => items.forEach(mi => { if (mi !== except) setOpen(mi, false); });
  const closeDrawer = () => { if (mnav) { mnav.classList.remove('open'); mnav.scrollTop = 0; } if (btn) btn.setAttribute('aria-expanded', 'false'); };

  items.forEach(mi => {
    const t = mi.querySelector('.mt');
    t.addEventListener('click', e => { /* with a mouse the menu is already open from hover: a click keeps it open; keyboard and touch toggle */ const on = (fine() && e.detail > 0) ? true : t.getAttribute('aria-expanded') !== 'true'; closeAll(mi); setOpen(mi, on); });
    mi.addEventListener('mouseenter', () => { if (!fine()) return; clearTimeout(timer); closeAll(mi); setOpen(mi, true); });
    mi.addEventListener('mouseleave', () => { if (!fine()) return; clearTimeout(timer); timer = setTimeout(() => setOpen(mi, false), 160); });
    mi.addEventListener('focusout', e => { if (fine() && !mi.contains(e.relatedTarget)) setOpen(mi, false); });
    mi.addEventListener('keydown', e => {
      if (e.key === 'Escape' && mi.classList.contains('open')) { e.preventDefault(); setOpen(mi, false, true); }
      else if (e.key === 'ArrowDown' && e.target === t) { e.preventDefault(); setOpen(mi, true); const a = mi.querySelector('.mega a'); if (a) a.focus(); }
    });
    mi.addEventListener('click', e => { if (e.target.closest('.mega a, .mega button')) { setOpen(mi, false); closeDrawer(); } });
  });
  document.addEventListener('click', e => { if (!e.target.closest('#mainnav')) closeAll(); });
  addEventListener('sr-page-route', () => { closeAll(); closeDrawer(); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') { const o = items.find(m => m.classList.contains('open')); if (o) { const had = o.contains(document.activeElement); setOpen(o, false, had); closeAll(); } } });

  if (btn && mnav) {
    btn.addEventListener('click', () => { const on = !mnav.classList.contains('open'); mnav.classList.toggle('open', on); btn.setAttribute('aria-expanded', String(on)); if (!on) closeAll(); mnav.scrollTop = 0; });
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && mnav.classList.contains('open') && !items.some(m => m.classList.contains('open'))) { closeDrawer(); btn.focus(); } });
  }
  nav.addEventListener('click', e => { const a = e.target.closest('a'); if (a && !a.closest('.mega')) closeDrawer(); });

  // filter rail: open on wide screens, collapsed behind a "Filters" summary on small ones
  const rail = document.getElementById('frail');
  if (rail && window.matchMedia) rail.open = window.matchMedia('(min-width:64rem)').matches;
})();

/* Signed-in state in the header: while the session cookie is valid the "My account / Sign in" button becomes the customer's
   organisation (or name) with their logo or initials, linking to the account. A guest or an expired session keeps "Sign in".
   Read-only: one GET /api/v1/me (same origin, cookie); nothing is stored or sent anywhere else. */
(() => {
  'use strict';
  const a = document.getElementById('nav-login'); if (!a || !window.fetch) return;
  const orig = a.innerHTML, href = a.getAttribute('href');
  const initials = t => { const w = String(t || '').split(/[^A-Za-z0-9]+/).filter(Boolean); return ((w[0] || '?')[0] + (w.length > 1 ? w[1][0] : '')).toUpperCase(); };
  const logo = () => window.SRAccountWorkspace?.logo || '';
  const out = () => { if (!a.classList.contains('in')) return; a.classList.remove('in'); a.innerHTML = orig; a.setAttribute('href', href); a.removeAttribute('aria-label'); a.removeAttribute('title'); };
  const paint = me => {
    const label = me.organisation || me.full_name || me.email || 'My account', home = typeof me.home === 'string' && /^\/[a-z]+\/?$/.test(me.home) ? me.home : '/account/';
    a.classList.add('in'); a.setAttribute('href', home); a.setAttribute('aria-label', 'My account: ' + label); a.title = 'Signed in as ' + (me.email || label) + '. Open my account';
    a.textContent = '';
    const av = document.createElement('span'); av.className = 'act-av'; av.setAttribute('aria-hidden', 'true');
    const src = logo(me.email); if (src) { const im = document.createElement('img'); im.src = src; im.alt = ''; av.appendChild(im); } else av.textContent = initials(label);
    const box = document.createElement('span'), sm = document.createElement('small'), b = document.createElement('b');
    sm.textContent = 'My account'; b.textContent = label; box.append(sm, b); a.append(av, box);
  };
  let busy = false;
  const check = async () => {
    if (busy) return; busy = true;
    try { const r = await fetch('/api/v1/me', { credentials: 'same-origin', headers: { accept: 'application/json' } }); if (r.ok) { const me=await r.json(); await window.SRAccountWorkspace?.ready; window.SRAccountWorkspace?.observeIdentity(me); paint(me); } else if(r.status===401) { await window.SRAccountWorkspace?.ready; window.SRAccountWorkspace?.observeIdentity(null); out(); } }
    catch { /* offline: leave the button as it is */ }
    finally { busy = false; }
  };
  check();
  addEventListener('pageshow', e => { if (e.persisted) check(); });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') check(); });
})();

/* Quote basket on phones and tablets: three sequential steps (Review items, Your details, Send request) shown as the same sub-tabs
   as the account portal. A step opens only after the one before it is acknowledged; going back is always allowed. On wide screens
   nothing changes: the list and the form stay side by side. The submit buttons and the request itself are untouched. */
(() => {
  'use strict';
  const view = document.getElementById('v-quote'), bar = document.getElementById('qsteps'), cart = document.getElementById('cart'), form = document.getElementById('rf');
  if (!view || !bar || !cart || !form || !window.matchMedia) return;
  const mq = matchMedia('(max-width:63.99rem), (min-width:64rem)'), tabs = [...bar.querySelectorAll('[role=tab]')], $ = id => document.getElementById(id);
  const ack1 = $('ack1'), ack2 = $('ack2'), go2 = $('go2'), go3 = $('go3'), wz1 = $('wz1'), msg = $('wz2m'), fields = form.querySelector('.fg');
  const GSTIN = /^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
  let step = 1, ok1 = false, ok2 = false, sig = '';
  const items = () => [...cart.querySelectorAll('[data-q]')];
  const signature = () => items().map(i => i.dataset.q + ':' + i.value).join('|');
  const allowed = n => n === 1 || (n === 2 && ok1) || (n === 3 && ok1 && ok2);
  const paint = focus => {
    view.dataset.step = String(step); const wide = !mq.matches; view.classList.toggle('wz', !wide);
    tabs.forEach((t, i) => { const n = i + 1, on = n === step, can = allowed(n); t.setAttribute('aria-selected', String(on)); t.setAttribute('aria-disabled', String(!can)); t.title = can ? '' : 'Complete the previous step first'; t.tabIndex = on ? 0 : -1; t.classList.toggle('done', (n === 1 && ok1 && step > 1) || (n === 2 && ok2 && step > 2)); t.querySelector('.st-n').textContent = t.classList.contains('done') ? '✓' : String(n); if (on && focus) t.focus(); });
    const panel = $('qwork'); if (panel) panel.setAttribute('aria-labelledby', 'qs-' + step);
    const has = items().length > 0; wz1.hidden = !has; go2.disabled = !(has && ack1.checked); go3.disabled = !ack2.checked;
  };
  const show = (n, scroll) => { if (!allowed(n)) return; step = n; paint(false); if (scroll && mq.matches && bar.scrollIntoView) bar.scrollIntoView({ block: 'start', behavior: 'smooth' }); };
  const reset = () => { ok1 = ok2 = false; ack1.checked = ack2.checked = false; step = 1; msg.hidden = true; };
  bar.addEventListener('click', e => { const t = e.target.closest('[role=tab]'); if (t) show(+t.dataset.step, true); });
  bar.addEventListener('keydown', e => {
    const k = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0; if (!k) return;
    e.preventDefault(); let n = step + k; while (n >= 1 && n <= 3 && !allowed(n)) n += k; if (n >= 1 && n <= 3) { step = n; paint(true); }
  });
  ack1.addEventListener('change', () => { ok1 = ack1.checked; if (!ok1) { ok2 = false; ack2.checked = false; } paint(false); });
  ack2.addEventListener('change', () => { ok2 = ack2.checked; paint(false); });
  go2.addEventListener('click', () => { if (ack1.checked) { ok1 = true; show(2, true); } });
  go3.addEventListener('click', () => {
    msg.hidden = true;
    const bad = [...fields.querySelectorAll('input,textarea,select')].find(f => !f.checkValidity());
    if (bad) { bad.reportValidity(); return; }
    const g = (form.elements.gstin && form.elements.gstin.value.trim().toUpperCase()) || '';
    if (g && !GSTIN.test(g)) { msg.textContent = 'GSTIN format looks wrong. It should be 15 characters, for example 29ABCDE1234F1Z5.'; msg.hidden = false; form.elements.gstin.focus(); return; }
    ok2 = true; show(3, true);
  });
  form.querySelectorAll('[data-back]').forEach(b => b.addEventListener('click', () => show(+b.dataset.back, true)));
  fields.addEventListener('input', () => { if (ok2) { ok2 = false; ack2.checked = false; paint(false); } });
  // pressing Enter in a detail field moves to the next step instead of sending the enquiry early
  form.addEventListener('submit', e => { if (mq.matches && step < 3) { e.preventDefault(); e.stopImmediatePropagation(); if (step === 2 && ack2.checked) go3.click(); } }, true);
  // the list changed (quantity, removed item, another tab): it must be reviewed again
  new MutationObserver(() => { const s = signature(); if (s !== sig) { const had = sig !== ''; sig = s; if (had || !s) reset(); paint(false); } }).observe(cart, { childList: true, subtree: true });
  mq.addEventListener ? mq.addEventListener('change', () => paint(false)) : mq.addListener(() => paint(false));
  sig = signature(); paint(false);
})();
