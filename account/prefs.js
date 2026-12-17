'use strict';
// Email preferences panel on the Profile tab. Loaded after account.js; wraps VIEWS.profile and appends one panel. Receipts, quotations,
// security and account emails are always sent; only status updates and reminders can be switched off.
(() => {
  if (typeof VIEWS === 'undefined' || typeof VIEWS.profile !== 'function' || typeof api !== 'function') return;
  const base = VIEWS.profile;
  VIEWS.profile = async function (...a) {
    const r = await base.apply(this, a), v = $('#view'); if (!v || v.querySelector('#ep')) return r;
    let p; try { p = await api('GET', '/me/email-preferences'); } catch { return r; }
    v.insertAdjacentHTML('beforeend', `<section class="glass panel mt-16" id="ep" aria-label="Email preferences"><h3>Email preferences</h3><p class="muted">We always email you about receipts, quotations, orders you place, payments and account security. You can choose whether to receive the optional emails below.</p>
      <label class="chk"><input type="checkbox" id="ep-p"${p.progress ? ' checked' : ''}> Progress updates (request status, dispatch and delivery, support and warranty updates)</label>
      <label class="chk"><input type="checkbox" id="ep-r"${p.reminders ? ' checked' : ''}> Reminders (quotation, AMC and warranty expiry)</label>
      <div class="row mt-12"><button class="btn" id="ep-save" type="button">Save preferences</button></div></section>`);
    $('#ep-save').addEventListener('click', async e => { const b = e.currentTarget; b.disabled = true; try { await api('PUT', '/me/email-preferences', { progress: $('#ep-p').checked, reminders: $('#ep-r').checked }); toast('Email preferences saved.'); } catch (er) { toast('Could not save: ' + (er.message || 'error')); } finally { b.disabled = false; } });
    return r;
  };
})();
