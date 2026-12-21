'use strict';
// Customer "Notifications" tab: the updates we also email to you. Loaded after account.js; reuses api, esc, TABS and VIEWS.
(() => {
  if (typeof VIEWS === 'undefined' || typeof TABS === 'undefined') return;
  TABS.inbox = 'Notifications';
  // Unread count on the nav button: a data attribute drawn by CSS, plus an accessible name (pseudo-element text is not announced).
  // Other scripts (trust.js, shell.js) rebuild or reorder the tab bar after start-up, which would drop the badge, so it is re-applied on every change of the bar.
  let last = null;
  const bell = n => { const w = document.querySelector('.who-bell'); if (!w) return; const c = w.querySelector('.who-n'); c.hidden = !(n > 0); c.textContent = n > 99 ? '99+' : String(n); w.setAttribute('aria-label', n > 0 ? `Notifications, ${n} unread` : 'Notifications'); };
  const badge = n => { last = n; bell(n); const b = document.querySelector('#nav [data-tab=inbox]'); if (!b) return; if (n > 0) { b.dataset.unread = n > 99 ? '99+' : String(n); b.setAttribute('aria-label', `Notifications, ${n} unread`); } else { delete b.dataset.unread; b.removeAttribute('aria-label'); } };
  const refresh = () => api('GET', '/me/notifications').then(d => badge(d.unread)).catch(() => {});
  const nav = document.querySelector('#nav');
  if (nav) {
    const w = () => { if (!nav.querySelector('[data-tab=inbox]')) return; if (last === null) refresh(); else badge(last); };
    new MutationObserver(w).observe(nav, { childList: true }); w();
    nav.addEventListener('click', e => { if (e.target.closest('[data-tab]') && !e.target.closest('[data-tab=inbox]')) setTimeout(refresh, 300); });
  }
  const rel = l => { try { const u = new URL(l, location.href); return u.origin === location.origin && u.hash ? u.hash : ''; } catch { return ''; } };
  // The "Open" button on a notification goes to the tab the notification is about. The portal does not route on the address, so open the tab directly (this also works when the address already ends in that tab).
  document.addEventListener('click', e => {
    const a = e.target.closest('a[data-nt]'); if (!a) return; const t = decodeURIComponent((a.getAttribute('href') || '').replace(/^#/, ''));
    if (t && Object.hasOwn(TABS, t) && typeof go === 'function') { e.preventDefault(); go(t); }
  });
  VIEWS.inbox = async () => {
    const d = await api('GET', '/me/notifications'), v = $('#view');
    v.innerHTML = `<h2>Notifications</h2><p class="muted">Updates about your requests, orders, support and service. We also email them to you; you can choose which optional ones to receive under Profile. Showing the latest 50.</p>${d.unread ? '<div class="row nt-tools"><button class="btn s o" id="nt-all" type="button">Mark all as read</button></div>' : ''}
      ${d.items.length ? d.items.map(n => { const h = n.link ? rel(n.link) : ''; const lines = String(n.body || '').split(/\r?\n/).map(x => x.trim()).filter(Boolean), kv = x => /^([A-Za-z][A-Za-z ]{1,24}):\s+(.+)$/.exec(x); const msg = lines.filter(x => !kv(x)).map(x => `<p>${esc(x)}</p>`).join(''), facts = lines.map(kv).filter(Boolean).map(m => `<div><dt>${esc(m[1])}</dt><dd>${esc(m[2])}</dd></div>`).join(''); return `<article class="glass panel nt mt-12${n.read ? '' : ' nt-new'}" data-id="${esc(n.id)}"><header class="nt-h"><h3>${n.read ? '' : '<span class="pill pending">New</span> '}${esc(n.subject)}</h3><time class="nt-when" datetime="${esc(n.created_at)}">${esc(new Date(n.created_at).toLocaleString('en-IN'))}</time></header><div class="nt-b">${msg}</div>${facts ? `<dl class="kv nt-kv">${facts}</dl>` : ''}${h ? `<div class="nt-f"><a class="btn s o" href="${esc(h)}" data-nt="${esc(n.id)}">Open</a></div>` : ''}</article>`; }).join('') : '<div class="glass panel mt-16"><p class="muted">Nothing yet. Updates about your requests, orders and service will appear here.</p></div>'}`;
    const all = $('#nt-all'); if (all) all.addEventListener('click', async () => { try { await api('POST', '/me/notifications/read', { all: true }); VIEWS.inbox(); } catch (e) { toast('Could not update: ' + (e.message || 'error')); } });
    const unread = d.items.filter(n => !n.read).map(n => n.id).slice(0, 50);
    badge(d.unread); if (unread.length) api('POST', '/me/notifications/read', { ids: unread }).then(() => badge(0)).catch(() => {}); // opening the tab marks what is shown as read (the "New" tags above stay for this visit)
  };
})();
