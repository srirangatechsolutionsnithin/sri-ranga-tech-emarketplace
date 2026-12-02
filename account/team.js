'use strict';
// Customer "Team" tab: organisations with several contacts. Loaded after account.js; reuses api, esc, pill, openDlg, toast, TABS and VIEWS.
// Roles: Organisation administrator, Purchaser, Technical contact, Accounts contact. The server decides what each role may see; this page only manages the list.
(() => {
  if (typeof VIEWS === 'undefined' || typeof TABS === 'undefined') return;
  const MSG = { already_member: 'That person is already in your organisation.', team_limit: 'Your organisation has reached its limit of 25 people and open invitations.', last_admin: 'An organisation needs at least one administrator.', cannot_remove_self: 'You cannot remove yourself. Ask another administrator.', already_in_organisation: 'You already belong to an organisation.', name_required: 'Enter an organisation name.', forbidden: 'Only an organisation administrator can do that.', account_exists: 'This email address already has an account, so it cannot join through this link. Please contact Sri Ranga support.', invalid_token: 'This invitation link is invalid, expired or already used. Ask your administrator for a new one.', weak_password: 'That password is too weak.' };
  const say = er => toast(MSG[er.message] || ('Error: ' + (er.message || 'failed')));
  const profile = TABS.profile; delete TABS.profile; TABS.team = 'Team'; TABS.profile = profile; // keep Profile last
  const DESC = { org_admin: 'Everything, and manages the team.', purchaser: 'Requests and accepts quotations, uploads purchase orders, follows orders.', technical: 'Follows orders, support tickets, warranty and AMC.', accounts: 'Invoices, credit notes, orders and payment.' };
  const opts = (roles, sel) => roles.map(r => `<option value="${esc(r.id)}"${r.id === sel ? ' selected' : ''}>${esc(r.label)}</option>`).join('');
  const legend = roles => `<div class="glass panel mt-16"><h3>What each role can see</h3><dl class="kv">${roles.map(r => `<div><dt>${esc(r.label)}</dt><dd>${esc(DESC[r.id] || '')}</dd></div>`).join('')}</dl><p class="muted">Everyone can raise support requests. People always see the requests, quotations and orders they created themselves; invoices, warranty and AMC follow the role only.</p></div>`;
  VIEWS.team = async () => {
    const o = await api('GET', '/orgs/me'), v = $('#view');
    if (!o.organisation) {
      v.innerHTML = `<h2>Team</h2><div class="glass panel"><p>Add colleagues to one account, each with a role. Your existing requests, orders and invoices stay as they are and become visible to colleagues according to their role.</p><form id="tm-create"><label>Organisation name<input name="name" maxlength="200" value="${esc(me.organisation || '')}" required></label><div class="row mt-12"><button class="btn">Create organisation</button></div></form></div>${legend(o.roles)}`;
      return;
    }
    const admin = !!o.members;
    let h = `<h2>Team</h2><p class="muted">${esc(o.organisation.name)} · you are ${esc(o.role_label)}</p>`;
    if (admin) {
      h += `<div class="glass panel tw"><table><tr><th>Person</th><th>Role</th><th></th></tr>${o.members.map(m => `<tr><td>${m.full_name ? esc(m.full_name) + '<div class="muted">' + esc(m.email) + '</div>' : esc(m.email)}</td><td><select data-tm-role="${esc(m.id)}" aria-label="Role for ${esc(m.email)}">${opts(o.roles, m.role)}</select></td><td>${m.id === me.id ? '<span class="muted">You</span>' : `<button class="btn s o" data-tm-remove="${esc(m.id)}">Remove</button>`}</td></tr>`).join('')}</table></div>`;
      h += `<div class="glass panel mt-16"><h3>Invite a colleague</h3><form id="tm-invite"><div class="form"><label>Email<input name="email" type="email" maxlength="200" required></label><label>Role<select name="role">${opts(o.roles, 'purchaser')}</select></label></div><div class="row mt-12"><button class="btn">Send invitation</button></div></form></div>`;
      if (o.invites.length) h += `<h3 class="mt-16">Waiting to join</h3><div class="glass panel tw"><table><tr><th>Email</th><th>Role</th><th>Link</th><th></th></tr>${o.invites.map(i => `<tr><td>${esc(i.email)}</td><td>${esc((o.roles.find(r => r.id === i.role) || {}).label || i.role)}</td><td>${i.expired ? 'Expired' : 'Valid until ' + esc(new Date(i.expires_at).toLocaleDateString('en-IN'))}</td><td><button class="btn s o" data-tm-revoke="${esc(i.id)}">Cancel</button></td></tr>`).join('')}</table></div>`;
    }
    v.innerHTML = h + legend(o.roles);
  };
  document.addEventListener('submit', async e => {
    const f = e.target; if (f.id !== 'tm-create' && f.id !== 'tm-invite') return; e.preventDefault();
    const d = Object.fromEntries(new FormData(f));
    try { if (f.id === 'tm-create') { await api('POST', '/orgs', d); toast('Organisation created'); } else { await api('POST', '/orgs/invites', d); toast('Invitation sent'); } await VIEWS.team(); } catch (er) { say(er); }
  });
  document.addEventListener('change', async e => {
    const s = e.target.closest?.('select[data-tm-role]'); if (!s) return;
    try { await api('PATCH', '/orgs/members/' + encodeURIComponent(s.dataset.tmRole), { role: s.value }); toast('Role updated'); } catch (er) { say(er); } await VIEWS.team();
  });
  document.addEventListener('click', async e => {
    const b = e.target.closest('button[data-tm-remove],button[data-tm-revoke]'); if (!b) return; b.disabled = true;
    try {
      if (b.dataset.tmRemove) { if (!confirm('Remove this person? They will no longer be able to sign in to this organisation. Their past records stay with the organisation.')) { b.disabled = false; return; } await api('DELETE', '/orgs/members/' + encodeURIComponent(b.dataset.tmRemove)); toast('Person removed'); }
      else { await api('DELETE', '/orgs/invites/' + encodeURIComponent(b.dataset.tmRevoke)); toast('Invitation cancelled'); }
      await VIEWS.team();
    } catch (er) { say(er); b.disabled = false; }
  });
  // Invitation link (#join=token): a short form where the invited person sets a password. The emailed link proves the address, so no separate verification.
  window.showJoin = async token => {
    showAuth('join'); const auth = $('#auth'); let f = $('#f-join');
    if (!f) { f = document.createElement('form'); f.id = 'f-join'; f.dataset.join = '1'; f.innerHTML = '<h2 id="jt">Join your organisation</h2><p id="jn" class="muted"></p><label>Your name<input name="full_name" maxlength="120" autocomplete="name"></label><label>Phone (optional)<input name="phone" type="tel" maxlength="20" autocomplete="tel"></label><label>Choose a password (12+ characters)<input name="password" type="password" minlength="12" required autocomplete="new-password"></label><button class="btn">Create my login</button>'; const m = $('#amsg'); m.parentNode.insertBefore(f, m); }
    document.querySelectorAll('[data-form]').forEach(x => { x.hidden = true; }); document.querySelectorAll('.tabs').forEach(x => { x.hidden = true; }); f.hidden = false; auth.hidden = false;
    try { const i = await api('POST', '/auth/org-invite', { token }); $('#jn').textContent = `${i.organisation} has invited ${i.email} as ${i.role_label}.`; }
    catch (er) { f.hidden = true; amsg(MSG[er.message] || MSG.invalid_token); return; }
    f.onsubmit = async ev => { ev.preventDefault(); try { await api('POST', '/auth/org-invite/accept', { token, ...Object.fromEntries([...new FormData(f)].filter(([, x]) => x)) }); history.replaceState(null, '', location.pathname); document.querySelectorAll('.tabs').forEach(x => { x.hidden = false; }); f.hidden = true; showAuth(); amsg('Your login is ready. You can sign in now.', true); } catch (er) { amsg(MSG[er.message] || ('Error: ' + er.message)); } };
  };
})();
