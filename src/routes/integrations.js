import fs from 'node:fs';
import { downloadFilename } from '../documents/filename.js';
import path from 'node:path';
import { readManifest } from '../logging/exportManifest.js';
import { CATEGORIES } from '../logging/audit.js';
import { PURPOSES } from '../compliance/notices.js';
import { DECISIONS } from '../compliance/decisions.js';
// HTTP surface for GST verification, DigiLocker, consent, eSign, audit search/export and compliance monitoring.
// Receives the app's own helpers (auth, need, fail, parse, ah, z, ...) so it follows the existing conventions and adds no second auth system.
const HTTP = { invalid_transition: 409, not_found: 404, second_approver_required: 403, integrity_check_failed: 409, encryption_key_required: 503, manifest_missing: 409 };
const isUuid = s => typeof s === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);

// Must be mounted BEFORE express.json(): the ESP callback is authenticated over the raw bytes and carries no session or CSRF token.
export function mountPublicCallbacks(app, { ia, express, fail, ah, V }) {
  app.post(`${V}/esign/callback`, express.raw({ type: '*/*', limit: '200kb' }), ah(async (req, res) => {
    if (!Buffer.isBuffer(req.body) || !req.body.length) return fail(res, 400, 'invalid_request');
    try { const r = await ia.esign.callback({ headers: req.headers, rawBody: req.body }); return res.json({ received: true, status: r.status ?? (r.duplicate ? 'duplicate' : 'ignored') }); }
    catch (e) { if (e.http === 401) return fail(res, 401, 'invalid_callback'); throw e; }
  }));
}

