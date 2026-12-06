'use strict';
// Customer "Notifications" tab: the updates we also email to you. Loaded after account.js; reuses api, esc, TABS and VIEWS.
(() => {
  if (typeof VIEWS === 'undefined' || typeof TABS === 'undefined') return;
  TABS.inbox = 'Notifications';
  const rel = l => { try { const u = new URL(l, location.href); return u.origin === location.origin && u.hash ? u.hash : ''; } catch { return ''; } };
  VIEWS.inbox = async () => {
    const d = await api('GET', '/me/notifications'), v = $('#view');
    v.innerHTML = `<div class="row"><h2>Notifications</h2>${d.unread ? '<button class="btn s o" id="nt-all" type="button">Mark all as read</button>' : ''}</div><p class="muted">Updates about your requests, orders, support and service. We also email them to you; you can choose which optional ones to receive under Profile. Showing the latest 50.</p>
      ${d.items.length ? d.items.map(n => { const h = n.link ? rel(n.link) : ''; return `<article class="glass panel mt-12" data-id="${esc(n.id)}"><h3>${n.read ? '' : '<span class="pill pending">New</span> '}${esc(n.subject)}</h3><p class="muted">${esc(new Date(n.created_at).toLocaleString('en-IN'))}</p><p style="white-space:pre-line">${esc(n.body)}</p>${h ? `<a class="btn s o" href="${esc(h)}" data-nt="${esc(n.id)}">Open</a>` : ''}</article>`; }).join('') : '<div class="glass panel mt-16"><p class="muted">Nothing yet. Updates about your requests, orders and service will appear here.</p></div>'}`;
    const all = $('#nt-all'); if (all) all.addEventListener('click', async () => { try { await api('POST', '/me/notifications/read', { all: true }); VIEWS.inbox(); } catch (e) { toast('Could not update: ' + (e.message || 'error')); } });
    const unread = d.items.filter(n => !n.read).map(n => n.id).slice(0, 50);
    if (unread.length) api('POST', '/me/notifications/read', { ids: unread }).catch(() => {}); // opening the tab marks what is shown as read (the "New" tags above stay for this visit)
  };
})();
