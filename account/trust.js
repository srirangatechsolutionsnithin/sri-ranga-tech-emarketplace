'use strict';
// Verification, DigiLocker, agreements (eSign) and privacy screens for the customer portal.
// Loaded after account.js and reuses its helpers (api, esc, toast, fail, table, go, TABS, VIEWS). It adds tabs only; nothing in account.js is replaced.
(() => {
  if (typeof VIEWS === 'undefined' || typeof go !== 'function' || typeof TABS === 'undefined') return; // not the page this file expects: do nothing
  const $$ = s => [...document.querySelectorAll(s)];
  const tp = s => `<span class="pill ${esc(String(s).toLowerCase().replace(/\s+/g, "_"))}">${esc(String(s).replace(/_/g, ' ').toLowerCase())}</span>`;
  const ERRX = {
    integration_not_enabled: 'This service has not been switched on yet. We will let you know when it is available.',
    invalid_gstin: 'That is not a valid 15-character GSTIN.', rate_limited: 'Too many attempts. Please try again later.',
    consent_required: 'Please give your consent first.', not_signable: 'This agreement is not ready for signing.', signing_in_progress: 'Signing is already in progress for this agreement.',
    not_confirmable: 'This verification cannot be confirmed.', digilocker_consent_required: 'Please give your DigiLocker consent first.', forbidden: 'This is not available for your account.',
    document_integrity_failure: 'The stored agreement could not be checked. Please contact us.', not_found: 'Not found.'
  };
  const msg = e => ERRX[e.message] || e.message;
  const bad = e => toast(msg(e));
  const PURPOSE = { personal_data_processing: 'Use of my personal data', digilocker_authentication: 'DigiLocker sign-in', digilocker_document_retrieval: 'DigiLocker document retrieval', esign: 'Electronic signing', marketing: 'Product and service updates (optional)' };
  const GSTMSG = {
    VERIFIED: 'Confirmed with the GST system. This does not give any extra access by itself.',
    REQUIRES_MANUAL_REVIEW: 'Our team will check this, for example because the registered name differs from your organisation name.',
    PENDING: 'Waiting for the GST system to answer. Please check again shortly.',
    FAILED: 'Could not be verified.', EXPIRED: 'This check expired. Please try again.', CANCELLED: 'Cancelled.'
  };
  const FAILMSG = { gstin_not_found: 'The GST system does not list this GSTIN.', registration_not_active: 'The registration is not active.', name_mismatch: 'The registered name does not match your organisation name.', incomplete_response: 'The GST system gave an incomplete answer.', gstin_mismatch: 'The answer did not match the GSTIN you entered.' };
  const httpsOnly = u => { try { const x = new URL(u); return x.protocol === 'https:' ? x.href : null; } catch { return null; } };
  const note = (kind, html) => `<div class="msg ${kind}" role="status">${html}</div>`;
  const off = what => note('err', `${esc(what)} is not switched on yet. The form is disabled until our provider approval is complete.`);
  const consentOf = (c, p) => (c.current.find(x => x.purpose === p) || {}).status || null;
  const noticeOf = (c, p) => c.notices.find(x => x.purpose === p) || { text: '' };
  const BAN = { ok: ['ok', 'DigiLocker was connected.'], login_ok: ['ok', 'Signed in with DigiLocker.'], cancelled: ['err', 'DigiLocker was cancelled. Nothing was changed.'], review: ['err', 'Your documents need a manual check by our team.'],
    not_linked: ['err', 'This DigiLocker is not linked to an account. Sign in normally, then link it from Verification.'], conflict: ['err', 'This DigiLocker is already linked to another account.'], failed: ['err', 'DigiLocker could not be completed. Please try again.'], invalid: ['err', 'That DigiLocker link was not valid or has expired.'] };
  let banner = '';
  const mHash = /^#digilocker=([a-z_]+)$/.exec(location.hash);
  if (mHash && BAN[mHash[1]]) { const [k, t] = BAN[mHash[1]]; banner = note(k, esc(t)); history.replaceState(null, '', location.pathname); }

  // ---------- tabs ----------
  Object.assign(TABS, { verify: 'Verification', agree: 'Agreements', privacy: 'Privacy' });
  const nav = () => { $('#nav').innerHTML = Object.entries(TABS).map(([k, v]) => `<button data-tab="${k}">${v}</button>`).join(''); $$('#nav button').forEach(b => { if (b.dataset.tab === tab) { b.classList.add('on'); b.setAttribute('aria-current', 'page'); } }); };
  if (typeof me !== 'undefined' && me) { nav(); if (banner) go('verify'); } else if (banner) tab = 'verify';

  VIEWS.verify = async () => {
    const [st, gl, dl, cons] = await Promise.all([api('GET', '/integrations/status'), api('GET', '/verification/gst'), api('GET', '/digilocker/status'), api('GET', '/consents')]);
    const gstRows = gl.items.map(v => `<tr><td>${esc(v.gstin)}</td><td>${esc(v.legalName || '—')}${v.tradeName ? `<div class="muted">${esc(v.tradeName)}</div>` : ''}</td><td>${tp(v.verificationStatus)}</td>
      <td>${esc((v.failureCode && FAILMSG[v.failureCode]) || GSTMSG[v.verificationStatus] || '')}${v.userConfirmed ? '<div class="muted">You confirmed this business is yours.</div>' : ''}</td>
      <td>${v.needsConfirmation ? `<button class="btn o s" data-t="gst-confirm" data-id="${esc(v.id)}">This is my business</button>` : ''}</td></tr>`);
    const docRows = dl.documents.map(d => `<tr><td>${esc(d.doc_type)}</td><td>${esc(d.issuer_id || '—')}</td><td>${tp(d.status)}</td><td>${d.retrieved_at ? when(d.retrieved_at) : '—'}</td></tr>`);
    const linked = dl.linked, dlOn = st.digilocker.enabled;
    $('#view').innerHTML = `${banner}<h2>Verification</h2>
    <div class="glass panel"><h3>GST verification</h3><p class="muted">We check your GSTIN with the GST system and compare the registered name with your organisation. A verified GSTIN does not by itself change what you can do in your account.</p>
      ${st.gst.enabled ? '' : off('GST verification')}
      <form id="t-gst" class="row" novalidate><label style="flex:1;min-width:14rem">GSTIN<input id="t-gstin" name="gstin" maxlength="15" autocomplete="off" required ${st.gst.enabled ? '' : 'disabled'} placeholder="15-character GSTIN"></label><button class="btn" ${st.gst.enabled ? '' : 'disabled'}>Verify</button></form>
      ${table(['GSTIN', 'Registered name', 'Status', 'Details', ''], gstRows, 'No GST checks yet.')}</div>
    <div class="glass panel"><h3>DigiLocker</h3><p class="muted">Use DigiLocker to sign in and to share documents you choose. You decide each time, and you can withdraw consent whenever you like. We keep only the document type, issuer, a fingerprint and the result of our check, never the document itself.</p>
      ${dlOn ? '' : off('DigiLocker')}
      <p>${linked ? tp('verified') + ' Your DigiLocker is linked.' : 'Your DigiLocker is not linked.'}</p>
      <div class="row">${linked ? `<button class="btn" data-t="dl-docs" ${dlOn ? '' : 'disabled'}>Share documents</button><button class="btn o" data-t="dl-unlink">Disconnect DigiLocker</button>` : `<button class="btn" data-t="dl-link" ${dlOn ? '' : 'disabled'}>Link my DigiLocker</button>`}</div>
      ${table(['Document', 'Issuer', 'Result', 'Checked'], docRows, 'No documents shared yet.')}</div>`;
    VIEWS.verify.cons = cons; banner = '';
  };

  VIEWS.agree = async () => {
    const [a, cons] = await Promise.all([api('GET', '/agreements'), api('GET', '/consents')]); VIEWS.agree.cons = cons;
    const rows = a.items.map(x => { const r = x.request, open = r && ['PENDING', 'REQUIRES_MANUAL_REVIEW'].includes(r.status);
      return `<tr><td>${esc(x.title)}<div class="muted">${esc(String(x.kind).replace(/_/g, ' '))}</div></td><td>${tp(x.status)}</td>
      <td>${r ? tp(r.status) + (r.status === 'REQUIRES_MANUAL_REVIEW' ? '<div class="muted">Our team is checking the signed copy.</div>' : '') + (r.status === 'FAILED' && r.errorCode ? `<div class="muted">${esc(r.errorCode.replace(/_/g, ' '))}</div>` : '') : '—'}</td>
      <td class="row"><a class="btn o s" href="/api/v1/agreements/${esc(x.id)}/document" rel="noopener">Download</a>
      ${x.signedAvailable ? `<a class="btn o s" href="/api/v1/agreements/${esc(x.id)}/document?which=signed" rel="noopener">Signed copy</a>` : ''}
      ${x.status === 'final' && a.esignEnabled ? `<button class="btn s" data-t="sign" data-id="${esc(x.id)}" data-title="${esc(x.title)}">Review &amp; sign</button>` : ''}
      ${open && r.status === 'PENDING' ? `<button class="btn o s" data-t="sign-cancel" data-id="${esc(r.id)}">Cancel signing</button>` : ''}</td></tr>`; });
    $('#view').innerHTML = `<h2>Agreements</h2>${a.esignEnabled ? '' : off('Electronic signing')}<p class="muted">Agreements we prepare for you appear here. You can read each one before you decide to sign. Signing is done through an authorised eSign service and the signed copy is checked before we show it as signed.</p>${table(['Agreement', 'Status', 'Signing', ''], rows, 'No agreements have been sent to you yet.')}`;
  };

  VIEWS.privacy = async () => {
    const c = await api('GET', '/consents'); VIEWS.privacy.cons = c;
    const rows = c.notices.map(n => { const s = consentOf(c, n.purpose);
      return `<div class="glass panel"><h3>${esc(PURPOSE[n.purpose] || n.purpose)} ${s ? tp(s) : tp('not asked')}</h3><p class="muted">${esc(n.text)}</p>
      <div class="row">${s === 'granted' ? `<button class="btn o" data-t="consent" data-p="${esc(n.purpose)}" data-w="1">Withdraw consent</button>` : `<button class="btn" data-t="consent" data-p="${esc(n.purpose)}" data-s="granted">I agree</button><button class="btn o" data-t="consent" data-p="${esc(n.purpose)}" data-s="declined">No thanks</button>`}</div></div>`; });
    $('#view').innerHTML = `<h2>Privacy and consent</h2>${note('err', 'These notices are drafts and are being reviewed. The wording may change, and we will ask again if it does.')}<p class="muted">Each choice is separate. Withdrawing a consent stops the related feature; it does not delete records we must keep for security and legal reasons. Security and audit logs are kept for at least 180 days.</p>${rows.join('')}`;
  };

  // ---------- actions ----------
  const consentDialog = (title, purpose, cons, extra, action) => {
    const d = $('#dlg'); d.innerHTML = `<h3>${esc(title)}</h3><p>${esc(noticeOf(cons, purpose).text)}</p>${extra || ''}<label class="row" style="gap:.5rem"><input type="checkbox" id="t-ok" style="width:auto;min-height:0"> <span>I have read this and I agree.</span></label><div class="row"><button class="btn" data-t="dlg-go" disabled>Continue</button><button class="btn o" data-close>Cancel</button></div>`;
    d.querySelector('#t-ok').addEventListener('change', e => { d.querySelector('[data-t="dlg-go"]').disabled = !e.target.checked; });
    d.querySelector('[data-t="dlg-go"]').addEventListener('click', async ev => { const b = ev.currentTarget; b.disabled = true; try { await action(d); } catch (er) { bad(er); b.disabled = false; } });
    openDlg(d);
  };
  const jump = u => { const h = httpsOnly(u); if (!h) throw new Error('forbidden'); location.assign(h); };

  document.addEventListener('submit', async e => {
    if (e.target.id !== 't-gst') return; e.preventDefault();
    const g = e.target.gstin.value.trim().toUpperCase(); if (g.length !== 15) return toast(ERRX.invalid_gstin);
    const b = e.target.querySelector('button'); b.disabled = true;
    try { await api('POST', '/verification/gst', { gstin: g }); toast('Check complete.'); } catch (er) { bad(er); } go('verify');
  });
  document.addEventListener('click', async e => {
    const b = e.target.closest('button[data-t]'); if (!b) return; const d = b.dataset;
    try {
      if (d.t === 'gst-confirm') { b.disabled = true; await api('POST', `/verification/gst/${d.id}/confirm`); toast('Thank you. Your confirmation was saved.'); go('verify'); }
      else if (d.t === 'dl-link') {
        const c = VIEWS.verify.cons; if (consentOf(c, 'digilocker_authentication') === 'granted') jump((await api('POST', '/digilocker/link/start')).authorizeUrl);
        else consentDialog('Link your DigiLocker', 'digilocker_authentication', c, '', async () => { await api('POST', '/consents', { purpose: 'digilocker_authentication', status: 'granted' }); jump((await api('POST', '/digilocker/link/start')).authorizeUrl); });
      }
      else if (d.t === 'dl-docs') {
        const c = VIEWS.verify.cons, field = '<label>Document types to share<input id="t-types" placeholder="e.g. GSTIN, PAN (as named by DigiLocker)" autocomplete="off"></label><p class="muted">Use the type codes DigiLocker shows for your documents, separated by commas.</p>';
        consentDialog('Share documents from DigiLocker', 'digilocker_document_retrieval', c, field, async dlg => {
          const types = dlg.querySelector('#t-types').value.split(',').map(s => s.trim()).filter(Boolean); if (!types.length || types.some(t => !/^[A-Za-z0-9_.-]{1,40}$/.test(t))) throw new Error('Enter at least one valid document type.');
          await api('POST', '/consents', { purpose: 'digilocker_document_retrieval', status: 'granted' }); jump((await api('POST', '/digilocker/documents/start', { docTypes: types })).authorizeUrl);
        });
      }
      else if (d.t === 'dl-unlink') { if (!confirm('Disconnect DigiLocker? You will no longer be able to sign in with it.')) return; b.disabled = true; await api('POST', '/consents/digilocker_authentication/withdraw'); toast('DigiLocker disconnected.'); go('verify'); }
      else if (d.t === 'sign') {
        const c = VIEWS.agree.cons; consentDialog('Sign: ' + d.title, 'esign', c, `<p class="muted">You can <a href="/api/v1/agreements/${esc(d.id)}/document" rel="noopener">download and read the agreement</a> before you continue. You will be taken to the eSign service to complete signing.</p><label>Your name as it should appear (optional)<input id="t-name" maxlength="120" autocomplete="name"></label>`, async dlg => {
          const nm = dlg.querySelector('#t-name').value.trim(); const r = await api('POST', `/agreements/${d.id}/sign`, nm ? { consent: true, signerName: nm } : { consent: true }); jump(r.redirectUrl);
        });
      }
      else if (d.t === 'sign-cancel') { if (!confirm('Cancel this signing request?')) return; b.disabled = true; await api('POST', `/esign/requests/${d.id}/cancel`); toast('Signing cancelled.'); go('agree'); }
      else if (d.t === 'consent') {
        b.disabled = true;
        if (d.w) { await api('POST', `/consents/${d.p}/withdraw`); toast('Consent withdrawn.'); } else { await api('POST', '/consents', { purpose: d.p, status: d.s }); toast('Saved.'); }
        go('privacy');
      }
    } catch (er) { bad(er); b.disabled = false; }
  });

  // ---------- "Sign in with DigiLocker" on the sign-in form (shown only when the service is on) ----------
  fetch('/api/v1/digilocker/availability', { credentials: 'same-origin' }).then(r => r.ok ? r.json() : null).then(j => {
    const f = $('#f-login'); if (!j || !j.enabled || !f || f.querySelector('[data-t="dl-login"]')) return;
    const x = document.createElement('button'); x.type = 'button'; x.className = 'btn o'; x.dataset.t = 'dl-login'; x.textContent = 'Sign in with DigiLocker'; f.appendChild(x);
    x.addEventListener('click', async () => { x.disabled = true; try { jump((await api('POST', '/digilocker/login/start')).authorizeUrl); } catch (er) { amsg(msg(er)); x.disabled = false; } });
  }).catch(() => { /* optional feature: the normal sign-in still works */ });
})();