export function mountIntegrationRoutes(app, { ia, express, auth, need, fail, parse, ah, z, V, pool, config, sha256, randomToken, STAFF, SID, rateLimit, can, audit: legacyAudit, tx }) {
  const guard = fn => ah(async (req, res) => { try { await fn(req, res); } catch (e) { if (e?.code && (e.http || HTTP[e.code] || e.message === e.code)) return fail(res, e.http || HTTP[e.code] || 400, e.code); throw e; } });
  const verifyLimit = rateLimit({ windowMs: 15 * 60_000, limit: 20, standardHeaders: true, legacyHeaders: false, message: { error: 'rate_limited' } });
  const dlLimit = rateLimit({ windowMs: 15 * 60_000, limit: 30, standardHeaders: true, legacyHeaders: false, message: { error: 'rate_limited' } });
  const uid = req => req.user.id, IDP = '/:id';
  const idOk = (req, res) => (isUuid(req.params.id) ? true : (fail(res, 404, 'not_found'), false));

  // session info for pages that arrive through a redirect (DigiLocker) and so never saw the login response
  app.get(`${V}/auth/session`, auth, (req, res) => res.json({ csrfToken: req.user.csrf, role: req.user.role }));
  // public: lets the sign-in page decide whether to show the DigiLocker button. Reveals only on/off, nothing about configuration.
  app.get(`${V}/digilocker/availability`, (_q, res) => res.json({ enabled: ia.status().digilocker.enabled }));
  app.get(`${V}/integrations/status`, auth, (_q, res) => res.json(ia.status()));

  // ---- consent (one purpose per record; no bundling) ----
  app.get(`${V}/consents`, auth, guard(async (req, res) => res.json({ current: await ia.consent.list(uid(req)), notices: ia.consent.notices() })));
  app.post(`${V}/consents`, auth, guard(async (req, res) => {
    const b = parse(z.object({ purpose: z.enum(PURPOSES), status: z.enum(['granted', 'declined']) }).strict(), req.body, res); if (!b) return;
    res.status(201).json(await ia.consent.record({ userId: uid(req), purpose: b.purpose, status: b.status, requestId: req.ctx?.requestId, correlationId: req.ctx?.correlationId }));
  }));
  app.post(`${V}/consents/:purpose/withdraw`, auth, guard(async (req, res) => {
    if (!PURPOSES.includes(req.params.purpose)) return fail(res, 404, 'not_found');
    res.json(req.params.purpose.startsWith('digilocker') ? await ia.digilocker.withdraw({ userId: uid(req), purpose: req.params.purpose }) : await ia.consent.record({ userId: uid(req), purpose: req.params.purpose, status: 'withdrawn' }));
  }));

  // ---- GST verification ----
  app.post(`${V}/verification/gst`, auth, verifyLimit, guard(async (req, res) => {
    const b = parse(z.object({ gstin: z.string().trim().min(15).max(15) }).strict(), req.body, res); if (!b) return;
    res.json(await ia.gst.verify({ userId: uid(req), gstin: b.gstin }));
  }));
  app.get(`${V}/verification/gst`, auth, guard(async (req, res) => res.json({ items: await ia.gst.list(uid(req)) })));
  app.post(`${V}/verification/gst/:id/confirm`, auth, guard(async (req, res) => { if (!idOk(req, res)) return; res.json(await ia.gst.confirm({ userId: uid(req), id: req.params.id })); }));
  app.get(`${V}/admin/verifications`, need('verification:read'), guard(async (req, res) => { const s = String(req.query.status || 'REQUIRES_MANUAL_REVIEW'); if (!['VERIFIED', 'PENDING', 'FAILED', 'REQUIRES_MANUAL_REVIEW', 'EXPIRED', 'CANCELLED'].includes(s)) return fail(res, 400, 'invalid_request'); res.json({ items: await ia.gst.queue({ status: s }) }); }));
  app.post(`${V}/admin/verifications/:id/review`, need('verification:write'), guard(async (req, res) => {
    if (!idOk(req, res)) return; const b = parse(z.object({ decision: z.enum(['approve', 'reject']), note: z.string().trim().min(5).max(500) }).strict(), req.body, res); if (!b) return;
    res.json(await ia.gst.review({ id: req.params.id, reviewerId: uid(req), decision: b.decision, note: b.note }));
  }));

  // ---- DigiLocker ----
  const sendAuthorize = (res, r) => res.json({ transactionId: r.transactionId, authorizeUrl: r.authorizeUrl });
  app.post(`${V}/digilocker/login/start`, dlLimit, guard(async (req, res) => { if (req.user) return fail(res, 400, 'already_signed_in'); sendAuthorize(res, await ia.digilocker.start({ purpose: 'login' })); }));
  app.post(`${V}/digilocker/link/start`, auth, dlLimit, guard(async (req, res) => { if (STAFF(req.user.role)) return fail(res, 403, 'forbidden'); sendAuthorize(res, await ia.digilocker.start({ purpose: 'link', userId: uid(req) })); }));
  app.post(`${V}/digilocker/documents/start`, auth, dlLimit, guard(async (req, res) => {
    const b = parse(z.object({ docTypes: z.array(z.string().regex(/^[A-Za-z0-9_.-]{1,40}$/)).min(1).max(10) }).strict(), req.body, res); if (!b) return;
    sendAuthorize(res, await ia.digilocker.start({ purpose: 'documents', userId: uid(req), docTypes: b.docTypes }));
  }));
  // Browser redirect target. Query values are validated, never reflected; only a fixed status word goes back to the portal.
  app.get(`${V}/digilocker/callback`, dlLimit, ah(async (req, res) => {
    const go = s => res.redirect(302, `${config.publicUrl}/account/#digilocker=${s}`);
    const q = z.object({ state: z.string().min(20).max(128), code: z.string().max(2048).optional(), error: z.string().max(100).optional() }).safeParse(req.query); if (!q.success) return go('invalid');
    let r; try { r = await ia.digilocker.callback(q.data); } catch (e) { if (e.code === 'invalid_callback') return go('invalid'); throw e; }
    if (r.status === 'VERIFIED' && r.transaction.purpose === 'login') { // issue the application's own session; DigiLocker tokens never reach the browser
      const sid = randomToken(), csrf = randomToken();
      const logged=await tx(async c=>{
        const user=(await c.query('SELECT role,is_active,email_verified,mfa_secret FROM users WHERE id=$1 FOR UPDATE',[r.userId])).rows[0];
        if(!user||user.role!=='customer'||!user.is_active||!user.email_verified)return 'failed';
        // Do not let the alternate login bypass an enrolled second factor.
        if(user.mfa_secret)return 'mfa_required';
        await c.query(`INSERT INTO sessions(id,user_id,csrf,expires_at) VALUES($1,$2,$3,now()+interval '8 hours')`,[sha256(sid),r.userId,csrf]);
        await legacyAudit(c,r.userId,'auth.login','user',r.userId,{via:'digilocker'});return 'ok';
      });
      if(logged!=='ok')return go(logged);
      res.cookie(SID(), sid, { httpOnly: true, secure: config.env === 'production', sameSite: 'lax', maxAge: 8 * 3600_000, path: '/' });
      return go('login_ok');
    }
    go(r.status === 'VERIFIED' ? 'ok' : r.status === 'CANCELLED' ? 'cancelled' : r.status === 'REQUIRES_MANUAL_REVIEW' ? 'review' : r.reason === 'not_linked' ? 'not_linked' : r.reason === 'conflict' ? 'conflict' : 'failed');
  }));
  app.get(`${V}/digilocker/status`, auth, guard(async (req, res) => res.json({ linked: await ia.digilocker.linked(uid(req)), documents: await ia.digilocker.documents(uid(req)), enabled: ia.status().digilocker.enabled })));
  app.get(`${V}/digilocker/transactions/:id`, auth, guard(async (req, res) => { if (!idOk(req, res)) return; const t = await ia.digilocker.getOwn(uid(req), req.params.id); if (!t) return fail(res, 404, 'not_found'); res.json(t); }));

  // ---- Agreements and eSign ----
  app.get(`${V}/agreements`, auth, guard(async (req, res) => {
    const items = await ia.esign.listOwn(uid(req));
    const rq = (await pool.query(`SELECT DISTINCT ON (agreement_id) id, agreement_id, status, error_code, expires_at FROM esign_requests WHERE user_id=$1 ORDER BY agreement_id, created_at DESC`, [uid(req)])).rows;
    const sg = new Set((await pool.query(`SELECT DISTINCT r.agreement_id FROM signed_documents s JOIN esign_requests r ON r.id=s.esign_request_id WHERE r.user_id=$1 AND s.verification_status='VERIFIED'`, [uid(req)])).rows.map(x => x.agreement_id));
    res.json({ items: items.map(a => { const r = rq.find(x => x.agreement_id === a.id); return { ...a, request: r ? { id: r.id, status: r.status, errorCode: r.error_code, expiresAt: r.expires_at } : null, signedAvailable: sg.has(a.id) }; }), esignEnabled: ia.status().esign.enabled });
  }));
  app.get(`${V}/agreements/:id/document`, auth, guard(async (req, res) => {
    if (!idOk(req, res)) return; const which = ['signed', 'review'].includes(req.query.which) ? req.query.which : 'original';
    const d = await ia.esign.getDocument({ agreementId: req.params.id, which, actor: { id: uid(req), role: req.user.role }, staffAllowed: can(req.user.role, 'agreement:read') });
    res.set({ 'Content-Type': 'application/pdf', 'Content-Disposition': `attachment; filename="${downloadFilename(which === 'signed' ? 'Signed-Agreement' : which === 'review' ? 'Agreement-Review-Copy' : 'Agreement', [String(d.name || '').replace(/\.pdf$/i, ''), req.params.id], 'pdf')}"`, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' }).send(d.buf);
  }));
  app.post(`${V}/agreements/:id/sign`, auth, guard(async (req, res) => {
    if (!idOk(req, res)) return; const b = parse(z.object({ consent: z.literal(true), signerName: z.string().trim().max(120).optional() }).strict(), req.body, res); if (!b) return;
    const r = await ia.esign.start({ agreementId: req.params.id, userId: uid(req), consentAccepted: b.consent, signerName: b.signerName }); res.json({ request: r.request, redirectUrl: r.redirectUrl });
  }));
  app.get(`${V}/esign/requests/:id`, auth, guard(async (req, res) => { if (!idOk(req, res)) return; const r = await ia.esign.getRequestOwn(uid(req), req.params.id); if (!r) return fail(res, 404, 'not_found'); res.json(r); }));
  app.post(`${V}/esign/requests/:id/cancel`, auth, guard(async (req, res) => { if (!idOk(req, res)) return; res.json(await ia.esign.cancel({ userId: uid(req), requestId: req.params.id })); }));
  // The PDF is sent as the raw request body (application/pdf); the global JSON parser has a 100 KB cap, so base64-in-JSON would not fit.
  app.post(`${V}/admin/agreements`, need('agreement:write'), express.raw({ type: 'application/pdf', limit: Math.max(config.maxUploadBytes, 5 * 1024 * 1024) }), guard(async (req, res) => {
    const q = parse(z.object({ kind: z.enum(['customer_onboarding', 'vendor', 'service', 'amc', 'purchase', 'quotation_acceptance', 'other']), userId: z.string().uuid(), title: z.string().trim().min(3).max(200) }).strict(), req.query, res); if (!q) return;
    if (!(ia.cfg.esign.allowedKinds || []).includes(q.kind)) return fail(res, 409, 'agreement_kind_not_approved'); // advocate decision gate: see /admin/compliance/decisions
    if (!Buffer.isBuffer(req.body) || !req.body.length) return fail(res, 400, 'invalid_pdf');
    res.status(201).json(await ia.esign.createAgreement({ kind: q.kind, userId: q.userId, title: q.title, pdf: req.body, createdBy: uid(req) }));
  }));
  app.get(`${V}/admin/customers/lookup`, need('customer:read'), guard(async (req, res) => {
    const q = parse(z.object({ q: z.string().trim().min(3).max(100) }).strict(), req.query, res); if (!q) return;
    const like = q.q.replace(/[\\%_]/g, m => '\\' + m) + '%';
    res.json({ items: (await pool.query(`SELECT id, email, organisation FROM users WHERE role='customer' AND (lower(email) LIKE lower($1) OR lower(organisation) LIKE lower($1)) ORDER BY email LIMIT 10`, [like])).rows });
  }));
  app.get(`${V}/admin/esign/review`, need('agreement:write'), guard(async (_q, res) => res.json({ items: await ia.esign.reviewQueue() })));
  app.post(`${V}/admin/esign/requests/:id/review`, need('agreement:write'), guard(async (req, res) => {
    if (!idOk(req, res)) return; const b = parse(z.object({ decision: z.enum(['approve', 'reject']), note: z.string().trim().min(5).max(500) }).strict(), req.body, res); if (!b) return;
    res.json(await ia.esign.manualReview({ requestId: req.params.id, reviewerId: uid(req), decision: b.decision, note: b.note }));
  }));

  // ---- audit search, chain check and 4-hour evidence export ----
  app.get(`${V}/admin/audit/events`, need('audit:read'), guard(async (req, res) => {
    const q = parse(z.object({ from: z.string().datetime().optional(), to: z.string().datetime().optional(), category: z.enum(CATEGORIES).optional(), userId: z.string().uuid().optional(), requestId: z.string().regex(/^[A-Za-z0-9._:-]{1,120}$/).optional(), correlationId: z.string().regex(/^[A-Za-z0-9._:-]{1,120}$/).optional(),
      provider: z.string().regex(/^[A-Za-z0-9._:-]{1,60}$/).optional(), providerRef: z.string().regex(/^[A-Za-z0-9._:-]{1,120}$/).optional(), outcome: z.enum(['success', 'failure', 'denied', 'pending', 'error']).optional(), before: z.coerce.number().int().positive().optional(), limit: z.coerce.number().int().min(1).max(200).default(100) }).strict(), req.query, res); if (!q) return;
    const w = [], p = []; const add = (c, v) => { p.push(v); w.push(c.replace('?', '$' + p.length)); };
    if (q.from) add('at >= ?', q.from); if (q.to) add('at < ?', q.to); if (q.category) add('category = ?', q.category); if (q.userId) add('actor_id = ?::uuid', q.userId); if (q.requestId) add('request_id = ?', q.requestId); if (q.correlationId) add('correlation_id = ?', q.correlationId);
    if (q.provider) add('provider = ?', q.provider); if (q.providerRef) add('provider_ref = ?', q.providerRef); if (q.outcome) add('outcome = ?', q.outcome); if (q.before) add('id < ?', q.before);
    p.push(q.limit); const rows = (await pool.query(`SELECT id,event_id,at,category,event_type,severity,actor_id,actor_role,request_id,correlation_id,target_type,target_id,action,outcome,provider,provider_ref,error_code,component,detail FROM audit_events ${w.length ? 'WHERE ' + w.join(' AND ') : ''} ORDER BY id DESC LIMIT $${p.length}`, p)).rows;
    await ia.audit.safeRecord({ category: 'admin', eventType: 'audit.searched', actorId: uid(req), outcome: 'success', detail: { filters: Object.keys(q).filter(k => k !== 'limit'), returned: rows.length } });
    res.json({ items: rows, next: rows.length === q.limit ? rows[rows.length - 1].id : null });
  }));
  app.get(`${V}/admin/audit/verify`, need('audit:read'), guard(async (req, res) => { const v = await ia.audit.verifyChain(); await ia.audit.safeRecord({ category: 'admin', eventType: 'audit.chain_verified', actorId: uid(req), severity: v.first_bad_id ? 'critical' : 'info', outcome: v.first_bad_id ? 'failure' : 'success', detail: v }); res.json({ checked: Number(v.checked), intact: v.first_bad_id == null, firstBadId: v.first_bad_id }); }));
  const scopeZ = z.object({ from: z.string().datetime(), to: z.string().datetime(), categories: z.array(z.enum(CATEGORIES)).max(13).optional(), userId: z.string().uuid().optional(), requestId: z.string().max(120).optional(), correlationId: z.string().max(120).optional(), provider: z.string().max(60).optional(), providerRef: z.string().max(120).optional() }).strict();
  app.post(`${V}/admin/log-requests`, need('audit:export'), guard(async (req, res) => {
    const b = parse(z.object({ reference: z.string().trim().min(3).max(200), authority: z.string().trim().min(3).max(200), legalBasis: z.string().trim().min(3).max(500), scope: scopeZ }).strict(), req.body, res); if (!b) return;
    res.status(201).json(await ia.exportRequests.create({ reference: b.reference, authority: b.authority, legalBasis: b.legalBasis, requestedBy: uid(req), scope: b.scope }));
  }));
  app.get(`${V}/admin/log-requests`, need('audit:export'), guard(async (_q, res) => res.json({ items: await ia.exportRequests.slaReport() })));
  for (const [name, fn] of [['authorize', (id, u) => ia.exportRequests.authorize(id, u)], ['collect', (id, u) => ia.exportRequests.collect(id, u)], ['review', (id, u) => ia.exportRequests.review(id, u)], ['generate', (id, u) => ia.exportRequests.generate(id, u)]])
    app.post(`${V}/admin/log-requests/:id/${name}`, need('audit:export'), guard(async (req, res) => { if (!idOk(req, res)) return; const r = await fn(req.params.id, uid(req)); res.json({ id: r.id, status: r.status, sourceGaps: r.source_gaps }); }));
  app.post(`${V}/admin/log-requests/:id/deliver`, need('audit:export'), guard(async (req, res) => { if (!idOk(req, res)) return; const b = parse(z.object({ deliveredTo: z.string().trim().min(3).max(200), note: z.string().max(500).optional() }).strict(), req.body, res); if (!b) return; const r = await ia.exportRequests.deliver(req.params.id, uid(req), b); res.json({ id: r.id, status: r.status, deliveredAt: r.delivered_at }); }));
  app.post(`${V}/admin/log-requests/:id/reject`, need('audit:export'), guard(async (req, res) => { if (!idOk(req, res)) return; const b = parse(z.object({ reason: z.string().trim().min(3).max(500) }).strict(), req.body, res); if (!b) return; const r = await ia.exportRequests.reject(req.params.id, uid(req), b.reason); res.json({ id: r.id, status: r.status }); }));
  app.get(`${V}/admin/log-requests/:id`, need('audit:export'), guard(async (req, res) => {
    if (!idOk(req, res)) return; const r = (await pool.query(`SELECT * FROM log_export_requests WHERE id=$1`, [req.params.id])).rows[0]; if (!r) return fail(res, 404, 'not_found');
    let files = []; if (['exported', 'delivered'].includes(r.status) && r.export_path) { try { const m = readManifest(r.export_path, ia.cfg.log.exportKey); files = m.files.map(f => ({ file: f.file, name: f.plaintext_name, bytes: f.plaintext_bytes, sha256: f.plaintext_sha256, encrypted: !!f.encrypted })); files.push({ file: ia.cfg.log.exportKey ? 'MANIFEST.json.enc' : 'MANIFEST.json', name: 'manifest', manifest: true }); } catch { files = []; } }
    res.json({ id: r.id, reference: r.reference, authority: r.requesting_authority, legalBasis: r.legal_basis, scope: r.scope, status: r.status, receivedAt: r.received_at, deadlineAt: r.deadline_at, authorizedAt: r.authorized_at, collectionCompletedAt: r.collection_completed_at, reviewCompletedAt: r.review_completed_at, exportGeneratedAt: r.export_generated_at, deliveredAt: r.delivered_at, deliveredTo: r.delivered_to, manifestSha256: r.manifest_sha256, sourceGaps: r.source_gaps, files });
  }));
  app.get(`${V}/admin/log-requests/:id/files/:name`, need('audit:export'), guard(async (req, res) => {
    if (!idOk(req, res)) return; const r = (await pool.query(`SELECT id, status, export_path FROM log_export_requests WHERE id=$1`, [req.params.id])).rows[0]; if (!r || !['exported', 'delivered'].includes(r.status)) return fail(res, 404, 'not_found');
    const m = readManifest(r.export_path, ia.cfg.log.exportKey), MAN = ia.cfg.log.exportKey ? 'MANIFEST.json.enc' : 'MANIFEST.json', f = req.params.name === MAN ? { file: MAN } : m.files.find(x => x.file === req.params.name); if (!f) return fail(res, 404, 'not_found'); // only files listed in the manifest; the name is never used as a path
    await ia.audit.safeRecord({ category: 'admin', eventType: 'log_export.file_downloaded', actorId: uid(req), severity: 'notice', targetType: 'log_export_request', targetId: r.id, detail: { file: f.file } });
    res.set({ 'Content-Type': 'application/octet-stream', 'Content-Disposition': `attachment; filename="${f.file}"`, 'Cache-Control': 'no-store' }).send(fs.readFileSync(path.join(r.export_path, f.file)));
  }));

  app.get(`${V}/admin/compliance/decisions`, need('compliance:read'), (_q, res) => res.json({ items: DECISIONS, esignAllowedKinds: ia.cfg.esign.allowedKinds || [], note: 'Checklist of who must decide what. It does not record that a decision was made.' }));

  // ---- compliance monitoring (aggregates only: no identifiers, documents or government numbers) ----
  app.get(`${V}/admin/compliance/summary`, need('compliance:read'), guard(async (_q, res) => {
    const q = async (sql, p = []) => (await pool.query(sql, p)).rows;
    const [providers, gst, dl, es, consents, sec, exp, ret] = await Promise.all([
      q(`SELECT provider, kind, count(*)::int AS calls, count(*) FILTER (WHERE status IN ('FAILED'))::int AS failed, count(*) FILTER (WHERE status='REQUIRES_MANUAL_REVIEW')::int AS manual_review, round(avg(duration_ms))::int AS avg_ms, max(duration_ms)::int AS max_ms FROM integration_transactions WHERE created_at > now()-interval '24 hours' GROUP BY 1,2 ORDER BY 1,2`),
      q(`SELECT verification_status AS status, count(*)::int AS n FROM business_verifications GROUP BY 1`),
      q(`SELECT status, count(*)::int AS n FROM digilocker_transactions WHERE created_at > now()-interval '30 days' GROUP BY 1`),
      q(`SELECT status, count(*)::int AS n FROM esign_requests GROUP BY 1`),
      q(`SELECT purpose, status, count(*)::int AS n FROM (SELECT DISTINCT ON (user_id, purpose) purpose, status FROM consent_records ORDER BY user_id, purpose, created_at DESC, id DESC) c GROUP BY 1,2 ORDER BY 1,2`),
      q(`SELECT count(*) FILTER (WHERE event_type='auth.login_failed' AND at > now()-interval '24 hours')::int AS failed_logins_24h, count(*) FILTER (WHERE severity IN ('error','critical') AND at > now()-interval '24 hours')::int AS high_severity_24h, count(*) FILTER (WHERE category='security' AND at > now()-interval '24 hours')::int AS security_events_24h FROM audit_events`),
      q(`SELECT count(*) FILTER (WHERE status NOT IN ('delivered','rejected','failed'))::int AS open, count(*) FILTER (WHERE status NOT IN ('delivered','rejected','failed') AND deadline_at < now())::int AS overdue, count(*) FILTER (WHERE delivered_at IS NOT NULL AND delivered_at <= deadline_at)::int AS delivered_in_sla, count(*) FILTER (WHERE delivered_at IS NOT NULL AND delivered_at > deadline_at)::int AS delivered_late FROM log_export_requests`),
      q(`SELECT min(at) AS oldest_event_at, count(*)::bigint AS events_total FROM audit_events`),
    ]);
    const days = ret[0].oldest_event_at ? Math.floor((Date.now() - new Date(ret[0].oldest_event_at)) / 86400e3) : 0;
    res.json({ providers: ia.status(), providerActivity24h: providers, gstVerifications: gst, digilockerTransactions30d: dl, esignRequests: es, consents, security: sec[0], logExports: exp[0], retention: { configuredDays: ia.cfg.log.retentionDays, oldestEventAt: ret[0].oldest_event_at, daysHeld: days, eventsTotal: Number(ret[0].events_total) } });
  }));
}
