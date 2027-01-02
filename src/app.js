import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import rateLimit from 'express-rate-limit';
import { marginOf, divRound } from './margin.js';
import { makeStepUpGuard, REAUTH_WINDOW_MINUTES } from './stepUp.js';
import { z } from 'zod';
import { config } from './config.js';
import { pool, tx } from './db.js';
import { computeQuotation, GSTIN_RE, stateFromGstin } from './gst.js';
import { enabled as payOn, createOrder, refundPayment, verifyCheckout, verifyWebhook as rzVerify } from './payments.js';
import { computeCredit } from './credit.js';
import { sniff, MIME, safeName, putFile, getFile, deleteFile, scan } from './files.js';
import { stripMetadata } from './imgclean.js';
import { creditNotePdf } from './documents/creditnote.js';
import { quotationPdf } from './documents/quotation.js';
import { invoicePdf } from './documents/invoice.js';
import { purchaseOrderPdf } from './documents/purchaseorder.js';
import { QUOTE_ISSUER } from './documents/issuer.js';
import { downloadFilename, documentDate, attachmentFilename } from './documents/filename.js';
import { requestContext, setActor } from './logging/context.js';
import { createIntegrations } from './integrations/index.js';
import { safeNext, homeFor } from './redirect.js';
import { mountStorefront, mountPortalPages } from './storefront.js';
import { listPage, readList } from './listPagination.js';
import { mountProductPages } from './productPages.js';
import { productSpecifications } from './productSpecifications.js';
import { mountPublicCallbacks, mountIntegrationRoutes } from './routes/integrations.js';
import { mountOrgRoutes } from './routes/orgs.js';
import { mountEmailPrefRoutes } from './routes/emailprefs.js';
import { mountInboxRoutes } from './routes/inbox.js';
import { mountEnquiryRoutes } from './routes/enquiry.js';
import { websiteEnquiryCors, mountWebsiteEnquiryRoutes } from './routes/websiteEnquiry.js';
import { mountAssessmentRoutes } from './routes/assessment.js';
import { mountSelfServiceRoutes } from './routes/selfservice.js';
import { mountPriceHistoryRoutes } from './routes/pricehistory.js';
import { mountAssetRoutes } from './routes/assets.js';
import { mountReportScheduleRoutes } from './routes/reportschedules.js';
import { mountManualPaymentRoutes, getSettings as paySettings, manualEnabled } from './routes/manualpay.js';
import { mountReceiptRoutes } from './routes/receipts.js';
import { runDueSchedules } from './reportSchedule.js';
import { csv, rupees, reportRows } from './csv.js';
import { buildGstr1, gstr1Csv, gstr1Pdf } from './gstr1.js';
import { DOCUMENT_ISSUER, issuerRows } from './documents/identity.js';
import { mountSolutionRoutes } from './routes/solution.js';
import { mountCustomerMfa, consumeCustomerRecovery } from './routes/customer-mfa.js';
import { mountCustomerWorkspace } from './routes/customer-workspace.js';
import { orgAccess } from './orgs.js';
import { openMfaSecret } from './mfaSecret.js';
import { createAlerter } from './securityAlerts.js';
import { rfqReceived, rfqStatus, orderConfirmed, paymentReceived, orderStatus, ticketStatus, warrantyClaim, fanMail } from './notify.js';
import { totpStep, normaliseBackup, hashBackup, sha256, randomToken, safeEq, hashPassword, verifyPassword, passwordProblem, totpOk, can, PERMS } from './security.js';

const ADMIN_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'admin');
const ah = fn => (req, res, next) => fn(req, res, next).catch(next);
const fail = (res, code, error, detail) => res.status(code).json({ error, ...(detail ? { detail } : {}) });
const parse = (schema, data, res) => { const r = schema.safeParse(data); if (!r.success) { fail(res, 400, 'invalid_request', r.error.issues.map(i => i.path.join('.') + ': ' + i.message)); return null; } return r.data; };
// RFQ tracking: staff may move an RFQ only along these edges. 'quoted' is set by creating a quotation and
// 'rejected' / 'converted_to_order' by the customer's decision, so none of those three is a manual target.
const RFQ_FLOW = {
  submitted: ['under_review', 'closed'],
  under_review: ['distributor_price_pending', 'availability_pending', 'quotation_preparation', 'closed'],
  distributor_price_pending: ['under_review', 'availability_pending', 'quotation_preparation', 'closed'],
  availability_pending: ['under_review', 'distributor_price_pending', 'quotation_preparation', 'closed'],
  quotation_preparation: ['under_review', 'distributor_price_pending', 'availability_pending', 'closed'],
  quoted: ['quotation_preparation', 'revision_requested', 'expired', 'closed'],
  revision_requested: ['quotation_preparation', 'closed'],
  rejected: ['quotation_preparation', 'closed'], expired: ['quotation_preparation', 'closed'], converted_to_order: [], closed: [],
};
// Changes the RFQ status and appends an immutable history row in the caller's transaction.
const setRfqStatus = async (c, rfqId, to, actor, note) => {
  const from = (await c.query('SELECT status FROM rfqs WHERE id=$1 FOR UPDATE', [rfqId])).rows[0]?.status; if (!from || from === to) return false;
  await c.query('UPDATE rfqs SET status=$2 WHERE id=$1', [rfqId, to]);
  const hid = (await c.query('INSERT INTO rfq_status_history(rfq_id,from_status,to_status,actor,note) VALUES($1,$2,$3,$4,$5) RETURNING id', [rfqId, from, to, actor ?? null, note ?? null])).rows[0].id;
  await rfqStatus(c, rfqId, to, hid); return true; // the customer is told about the statuses that matter to them (the staff note is never included)
};
const audit = (c, actor, action, entity, id, detail) => c.query('INSERT INTO audit_log(actor,action,entity,entity_id,detail) VALUES($1,$2,$3,$4,$5)', [actor, action, entity, id, detail ?? null]);
const fy = (d = new Date()) => { const y = d.getUTCMonth() >= 3 ? d.getUTCFullYear() : d.getUTCFullYear() - 1; return `${y}-${String(y + 1).slice(2)}`; };
const cy = (d = new Date()) => new Date(d.getTime() + 330 * 60000).getUTCFullYear(); // calendar year in IST (RFQ numbers: SRTS-RFQ-2026-00001)
const ym = () => { const d = new Date(); return `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, '0')}`; }; // YYYYMM used in document numbers
const nextNo = async (c, key, w = 4) => String((await c.query('INSERT INTO counters(key,val) VALUES($1,1) ON CONFLICT(key) DO UPDATE SET val=counters.val+1 RETURNING val', [key])).rows[0].val).padStart(w, '0');
// Queue only; scripts/send-mail.js delivers it (SMTP). `link` becomes the button in the branded email.
const email = (c, to, subject, body, link = null) => c.query('INSERT INTO outbox(to_email,subject,body,link) VALUES($1,$2,$3,$4)', [to, subject, body, link]);
// Record money received (idempotent per gateway payment id) and mark the order paid only if the amount matches the order.
async function markPaid(c, { orderId, paymentId, amount, provider }) {
  const ins = await c.query('INSERT INTO payments(provider,gateway_payment_id,order_id,amount_paise) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING', [provider, paymentId, orderId, amount]);
  if (!ins.rowCount) return 'duplicate';
  const u = await c.query(`UPDATE orders SET payment_status='paid', status=CASE WHEN status='pending_payment' THEN 'confirmed' ELSE status END WHERE id=$1 AND total_paise=$2 AND payment_status='unpaid'`, [orderId, amount]);
  await audit(c, null, u.rowCount ? 'payment.captured' : 'payment.mismatch', 'order', orderId, { provider, payment: paymentId, amount });
  if (u.rowCount) await paymentReceived(c, orderId);
  return u.rowCount ? 'paid' : 'mismatch';
}
// Issues the GST invoice for an order inside the caller's transaction (used by the admin 'issue invoice' button and by payment approval).
async function issueInvoice(c, orderId, userId, b) {
  const o = (await c.query('SELECT * FROM orders WHERE id=$1 FOR UPDATE', [orderId])).rows[0]; if (!o) return { code: 404 };
  if (o.status === 'cancelled') return { code: 409, error: 'order_cancelled' };
  if ((await c.query('SELECT 1 FROM invoices WHERE order_id=$1', [o.id])).rowCount) return { code: 409, error: 'already_invoiced' };
  const q = (await c.query('SELECT * FROM quotations WHERE id=$1', [o.quotation_id])).rows[0];
  const rf = (await c.query('SELECT r.*,u.organisation,u.email,u.billing_address FROM rfqs r JOIN users u ON u.id=r.user_id WHERE r.id=$1', [q.rfq_id])).rows[0];
  const ls = (await c.query('SELECT * FROM quotation_lines WHERE quotation_id=$1 ORDER BY line_no', [q.id])).rows;
  const gross = ls.reduce((s, l) => s + l.qty * l.unit_paise, 0), total = Math.floor((q.total_paise + 50) / 100) * 100, now = new Date();
  const number = `SRTS-INV-${ym()}-${await nextNo(c, 'inv-' + ym(), 3)}`;
  const id = (await c.query('INSERT INTO invoices(number,order_id,user_id,buyer_name,buyer_address,buyer_state_code,buyer_gstin,po_no,po_date,transport_mode,despatch_note,place_of_supply,gross_paise,discount_paise,taxable_paise,cgst_paise,sgst_paise,igst_paise,round_off_paise,total_paise,created_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21) RETURNING id',
    [number, o.id, o.user_id, rf.organisation || rf.email, rf.billing_address || rf.delivery_location, rf.place_of_supply, rf.gstin, b.po_no ?? (await c.query('SELECT po_number FROM order_documents WHERE order_id=$1 AND po_number IS NOT NULL ORDER BY created_at DESC LIMIT 1', [o.id])).rows[0]?.po_number ?? null, b.po_date ?? null, b.transport_mode ?? null, b.despatch_note ?? null, q.place_of_supply, gross, q.discount_paise, q.taxable_paise, q.cgst_paise, q.sgst_paise, q.igst_paise, total - q.total_paise, total, userId])).rows[0].id;
  for (const l of ls) await c.query('INSERT INTO invoice_lines VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)', [id, l.line_no, l.description, l.hsn_sac, l.qty, l.unit_paise, l.qty * l.unit_paise, l.gst_bps, l.taxable_paise, l.cgst_paise, l.sgst_paise, l.igst_paise]);
  await audit(c, userId, 'invoice.issue', 'invoice', id, { number, total }); return { code: 201, body: { id, number, total_paise: total } };
}
// Keep orders.payment_status in step with the refunds that are pending or processed.
async function syncRefundStatus(c, orderId) {
  const o = (await c.query('SELECT total_paise,payment_status FROM orders WHERE id=$1 FOR UPDATE', [orderId])).rows[0]; if (!o || o.payment_status === 'unpaid') return;
  const sum = Number((await c.query(`SELECT coalesce(sum(amount_paise),0)::bigint s FROM refunds WHERE order_id=$1 AND status<>'failed'`, [orderId])).rows[0].s);
  await c.query('UPDATE orders SET payment_status=$1 WHERE id=$2', [sum === 0 ? 'paid' : sum >= o.total_paise ? 'refunded' : 'partially_refunded', orderId]);
}
const DUMMY_HASH = await hashPassword('dummy-password-for-timing');
const STAFF = r => r !== 'customer';
const SID = () => (config.env === 'production' ? '__Host-sid' : 'sid'); // __Host- prefix: Secure, path=/, no Domain, cannot be set by a subdomain

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  if (config.env === 'production') app.set('trust proxy', 1);
  // Integrations (GST, DigiLocker, eSign, audit chain, log export). Providers stay disabled until configured; see docs/integrations.
  const ia = createIntegrations({ db: pool, cfg: config.integrations, env: config.env, files: { put: putFile, get: getFile, scan }, supportEmail: config.supportEmail });
  app.use(requestContext({ trustProxyHeaders: config.env === 'production' }));
  app.use(helmet({ contentSecurityPolicy: { directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] } }, hsts: { maxAge: 31536000, includeSubDomains: true }, referrerPolicy: { policy: 'no-referrer' } }));
  app.use(websiteEnquiryCors);
  app.use((req, res, next) => { // CORS allowlist; credentials only for listed origins
    const o = req.get('origin');
    if (req.path.toLowerCase().replace(/\/$/, '') === '/api/v1/public/website-enquiry') return next();
    if (o && config.corsOrigins.includes(o)) { res.set({ 'Access-Control-Allow-Origin': o, 'Access-Control-Allow-Credentials': 'true', 'Access-Control-Allow-Headers': 'content-type,x-csrf-token', 'Access-Control-Allow-Methods': 'GET,POST,PATCH,PUT,DELETE', Vary: 'Origin' }); }
    if (req.method === 'OPTIONS') return res.sendStatus(204);
    next();
  });
  app.use((_q, res, next) => { res.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=(self)'); next(); });
  app.use('/api/', (_q, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
  app.use(['/api', '/admin', '/account'], (_q, res, next) => { res.set('X-Robots-Tag', 'noindex, nofollow'); next(); }); // private areas stay out of search results even if linked (robots.txt alone is not enough)
  app.get('/healthz', ah(async (_q, res) => { await pool.query('SELECT 1'); res.json({ ok: true }); }));

  // Admin dashboard: static files served same-origin under /admin with a strict, route-specific CSP (no inline scripts).
  app.use('/admin', (_q, res, next) => {
    res.setHeader('Content-Security-Policy', "default-src 'none'; script-src 'self'; style-src 'self' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data:; connect-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'");
    res.setHeader('Cache-Control', 'no-store'); next();
  }, express.static(ADMIN_DIR, { index: 'index.html', dotfiles: 'deny' }));

  app.use('/account', (_q, res, next) => { // customer portal, same CSP rules as the admin
    res.setHeader('Content-Security-Policy', "default-src 'none'; script-src 'self' https://checkout.razorpay.com; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data: https://cdn.razorpay.com; connect-src 'self' https://api.razorpay.com https://lumberjack.razorpay.com; frame-src https://api.razorpay.com; base-uri 'none'; form-action 'self'; frame-ancestors 'none'"); // Razorpay Checkout needs these hosts
    res.setHeader('Cache-Control', 'no-store'); next();
  }, express.static(path.join(ADMIN_DIR, '..', 'account'), { index: 'index.html', dotfiles: 'deny' }));

  mountPortalPages(app, ADMIN_DIR);

  mountStorefront(app, undefined, { base: config.publicUrl, contact: `mailto:${config.supportEmail}` });
  const productUrls = mountProductPages(app, { pool, base: config.publicUrl });
  app.locals.sitemapExtra = async () => config.sitemapProductPages ? [{ path: '/products' }, ...await productUrls()] : []; // product pages are listed in sitemap.xml only when SITEMAP_PRODUCT_PAGES=true // public website at / (and /marketplace/); the portal, admin and API keep their own paths and CSP

  // Payment webhook: raw body so the HMAC is computed over exactly what the gateway signed. Idempotent by event id.
  app.post('/api/v1/payments/webhook', express.raw({ type: 'application/json', limit: '100kb' }), ah(async (req, res) => {
    if (!Buffer.isBuffer(req.body)) return fail(res, 400, 'invalid_request'); // wrong or missing content-type
    if (req.get('x-razorpay-signature')) { // Razorpay webhook: signed with the webhook secret, deduplicated by x-razorpay-event-id
      if (!rzVerify(req.body, req.get('x-razorpay-signature'))) { alertOp('webhook_bad_signature', 'provider: razorpay'); ia.logger.warn('webhook_bad_signature', { provider: 'razorpay', request_id: req.ctx?.requestId }); return fail(res, 401, 'bad_signature'); } // logged, not written to the database, so unauthenticated floods cannot grow a table
      let ev; try { ev = JSON.parse(req.body.toString('utf8')); } catch { return fail(res, 400, 'invalid_request'); }
      const eid = (req.get('x-razorpay-event-id') || '').slice(0, 100); if (!eid) return fail(res, 400, 'invalid_request');
      const pe = ev?.payload?.payment?.entity;
      const out = await tx(async c => {
        if (!(await c.query('INSERT INTO payment_events(provider,event_id,payload) VALUES($1,$2,$3) ON CONFLICT DO NOTHING', ['razorpay', eid, ev])).rowCount) return { duplicate: true };
        const re = ev?.payload?.refund?.entity;
        if (['refund.processed', 'refund.failed'].includes(ev.event) && re?.id) {
          const r = (await c.query('UPDATE refunds SET status=$2, updated_at=now() WHERE gateway_refund_id=$1 RETURNING order_id', [re.id, ev.event === 'refund.processed' ? 'processed' : 'failed'])).rows[0];
          if (r) { await syncRefundStatus(c, r.order_id); await audit(c, null, ev.event, 'order', r.order_id, { refund: re.id }); }
        }
        if (['payment.captured', 'order.paid'].includes(ev.event) && pe?.order_id && pe?.id) { const o = (await c.query('SELECT id FROM orders WHERE gateway_order_id=$1', [pe.order_id])).rows[0]; if (o) await markPaid(c, { orderId: o.id, paymentId: pe.id, amount: pe.amount, provider: 'razorpay' }); }
        return { duplicate: false };
      });
      return res.json({ received: true, ...out });
    }
    const sig = req.get('x-signature') || '';
    const expect = crypto.createHmac('sha256', config.webhookSecret || '').update(req.body).digest('hex');
    if (!config.webhookSecret || !safeEq(sig, expect)) { alertOp('webhook_bad_signature', 'provider: generic'); ia.logger.warn('webhook_bad_signature', { provider: 'generic', request_id: req.ctx?.requestId }); return fail(res, 401, 'bad_signature'); }
    let ev; try { ev = JSON.parse(req.body.toString('utf8')); } catch { return fail(res, 400, 'invalid_request'); }
    const e = parse(z.object({ id: z.string().min(1).max(100), event: z.string().max(50), order_id: z.string().uuid().optional(), amount_paise: z.number().int().optional() }).passthrough(), ev, res); if (!e) return;
    const result = await tx(async c => {
      const ins = await c.query('INSERT INTO payment_events(provider,event_id,payload) VALUES($1,$2,$3) ON CONFLICT DO NOTHING', ['gateway', e.id, ev]);
      if (!ins.rowCount) return { duplicate: true };
      if (e.event === 'payment.captured' && e.order_id) {
        const u = await c.query(`UPDATE orders SET payment_status='paid', status=CASE WHEN status='pending_payment' THEN 'confirmed' ELSE status END WHERE id=$1 AND total_paise=$2 AND payment_status='unpaid'`, [e.order_id, e.amount_paise]);
        await audit(c, null, u.rowCount ? 'payment.captured' : 'payment.mismatch', 'order', e.order_id, { event: e.id, amount: e.amount_paise });
        if (u.rowCount) await paymentReceived(c, e.order_id);
      }
      return { duplicate: false };
    });
    res.json({ received: true, ...result });
  }));

  mountPublicCallbacks(app, { ia, express, fail, ah, V: '/api/v1' }); // raw-body, signature-authenticated; must precede express.json
  app.use(cookieParser());
  app.use(ah(async (req, _res, next) => { // session lookup (opaque token, only its hash is stored)
    const sid = req.cookies?.[SID()];
    if (typeof sid === 'string' && sid.length < 100) {
      const { rows } = await pool.query(`SELECT u.id,u.email,u.role,s.csrf FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.id=$1 AND NOT s.revoked AND u.is_active AND s.expires_at>now() AND s.last_seen > now() - (CASE WHEN u.role='customer' THEN interval '2 hours' ELSE interval '30 minutes' END)`, [sha256(sid)]); // idle timeout: 2 h customers, 30 min staff
      if (rows[0]) { req.user = rows[0]; setActor(req, rows[0], sid); await pool.query(`UPDATE sessions SET last_seen=now() WHERE id=$1 AND last_seen < now() - interval '1 minute'`, [sha256(sid)]); }
    }
    next();
  }));
  app.use((req, res, next) => { // CSRF: authenticated unsafe requests must echo the per-session token
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method) || !req.user) return next();
    if (!safeEq(req.get('x-csrf-token') || '', req.user.csrf)) return fail(res, 403, 'csrf');
    next();
  });
  app.use((req,res,next)=>{
    const expected=req.get('x-workspace-account');
    if(req.user&&expected&&expected!==req.user.id)return fail(res,409,'account_changed');
    next();
  });
  const auth = (req, res, next) => req.user ? next() : fail(res, 401, 'unauthenticated');
  // Organisation scope (src/orgs.js): ids a customer may read for an area (themselves only if they are an individual or their role lacks the area), and whether their role allows an action.
  const scoped = async (req, perm, own = true) => (await orgAccess(pool, req.user)).ids(perm, own);
  const mayDo = async (req, perm) => (await orgAccess(pool, req.user)).can(perm);
  const alertOp = createAlerter({ send: (subject, body) => email(pool, config.supportEmail, subject, body) }); // F-15: threshold alerts to the operator
  const deny = req => { alertOp('access_denied'); ia.logger.warn('access_denied', { path: req.path, method: req.method, role: req.user?.role, user_id: req.user?.id, request_id: req.ctx?.requestId }); }; // A01/A09: failed access checks are logged (no body, no query string)
  const reauthLimit = rateLimit({ windowMs: 15 * 60_000, limit: config.reauthRateMax, standardHeaders: true, legacyHeaders: false, message: { error: 'rate_limited' } }); // own bucket, so a few refunds never use up the sign-in allowance
  const stepUp = makeStepUpGuard({ enabled: config.stepUpReauth, fail, isFresh: async req => (await pool.query(`SELECT 1 FROM sessions WHERE id=$1 AND reauth_at > now() - ($2::int * interval '1 minute')`, [sha256(req.cookies?.[SID()] || ''), REAUTH_WINDOW_MINUTES])).rowCount === 1 });
  const need = perm => (req, res, next) => !req.user ? fail(res, 401, 'unauthenticated') : can(req.user.role, perm) ? next() : (deny(req), fail(res, 403, 'forbidden'));
  // One bucket per purpose (F-13): the same allowance each, but sign-ins from an office never use up registration or password-reset attempts, and the reverse.
  const mkAuthLimit = () => rateLimit({ windowMs: 15 * 60_000, limit: config.authRateMax, standardHeaders: true, legacyHeaders: false, message: { error: 'rate_limited' } });
  const signupLimit = mkAuthLimit(), loginLimit = mkAuthLimit(), resetLimit = mkAuthLimit(), pwdLimit = mkAuthLimit();
  const apiLimit = rateLimit({ windowMs: 60_000, limit: config.apiRateMax, standardHeaders: true, legacyHeaders: false, message: { error: 'rate_limited' } });
  app.use('/api/', apiLimit);
  const V = '/api/v1';
  // Only private project/logo writes may exceed the existing 100 KB limit.
  // Authenticate, apply CSRF and rate limits before parsing the larger body.
  const regularJson=express.json({limit:'100kb'}), workspaceJson=express.json({limit:'2300kb'});
  app.use((req,res,next)=>{
    const large=(req.method==='POST' && req.path===V+'/me/planner-projects') || (req.method==='PUT' && req.path===V+'/me/workspace/logo');
    if(!large)return regularJson(req,res,next);
    if(!req.user)return fail(res,401,'unauthenticated');
    if(req.user.role!=='customer')return fail(res,403,'forbidden');
    return workspaceJson(req,res,next);
  });
  mountCustomerMfa(app,{auth,fail,parse,ah,z,V,pool,tx,audit,config,limiter:reauthLimit,sessionId:req=>sha256(req.cookies[SID()]||''),email});
  mountCustomerWorkspace(app,{auth,fail,parse,ah,z,V,pool,tx,audit});


  // ---------- Auth ----------
  const gstinZ = z.string().trim().toUpperCase().regex(GSTIN_RE, 'invalid GSTIN');
  app.post(`${V}/auth/register`, signupLimit, ah(async (req, res) => {
    const b = parse(z.object({ email: z.string().email().max(200), password: z.string().max(128), organisation: z.string().trim().min(1).max(200), phone: z.string().trim().max(20).optional(), gstin: gstinZ.optional(), mfa_setup_requested: z.boolean().optional() }).strict(), req.body, res); if (!b) return;
    const problem = passwordProblem(b.password, b.email); if (problem) return fail(res, 400, 'weak_password', problem);
    const hash = await hashPassword(b.password);
    await tx(async c => {
      const u = await c.query(`INSERT INTO users(email,password_hash,organisation,phone,gstin,mfa_setup_requested) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING RETURNING id`, [b.email, hash, b.organisation, b.phone ?? null, b.gstin ?? null, b.mfa_setup_requested ?? false]);
      if (!u.rowCount) return; // do not reveal that the address is registered
      const t = randomToken();
      await c.query(`INSERT INTO tokens(hash,user_id,kind,expires_at) VALUES($1,$2,'verify',now()+interval '24 hours')`, [sha256(t), u.rows[0].id]);
      await email(c, b.email, 'Verify your Sri Ranga Tech Emarket account', `Your verification code: ${t}`, `${config.publicUrl}/account/#verify=${t}`);
      await audit(c, u.rows[0].id, 'user.register', 'user', u.rows[0].id);
    });
    res.status(202).json({ message: 'If the address can be registered, a verification email has been sent.' });
  }));
  app.post(`${V}/auth/verify-email`, signupLimit, ah(async (req, res) => {
    const b = parse(z.object({ token: z.string().max(100) }).strict(), req.body, res); if (!b) return;
    const r = await pool.query(`UPDATE tokens SET used_at=now() WHERE hash=$1 AND kind='verify' AND used_at IS NULL AND expires_at>now() RETURNING user_id`, [sha256(b.token)]);
    if (!r.rowCount) return fail(res, 400, 'invalid_token');
    await pool.query('UPDATE users SET email_verified=true WHERE id=$1', [r.rows[0].user_id]);
    res.json({ verified: true });
  }));
  app.post(`${V}/auth/login`, loginLimit, ah(async (req, res) => {
    const b = parse(z.object({ email: z.string().email().max(200), password: z.string().max(128), totp: z.string().regex(/^\d{6}$/).optional(), backup_code: z.string().regex(/^(?:[A-Za-z2-7]{5}-?[A-Za-z2-7]{5}|(?:[A-Za-z2-7]{4}-?){3}[A-Za-z2-7]{4})$/).optional(), next: z.string().max(300).optional() }).strict(), req.body, res); if (!b) return;
    const { rows } = await pool.query('SELECT * FROM users WHERE lower(email)=lower($1)', [b.email]);
    const u = rows[0];
    const ok = await verifyPassword(u?.password_hash ?? DUMMY_HASH, b.password);
    const bad = () => fail(res, 401, 'invalid_credentials');
    if (!u || u.is_active === false) return bad(); // a deactivated account looks exactly like a wrong password
    if (u.locked_until && u.locked_until > new Date()) return ok ? fail(res, 423, 'account_locked') : bad(); // only someone who knows the password learns the account is locked, so a locked state cannot be used to find out which emails are registered
    let pass = ok && u.email_verified;
    if (pass && (STAFF(u.role) || u.mfa_secret)) {
      if (!u.mfa_secret) return fail(res, 403, 'mfa_not_enrolled'); if (!b.totp && !b.backup_code) return fail(res, 401, STAFF(u.role) ? 'mfa_required' : 'customer_mfa_required');
      if (b.totp) { const step = totpStep(openMfaSecret(u.mfa_secret, config.mfaKeys), b.totp); pass = !!step && (await pool.query('UPDATE users SET mfa_last_step=$1 WHERE id=$2 AND mfa_last_step<$1 AND mfa_secret=$3', [step, u.id, u.mfa_secret])).rowCount === 1; } // each code works once
      else { pass = STAFF(u.role) ? (await pool.query('UPDATE mfa_backup_codes SET used_at=now() WHERE user_id=$1 AND code_hash=$2 AND used_at IS NULL', [u.id, hashBackup(b.backup_code)])).rowCount === 1 : await consumeCustomerRecovery(pool,u.id,b.backup_code); if (pass) await audit(pool, u.id, 'auth.backup_code_used', 'user', u.id); }
    }
    if (!pass) {
      const up = (await pool.query(`UPDATE users SET failed_logins=failed_logins+1, locked_until=CASE WHEN failed_logins+1>=5 THEN now()+interval '15 minutes' ELSE locked_until END WHERE id=$1 RETURNING (failed_logins>=5 AND locked_until>now()) AS locked`, [u.id])).rows[0];
      await audit(pool, u.id, 'auth.login_failed', 'user', u.id);
      if (up?.locked) { // repeated failures locked the account: record it, and tell the operator when it is a staff account (possible attack on an administrator)
        await audit(pool, u.id, 'auth.account_locked', 'user', u.id);
        if (STAFF(u.role)) await email(pool, config.supportEmail, 'Security alert: staff account locked after failed sign-ins', `A ${u.role} account (${u.email}) was locked for 15 minutes after repeated failed sign-ins. Source address: ${req.ip || 'unknown'}. If this was not the account owner, review the audit log and consider resetting the password and MFA.`, `${config.publicUrl}/admin/`);
      }
      return bad();
    }
    const sid = randomToken(), csrf = randomToken();
    // Serialise with factor changes/password reset. A password-only login
    // already in flight cannot create a session after MFA is enabled.
    const logged=await tx(async c=>{
      const current=(await c.query('SELECT password_hash,mfa_secret,role,is_active,email_verified FROM users WHERE id=$1 FOR UPDATE',[u.id])).rows[0];
      if(!current||!current.is_active||!current.email_verified||current.role!==u.role||current.password_hash!==u.password_hash||current.mfa_secret!==u.mfa_secret)return false;
      await c.query('UPDATE users SET failed_logins=0,locked_until=NULL WHERE id=$1',[u.id]);
      await c.query(`INSERT INTO sessions(id,user_id,csrf,expires_at) VALUES($1,$2,$3,now()+interval '8 hours')`,[sha256(sid),u.id,csrf]);
      await audit(c,u.id,'auth.login','user',u.id);return true;
    });
    if(!logged)return bad();
    res.cookie(SID(), sid, { httpOnly: true, secure: config.env === 'production', sameSite: 'lax', maxAge: 8 * 3600_000, path: '/' });
    res.json({ csrfToken: csrf, role: u.role, redirect: safeNext(b.next, u.role) });
  }));
  app.post(`${V}/auth/logout`, auth, ah(async (req, res) => {
    await pool.query('UPDATE sessions SET revoked=true WHERE id=$1', [sha256(req.cookies[SID()])]);
    res.clearCookie(SID(), { path: '/' }); res.json({ ok: true });
  }));
  // Step-up: the signed-in person proves the password again; sensitive routes then accept the session for REAUTH_WINDOW_MINUTES.
  app.post(`${V}/auth/reauth`, reauthLimit, auth, ah(async (req, res) => {
    const b = parse(z.object({ password: z.string().max(128) }).strict(), req.body, res); if (!b) return;
    const u = (await pool.query('SELECT password_hash, locked_until FROM users WHERE id=$1', [req.user.id])).rows[0];
    if (u.locked_until && u.locked_until > new Date()) return fail(res, 423, 'account_locked');
    if (!(await verifyPassword(u.password_hash, b.password))) {
      const up = (await pool.query(`UPDATE users SET failed_logins=failed_logins+1, locked_until=CASE WHEN failed_logins+1>=5 THEN now()+interval '15 minutes' ELSE locked_until END WHERE id=$1 RETURNING (failed_logins>=5 AND locked_until>now()) AS locked`, [req.user.id])).rows[0];
      await audit(pool, req.user.id, 'auth.reauth_failed', 'user', req.user.id);
      if (up?.locked) await audit(pool, req.user.id, 'auth.account_locked', 'user', req.user.id);
      return fail(res, 401, 'invalid_credentials');
    }
    await pool.query('UPDATE users SET failed_logins=0 WHERE id=$1', [req.user.id]);
    await pool.query('UPDATE sessions SET reauth_at=now() WHERE id=$1', [sha256(req.cookies[SID()])]);
    await audit(pool, req.user.id, 'auth.reauth', 'user', req.user.id);
    res.json({ ok: true, valid_for_seconds: REAUTH_WINDOW_MINUTES * 60 });
  }));
  app.post(`${V}/auth/password-reset/request`, resetLimit, ah(async (req, res) => {
    const b = parse(z.object({ email: z.string().email().max(200) }).strict(), req.body, res); if (!b) return;
    const u = (await pool.query('SELECT id FROM users WHERE lower(email)=lower($1) AND is_active', [b.email])).rows[0];
    if (u) { const t = randomToken(); await tx(async c => { await c.query(`INSERT INTO tokens(hash,user_id,kind,expires_at) VALUES($1,$2,'reset',now()+interval '30 minutes')`, [sha256(t), u.id]); await email(c, b.email, 'Reset your password', `Reset code (valid 30 minutes, single use): ${t}`, `${config.publicUrl}/account/#reset=${t}`); }); }
    res.status(202).json({ message: 'If the address is registered, a reset email has been sent.' });
  }));
  app.post(`${V}/auth/password-reset/confirm`, resetLimit, ah(async (req, res) => {
    const b = parse(z.object({ token: z.string().max(100), password: z.string().max(128) }).strict(), req.body, res); if (!b) return;
    const p = passwordProblem(b.password); if (p) return fail(res, 400, 'weak_password', p);
    const hash = await hashPassword(b.password);
    const ok = await tx(async c => {
      const r = await c.query(`UPDATE tokens SET used_at=now() WHERE hash=$1 AND kind='reset' AND used_at IS NULL AND expires_at>now() RETURNING user_id`, [sha256(b.token)]);
      if (!r.rowCount) return false;
      const id = r.rows[0].user_id;
      await c.query('UPDATE users SET password_hash=$1, failed_logins=0, locked_until=NULL WHERE id=$2', [hash, id]);
      await c.query('UPDATE sessions SET revoked=true WHERE user_id=$1', [id]); // revoke every session
      await audit(c, id, 'auth.password_reset', 'user', id); return true;
    });
    ok ? res.json({ ok: true }) : fail(res, 400, 'invalid_token');
  }));
  app.post(`${V}/me/password`, auth, pwdLimit, ah(async (req, res) => {
    const b = parse(z.object({ current_password: z.string().max(128), new_password: z.string().max(128) }).strict(), req.body, res); if (!b) return;
    const u = (await pool.query('SELECT password_hash,email FROM users WHERE id=$1', [req.user.id])).rows[0];
    if (!(await verifyPassword(u.password_hash, b.current_password))) return fail(res, 400, 'wrong_password');
    const p = passwordProblem(b.new_password, u.email); if (p) return fail(res, 400, 'weak_password', p); const hash = await hashPassword(b.new_password);
    await tx(async c => { await c.query('UPDATE users SET password_hash=$1 WHERE id=$2', [hash, req.user.id]); await c.query('UPDATE sessions SET revoked=true WHERE user_id=$1 AND id<>$2', [req.user.id, sha256(req.cookies[SID()])]); await audit(c, req.user.id, 'auth.password_change', 'user', req.user.id); });
    res.json({ ok: true });
  }));
  // Data access request (DPDP): everything held about the signed-in customer, as a download.
  app.get(`${V}/me/export`, auth, ah(async (req, res) => {
    const id = req.user.id, q = async (sql, p = [id]) => (await pool.query(sql, p)).rows;
    const data = { exported_at: new Date().toISOString(), profile: (await q('SELECT id,email,role,full_name,organisation,phone,gstin,billing_address,billing_state,billing_pincode,created_at FROM users WHERE id=$1'))[0],
      rfqs: await q('SELECT r.*, (SELECT json_agg(json_build_object(\'sku\',i.sku,\'qty\',i.qty)) FROM rfq_items i WHERE i.rfq_id=r.id) items FROM rfqs r WHERE user_id=$1'),
      quotations: await q('SELECT q.* FROM quotations q JOIN rfqs r ON r.id=q.rfq_id WHERE r.user_id=$1 AND q.status<>\'draft\''), orders: await q('SELECT * FROM orders WHERE user_id=$1'),
      invoices: await q('SELECT * FROM invoices WHERE user_id=$1'), tickets: await q('SELECT t.*, (SELECT json_agg(json_build_object(\'staff\',m.staff,\'body\',m.body,\'at\',m.created_at) ORDER BY m.id) FROM ticket_messages m WHERE m.ticket_id=t.id) messages FROM tickets t WHERE user_id=$1'),
      files: await q('SELECT id,kind,name,mime,size_bytes,created_at FROM files WHERE owner_id=$1'),
      basket: await q('SELECT items,updated_at FROM user_baskets WHERE user_id=$1'),
      workspace: await q('SELECT kind,value,updated_at FROM customer_workspace WHERE user_id=$1'),
      saved_projects: await q('SELECT p.id,p.name,p.mode,r.number,r.parent,r.saved_at,r.note,r.payload FROM customer_planner_projects p JOIN customer_planner_revisions r ON r.project_id=p.id WHERE p.user_id=$1 ORDER BY p.id,r.number'),
      // government-API features (identity and consent data the customer is entitled to see; subject hashes and provider tokens are not included)
      consents: await q('SELECT purpose,status,notice_version,notice_sha256,created_at FROM consent_records WHERE user_id=$1 ORDER BY created_at'),
      gst_verifications: await q('SELECT gstin,legal_name,trade_name,registration_status,verification_status,name_match,failure_code,verified_at,user_confirmed_at,created_at FROM business_verifications WHERE user_id=$1'),
      digilocker_links: await q('SELECT linked_at,revoked_at FROM digilocker_links WHERE user_id=$1'),
      digilocker_documents: await q('SELECT doc_type,issuer_id,issuer_name,status,retrieved_at,retention_until FROM digital_documents WHERE user_id=$1'),
      agreements: await q('SELECT a.id,a.kind,a.title,a.status,a.sha256,a.created_at,(SELECT json_agg(json_build_object(\'status\',r.status,\'initiated_at\',r.initiated_at,\'completed_at\',r.completed_at)) FROM esign_requests r WHERE r.agreement_id=a.id AND r.user_id=a.user_id) esign FROM agreements a WHERE a.user_id=$1') };
    await audit(pool, id, 'privacy.export', 'user', id); res.set({ 'Content-Disposition': `attachment; filename="${downloadFilename('Personal-Data-Export', [documentDate()], 'json')}"` }); res.json(data);
  }));
  app.post(`${V}/me/erasure-request`, auth, ah(async (req, res) => {
    await tx(async c => { await email(c, config.supportEmail, `Data erasure request from ${req.user.email}`, `The customer ${req.user.email} asked for their personal data to be erased. Review statutory retention (GST invoices, credit notes) before acting.`, `${config.publicUrl}/admin/`); await audit(c, req.user.id, 'privacy.erasure_request', 'user', req.user.id); });
    res.status(202).json({ message: 'Your request has been recorded. We will confirm which data can be erased; tax records such as invoices must be kept for the period required by law.' });
  }));
  app.get(`${V}/me`, auth, ah(async (req, res) => {
    const { rows } = await pool.query('SELECT id,email,role,full_name,organisation,phone,gstin,billing_address,billing_state,billing_pincode,mfa_secret IS NOT NULL AS mfa_enabled,mfa_setup_requested FROM users WHERE id=$1', [req.user.id]); res.json({ ...rows[0], csrfToken: req.user.csrf, home: homeFor(rows[0].role) });
  }));

  // Edit distance where swapping two neighbouring letters counts as ONE slip ("swtich" -> "switch" = 1).
  const editDistance = (a, b) => { const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]); for (let j = 1; j <= b.length; j++) d[0][j] = j;
    for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) { d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1); } return d[a.length][b.length]; };
  // ---------- Catalogue ----------
  const pub = 'sku,kind,section,brand,model,name,description,hsn_sac,gst_bps,list_price_paise,price_type,price_verified_on::text AS price_verified_on,availability,warranty,min_order_qty,(datasheet_file_id IS NOT NULL) AS has_datasheet';
  // Guests can export draft solution plans. Return only the business identity printed on documents.
  app.get(`${V}/document-issuer`, (_req, res) => res.set('Cache-Control', 'no-store').json(DOCUMENT_ISSUER));
  app.get(`${V}/catalogue`, ah(async (req, res) => {
    const q = parse(z.object({ q: z.string().max(100).optional(), section: z.string().max(80).optional(), brand: z.string().max(80).optional(), kind: z.enum(['product', 'service']).optional(), price_type: z.enum(['indicative', 'quote_required', 'contact_availability']).optional(), price_min: z.coerce.number().int().min(0).optional(), price_max: z.coerce.number().int().min(0).optional(), sort: z.enum(['relevance', 'name', 'price_asc', 'price_desc']).default('relevance'), page: z.string().optional(), page_size: z.string().optional(), limit: z.coerce.number().int().min(1).max(50).default(24), offset: z.coerce.number().int().min(0).max(10000).default(0) }), req.query, res); if (!q) return;
    const page = listPage(q.page, q.page_size); if (page === false || (page && page.offset > 10000)) return fail(res, 400, 'invalid_page'); if (page) { q.limit = page.size + 1; q.offset = page.offset; }
    const p = [], w = ['active']; const add = v => (p.push(v), '$' + p.length);
    let order = 'name, sku';
    for (const k of ['section', 'brand', 'kind']) if (q[k]) w.push(`${k}=${add(q[k])}`); // filters first: the typo fallback below reuses them
    if (q.price_type) w.push(`price_type=${add(q.price_type)}`); // prices are in paise; a price filter only ever matches products that show an indicative price
    if (q.price_min != null) w.push(`list_price_paise>=${add(q.price_min)}`); if (q.price_max != null) w.push(`list_price_paise<=${add(q.price_max)}`);
    const filterWhere = w.join(' AND '), filterParams = [...p];
    if (q.q) {
      // Partial matching: every word the customer typed must appear somewhere in the SKU, name, brand, model, section or description
      // ("swit", "ubiq pro", "24 port poe", "c9200"). Whole-word full-text stays as an additional way to match.
      const esc = v => v.replace(/[\\%_]/g, '\\$&'), words = q.q.trim().split(/\s+/).filter(Boolean).slice(0, 6);
      const hay = "(sku||' '||coalesce(name,'')||' '||coalesce(brand,'')||' '||coalesce(model,'')||' '||coalesce(section,'')||' '||coalesce(description,''))";
      const all = words.map(t => `${hay} ILIKE '%'||${add(esc(t))}||'%'`).join(' AND '), raw = add(q.q.trim());
      w.push(`((${all}) OR search @@ plainto_tsquery('simple',${raw}) OR name % ${raw})`);
      if (q.sort === 'relevance') { // an explicit sort replaces this ordering, so its parameters are only added when it is used
        const pre = add(esc(q.q.trim()) + '%');
        order = `CASE WHEN lower(sku)=lower(${raw}) THEN 0 WHEN sku ILIKE ${pre} THEN 1 WHEN lower(model)=lower(${raw}) THEN 2 WHEN name ILIKE ${pre} THEN 3 WHEN model ILIKE ${pre} THEN 4 ELSE 5 END, similarity(name,${raw}) DESC, name, sku`;
      }
    }
    if (q.sort === 'name') order = 'name, sku'; else if (q.sort === 'price_asc') order = 'list_price_paise ASC NULLS LAST, name, sku'; else if (q.sort === 'price_desc') order = 'list_price_paise DESC NULLS LAST, name, sku';
    const lim = add(q.limit), off = add(q.offset);
    const querySql = `SELECT ${pub}, list_price_paise IS NULL AS quote_only FROM products WHERE ${w.join(' AND ')} ORDER BY ${order} LIMIT ${lim} OFFSET ${off}`;
    let { rows } = await pool.query(querySql, p);
    // Typo recovery, only when nothing matched: compare each typed word with the words of the active catalogue (one transposition or slip allowed).
    if (!rows.length && q.q && (q.offset === 0 || (page && !(await pool.query(querySql, [...p.slice(0,-2), 1, 0])).rows.length)) && q.q.trim().length >= 4) {
      const typed = q.q.toLowerCase().split(/[^a-z0-9]+/).filter(t => t.length >= 4).slice(0, 6);
      if (typed.length) {
        const cand = (await pool.query(`SELECT ${pub}, list_price_paise IS NULL AS quote_only FROM products WHERE ${filterWhere} ORDER BY name LIMIT 2000`, filterParams)).rows;
        const score = r => { const ws = [r.sku, r.name, r.brand, r.model, r.section, r.description].join(' ').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean); let tot = 0; for (const t of typed) { let best = 9; for (const x of ws) { if (Math.abs(x.length - t.length) > 2) continue; best = Math.min(best, editDistance(t, x)); } if (best > (t.length >= 7 ? 2 : 1)) return null; tot += best; } return tot; };
        rows = cand.map(r => [r, score(r)]).filter(x => x[1] !== null).sort((x, y) => x[1] - y[1]).slice(page ? page.offset : 0, (page ? page.offset : 0) + q.limit).map(x => x[0]);
      }
    }
    res.json(page ? { items: rows.slice(0, page.size), page_info: { number: page.number, size: page.size, has_next: rows.length > page.size } } : { items: rows });
  }));
  // SKUs staff have withdrawn (inactive). Public, SKUs only: they already appear on earlier pages and in links; lets the storefront stop listing them.
  app.get(`${V}/catalogue-withdrawn`, ah(async (_q, res) => { res.json({ skus: (await pool.query('SELECT sku FROM products WHERE NOT active ORDER BY sku LIMIT 2000')).rows.map(r => r.sku) }); }));
  app.get(`${V}/catalogue/:sku`, ah(async (req, res) => {
    const { rows } = await pool.query(`SELECT ${pub}, list_price_paise IS NULL AS quote_only FROM products WHERE sku=$1 AND active`, [req.params.sku.slice(0, 40)]);
    rows[0] ? res.json({ ...rows[0], technical: productSpecifications(rows[0]) }) : fail(res, 404, 'not_found');
  }));
  app.put(`${V}/admin/products/:sku`, need('product:write'), ah(async (req, res) => {
    const b = parse(z.object({ list_price_paise: z.number().int().min(0).nullable().optional(), availability: z.string().max(200).optional(), min_order_qty: z.number().int().min(1).max(10000).optional(), active: z.boolean().optional(), price_type: z.enum(['indicative', 'quote_required', 'contact_availability']).optional(), price_verified_on: ymd.nullable().optional() }).strict(), req.body, res); if (!b) return;
    const r = await tx(async c => {
      const old = (await c.query('SELECT list_price_paise,price_type FROM products WHERE sku=$1 FOR UPDATE', [req.params.sku])).rows[0]; if (!old) return null;
      const price = 'list_price_paise' in b ? b.list_price_paise ?? null : old.list_price_paise; // the price after this change
      if (b.price_type === 'indicative' && price === null) return 'price_required'; // an indicative price needs a number
      if (b.price_type && b.price_type !== 'indicative' && price !== null) return 'price_not_allowed'; // clear the price in the same request to change its type
      await c.query(`UPDATE products SET list_price_paise=CASE WHEN $1 THEN $2 ELSE list_price_paise END, price_type=COALESCE($6,price_type), price_verified_on=CASE WHEN $7 THEN $8::date ELSE price_verified_on END, availability=COALESCE($3,availability), active=COALESCE($4,active), min_order_qty=COALESCE($9,min_order_qty) WHERE sku=$5`, ['list_price_paise' in b, b.list_price_paise ?? null, b.availability ?? null, b.active ?? null, req.params.sku, b.price_type ?? null, 'price_verified_on' in b, b.price_verified_on ?? null, b.min_order_qty ?? null]);
      await audit(c, req.user.id, 'product.update', 'product', req.params.sku, { before: old.list_price_paise, change: b }); return true;
    });
    if (r === 'price_required' || r === 'price_not_allowed') return fail(res, 400, r);
    r ? res.json({ ok: true }) : fail(res, 404, 'not_found');
  }));

  // ---------- Customer directory (staff, read-only; never exposes credentials or MFA data) ----------
  const maskG = g => g ? g.slice(0, 2) + '*'.repeat(Math.max(0, g.length - 5)) + g.slice(-3) : null;
  app.get(`${V}/admin/customers`, need('customer:read'), ah(async (req, res) => {
    const q = parse(z.object({ q: z.string().trim().max(100).optional(), limit: z.coerce.number().int().min(1).max(100).default(50), offset: z.coerce.number().int().min(0).max(100000).default(0) }).strict(), req.query, res); if (!q) return;
    const like = q.q ? '%' + q.q.replace(/[\\%_]/g, m => '\\' + m) + '%' : null;
    const rows = (await pool.query(`SELECT u.id,u.email,u.full_name,u.organisation,u.phone,u.gstin,u.email_verified,u.created_at,
        (SELECT count(*)::int FROM rfqs r WHERE r.user_id=u.id) rfq_count, (SELECT count(*)::int FROM orders o WHERE o.user_id=u.id) order_count,
        (SELECT bv.verification_status FROM business_verifications bv WHERE bv.user_id=u.id ORDER BY bv.updated_at DESC LIMIT 1) gst_status
      FROM users u WHERE u.role='customer' AND ($1::text IS NULL OR u.email ILIKE $1 OR u.organisation ILIKE $1 OR u.full_name ILIKE $1 OR u.phone ILIKE $1)
      ORDER BY u.created_at DESC LIMIT $2 OFFSET $3`, [like, q.limit, q.offset])).rows;
    res.json({ items: rows.map(r => ({ ...r, gstin: maskG(r.gstin) })) });
  }));
  // Customer organisations (read-only): who belongs to which organisation and in which role. Staff only; no credentials or tokens.
  app.get(`${V}/admin/organisations`, need('customer:read'), ah(async (req, res) => {
    const orgs = (await pool.query(`SELECT o.id,o.name,o.created_at,cu.email created_by_email FROM organisations o JOIN users cu ON cu.id=o.created_by ORDER BY o.created_at DESC LIMIT 200`)).rows;
    const ids = orgs.map(o => o.id);
    const mem = ids.length ? (await pool.query(`SELECT m.org_id,m.role,m.joined_via,m.removed_at,m.created_at,u.email FROM org_members m JOIN users u ON u.id=m.user_id WHERE m.org_id=ANY($1) ORDER BY m.created_at`, [ids])).rows : [];
    const inv = ids.length ? (await pool.query(`SELECT org_id,email,role,expires_at FROM org_invites WHERE org_id=ANY($1) AND accepted_at IS NULL AND revoked_at IS NULL AND expires_at>now()`, [ids])).rows : [];
    res.json({ items: orgs.map(o => ({ ...o, members: mem.filter(m => m.org_id === o.id).map(({ org_id, ...m }) => m), pending_invites: inv.filter(i => i.org_id === o.id).map(({ org_id, ...i }) => i) })) });
  }));
  app.get(`${V}/admin/customers/:id`, need('customer:read'), ah(async (req, res, next) => {
    if (!z.string().uuid().safeParse(req.params.id).success) return next('route');
    const u = (await pool.query(`SELECT id,email,full_name,organisation,phone,gstin,billing_address,billing_state,billing_pincode,email_verified,created_at FROM users WHERE id=$1 AND role='customer'`, [req.params.id])).rows[0]; if (!u) return fail(res, 404, 'not_found');
    const [rfqs, orders, tickets, gst] = await Promise.all([
      pool.query('SELECT id,number,status,created_at FROM rfqs WHERE user_id=$1 ORDER BY created_at DESC LIMIT 20', [u.id]),
      pool.query('SELECT id,status,total_paise,created_at FROM orders WHERE user_id=$1 ORDER BY created_at DESC LIMIT 20', [u.id]),
      pool.query('SELECT id,number,subject,category,status,updated_at FROM tickets WHERE user_id=$1 ORDER BY updated_at DESC LIMIT 20', [u.id]),
      pool.query('SELECT gstin,legal_name,verification_status,last_verified_at FROM business_verifications WHERE user_id=$1 ORDER BY updated_at DESC LIMIT 5', [u.id])]);
    res.json({ ...u, gstin: maskG(u.gstin), rfqs: rfqs.rows, orders: orders.rows, tickets: tickets.rows, verifications: gst.rows.map(g => ({ ...g, gstin: maskG(g.gstin) })) });
  }));

  // ---------- Vendors and distributors (staff only) ----------
  const vendorZ = z.object({ name: z.string().trim().min(2).max(200), kind: z.enum(['vendor', 'distributor']), status: z.enum(['pending', 'active', 'inactive']).optional(), contact_name: z.string().trim().max(200).optional(), email: z.string().trim().toLowerCase().email().max(254).optional(), phone: z.string().trim().max(30).optional(), gstin: gstinZ.optional(), city: z.string().trim().max(100).optional(), state: z.string().trim().max(100).optional(), notes: z.string().trim().max(2000).optional() }).strict();
  const VCOLS = 'id,name,kind,status,contact_name,email,phone,gstin,city,state,notes,created_at,updated_at';
  app.get(`${V}/admin/vendors`, need('vendor:read'), ah(async (req, res) => {
    const kind = ['vendor', 'distributor'].includes(req.query.kind) ? req.query.kind : null, status = ['pending', 'active', 'inactive'].includes(req.query.status) ? req.query.status : null;
    res.json({ items: (await pool.query(`SELECT ${VCOLS}, (SELECT count(*)::int FROM vendor_products vp WHERE vp.vendor_id=vendors.id) AS product_count FROM vendors WHERE ($1::text IS NULL OR kind=$1) AND ($2::text IS NULL OR status=$2) ORDER BY name LIMIT 500`, [kind, status])).rows });
  }));
  app.post(`${V}/admin/vendors`, need('vendor:write'), ah(async (req, res) => {
    const b = parse(vendorZ, req.body, res); if (!b) return;
    const r = await tx(async c => {
      if (b.gstin && (await c.query('SELECT 1 FROM vendors WHERE gstin=$1', [b.gstin])).rows[0]) return 'duplicate';
      const v = (await c.query('INSERT INTO vendors(name,kind,status,contact_name,email,phone,gstin,city,state,notes,created_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id', [b.name, b.kind, b.status ?? 'pending', b.contact_name ?? null, b.email ?? null, b.phone ?? null, b.gstin ?? null, b.city ?? null, b.state ?? null, b.notes ?? null, req.user.id])).rows[0];
      await audit(c, req.user.id, 'vendor.create', 'vendor', v.id, { name: b.name, kind: b.kind }); return v;
    });
    r === 'duplicate' ? fail(res, 409, 'duplicate_gstin') : res.status(201).json(r);
  }));
  app.get(`${V}/admin/vendors/:id`, need('vendor:read'), ah(async (req, res) => {
    if (!z.string().uuid().safeParse(req.params.id).success) return fail(res, 404, 'not_found');
    const v = (await pool.query(`SELECT ${VCOLS} FROM vendors WHERE id=$1`, [req.params.id])).rows[0]; if (!v) return fail(res, 404, 'not_found');
    res.json({ ...v, products: (await pool.query('SELECT vp.sku,p.name,p.brand,p.model,vp.lead_time_days,vp.note FROM vendor_products vp JOIN products p ON p.sku=vp.sku WHERE vp.vendor_id=$1 ORDER BY vp.sku', [v.id])).rows });
  }));
  app.patch(`${V}/admin/vendors/:id`, need('vendor:write'), ah(async (req, res) => {
    if (!z.string().uuid().safeParse(req.params.id).success) return fail(res, 404, 'not_found');
    const b = parse(vendorZ.partial().strict(), req.body, res); if (!b) return;
    const r = await tx(async c => {
      const old = (await c.query('SELECT id FROM vendors WHERE id=$1 FOR UPDATE', [req.params.id])).rows[0]; if (!old) return null;
      if (b.gstin && (await c.query('SELECT 1 FROM vendors WHERE gstin=$1 AND id<>$2', [b.gstin, req.params.id])).rows[0]) return 'duplicate';
      const has = k => k in b;
      await c.query(`UPDATE vendors SET name=COALESCE($2,name), kind=COALESCE($3,kind), status=COALESCE($4,status), contact_name=CASE WHEN $5 THEN $6 ELSE contact_name END, email=CASE WHEN $7 THEN $8 ELSE email END, phone=CASE WHEN $9 THEN $10 ELSE phone END, gstin=CASE WHEN $11 THEN $12 ELSE gstin END, city=CASE WHEN $13 THEN $14 ELSE city END, state=CASE WHEN $15 THEN $16 ELSE state END, notes=CASE WHEN $17 THEN $18 ELSE notes END, updated_at=now() WHERE id=$1`,
        [req.params.id, b.name ?? null, b.kind ?? null, b.status ?? null, has('contact_name'), b.contact_name ?? null, has('email'), b.email ?? null, has('phone'), b.phone ?? null, has('gstin'), b.gstin ?? null, has('city'), b.city ?? null, has('state'), b.state ?? null, has('notes'), b.notes ?? null]);
      await audit(c, req.user.id, 'vendor.update', 'vendor', req.params.id, { fields: Object.keys(b) }); return true;
    });
    r === 'duplicate' ? fail(res, 409, 'duplicate_gstin') : r ? res.json({ ok: true }) : fail(res, 404, 'not_found');
  }));
  app.put(`${V}/admin/vendors/:id/products/:sku`, need('vendor:write'), ah(async (req, res) => {
    if (!z.string().uuid().safeParse(req.params.id).success) return fail(res, 404, 'not_found');
    const b = parse(z.object({ lead_time_days: z.number().int().min(0).max(365).nullable().optional(), note: z.string().trim().max(500).optional() }).strict(), req.body ?? {}, res); if (!b) return;
    const r = await tx(async c => {
      if (!(await c.query('SELECT 1 FROM vendors WHERE id=$1', [req.params.id])).rows[0] || !(await c.query('SELECT 1 FROM products WHERE sku=$1', [req.params.sku])).rows[0]) return null;
      await c.query('INSERT INTO vendor_products(vendor_id,sku,lead_time_days,note) VALUES($1,$2,$3,$4) ON CONFLICT (vendor_id,sku) DO UPDATE SET lead_time_days=EXCLUDED.lead_time_days, note=EXCLUDED.note', [req.params.id, req.params.sku, b.lead_time_days ?? null, b.note ?? null]);
      await audit(c, req.user.id, 'vendor.product.set', 'vendor', req.params.id, { sku: req.params.sku }); return true;
    });
    r ? res.json({ ok: true }) : fail(res, 404, 'not_found');
  }));
  app.delete(`${V}/admin/vendors/:id/products/:sku`, need('vendor:write'), ah(async (req, res) => {
    if (!z.string().uuid().safeParse(req.params.id).success) return fail(res, 404, 'not_found');
    const r = await tx(async c => { const d = await c.query('DELETE FROM vendor_products WHERE vendor_id=$1 AND sku=$2', [req.params.id, req.params.sku]); if (!d.rowCount) return null; await audit(c, req.user.id, 'vendor.product.remove', 'vendor', req.params.id, { sku: req.params.sku }); return true; });
    r ? res.json({ ok: true }) : fail(res, 404, 'not_found');
  }));

  // ---------- RFQ (customer-owned) ----------
  const rfqZ = z.object({ items: z.array(z.object({ sku: z.string().max(40), qty: z.number().int().min(1).max(10000) }).strict()).min(1).max(100), delivery_location: z.string().trim().min(3).max(500), gstin: gstinZ.optional(), place_of_supply: z.string().regex(/^\d{2}$/).optional(), installation: z.boolean().default(false), notes: z.string().max(2000).optional() }).strict();
  app.post(`${V}/rfqs`, auth, ah(async (req, res) => {
    const b = parse(rfqZ, req.body, res); if (!b) return; if (!(await mayDo(req, 'rfq:write'))) return fail(res, 403, 'forbidden');
    const pos = b.gstin ? stateFromGstin(b.gstin) : b.place_of_supply; if (!pos) return fail(res, 400, 'invalid_request', ['provide gstin or place_of_supply']);
    const merged = new Map(); for (const i of b.items) merged.set(i.sku, (merged.get(i.sku) || 0) + i.qty);
    const r = await tx(async c => {
      const skus = [...merged.keys()];
      const found = (await c.query('SELECT sku,min_order_qty FROM products WHERE sku=ANY($1) AND active', [skus])).rows;
      if (found.length !== skus.length) return null;
      const below = found.filter(p => merged.get(p.sku) < p.min_order_qty).map(p => ({ sku: p.sku, min_order_qty: p.min_order_qty })); // the customer's request, not staff quotes: staff can still quote any quantity
      if (below.length) return { below };
      const number = `SRTS-RFQ-${cy()}-${await nextNo(c, 'rfq-cy-' + cy(), 5)}`; // earlier RFQs keep their SRTS/RFQ/<fy>/<n> numbers
      const id = (await c.query('INSERT INTO rfqs(number,user_id,delivery_location,gstin,place_of_supply,installation,notes) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING id', [number, req.user.id, b.delivery_location, b.gstin ?? null, pos, b.installation, b.notes ?? null])).rows[0].id;
      for (const [sku, qty] of merged) await c.query('INSERT INTO rfq_items(rfq_id,sku,qty) VALUES($1,$2,$3)', [id, sku, qty]);
      await audit(c, req.user.id, 'rfq.create', 'rfq', id, { number }); await rfqReceived(c, id); return { id, number };
    });
    r?.below ? fail(res, 400, 'below_min_qty', r.below) : r ? res.status(201).json(r) : fail(res, 400, 'unknown_sku');
  }));
  // ---------- Quote basket (signed-in customers) ----------
  // One canonical list of {sku, qty}. The browser keeps the same shape in localStorage `sr_cart`; this is the server copy that follows the account.
  // Every write is checked against ACTIVE products. Rejected lines are reported back (never silently dropped); valid lines are kept.
  const basketZ = z.object({ items: z.array(z.object({ sku: z.string().min(1).max(40), qty: z.number().int().min(1).max(10000) }).strict()).max(50), revision: z.number().int().min(0).optional() }).strict();
  const basketView = async (items) => {
    const skus = items.map(i => i.sku);
    const known = new Map((await pool.query('SELECT sku,kind,brand,model,name,list_price_paise,(list_price_paise IS NULL) AS quote_only,active FROM products WHERE sku=ANY($1)', [skus])).rows.map(r => [r.sku, r]));
    return items.map(i => { const p = known.get(i.sku); return p && p.active ? { sku: i.sku, qty: i.qty, name: p.name, kind: p.kind, brand: p.brand, model: p.model, list_price_paise: p.list_price_paise, quote_only: p.quote_only, available: true } : { sku: i.sku, qty: i.qty, available: false, reason: p ? 'retired' : 'unknown_sku' }; });
  };
  app.get(`${V}/basket`, auth, ah(async (req, res) => {
    const row = (await pool.query('SELECT items,updated_at,revision FROM user_baskets WHERE user_id=$1', [req.user.id])).rows[0];
    res.json({ items: await basketView(row?.items || []), updated_at: row?.updated_at || null, revision: row?.revision ?? 0 });
  }));
  app.put(`${V}/basket`, auth, ah(async (req, res) => {
    const b = parse(basketZ, req.body, res); if (!b) return;
    const merged = new Map(); for (const i of b.items) merged.set(i.sku, Math.min(10000, (merged.get(i.sku) || 0) + i.qty)); // duplicate lines collapse into one
    const view = await basketView([...merged].map(([sku, qty]) => ({ sku, qty })));
    const keep = view.filter(i => i.available).map(({ sku, qty }) => ({ sku, qty }));
    const revision=await tx(async c=>{
      await c.query('SELECT id FROM users WHERE id=$1 FOR UPDATE',[req.user.id]);
      const current=(await c.query('SELECT revision FROM user_baskets WHERE user_id=$1',[req.user.id])).rows[0]?.revision??0;
      if(b.revision!==undefined && b.revision!==current)return null;
      return (await c.query('INSERT INTO user_baskets(user_id,items,updated_at,revision) VALUES($1,$2::jsonb,now(),1) ON CONFLICT (user_id) DO UPDATE SET items=EXCLUDED.items,updated_at=now(),revision=user_baskets.revision+1 RETURNING revision',[req.user.id,JSON.stringify(keep)])).rows[0].revision;
    });
    if(revision===null)return fail(res,409,'workspace_conflict');
    res.json({ items: view.filter(i => i.available), rejected: view.filter(i => !i.available).map(({ sku, qty, reason }) => ({ sku, qty, reason })), revision });
  }));
  const rfqFull = async (where, p) => { const r = (await pool.query(`SELECT * FROM rfqs WHERE ${where}`, p)).rows[0]; if (r) r.items = (await pool.query('SELECT i.sku,i.qty,p.name,p.list_price_paise FROM rfq_items i JOIN products p USING(sku) WHERE rfq_id=$1', [r.id])).rows; return r; };
  app.get(`${V}/rfqs`, auth, ah(async (req, res) => { const page = listPage(req.query.page, req.query.page_size); if (page === false) return fail(res, 400, 'invalid_page'); res.json(await readList(pool, 'SELECT id,number,status,created_at FROM rfqs WHERE user_id = ANY($1::uuid[]) AND org_row_visible(user_id, created_at, $1::uuid[]) ORDER BY created_at DESC, id DESC', [await scoped(req, 'rfq:read')], page, 100)); }));
  app.get(`${V}/rfqs/:id`, auth, ah(async (req, res) => { // object-level authorisation: owner or permitted staff; otherwise indistinguishable 404
    if (!z.string().uuid().safeParse(req.params.id).success) return fail(res, 404, 'not_found');
    const staff = can(req.user.role, 'rfq:read');
    const r = await rfqFull(staff ? 'id=$1' : 'id=$1 AND user_id = ANY($2::uuid[]) AND org_row_visible(user_id, created_at, $2::uuid[])', staff ? [req.params.id] : [req.params.id, await scoped(req, 'rfq:read')]);
    if (!r) return fail(res, 404, 'not_found');
    const h = (await pool.query('SELECT h.to_status,h.created_at,h.note,u.email FROM rfq_status_history h LEFT JOIN users u ON u.id=h.actor WHERE h.rfq_id=$1 ORDER BY h.id', [r.id])).rows;
    r.history = [{ status: 'submitted', at: r.created_at }, ...h.map(x => staff ? { status: x.to_status, at: x.created_at, by: x.email, note: x.note } : { status: x.to_status, at: x.created_at })]; // customers never receive staff names or internal notes
    if (staff) r.next_statuses = can(req.user.role, 'quotation:write') ? RFQ_FLOW[r.status] || [] : [];
    res.json(r);
  }));
  app.patch(`${V}/admin/rfqs/:id/status`, need('quotation:write'), ah(async (req, res) => {
    const b = parse(z.object({ status: z.enum([...new Set(Object.values(RFQ_FLOW).flat())]), note: z.string().trim().max(500).optional() }).strict(), req.body, res); if (!b) return;
    if (!z.string().uuid().safeParse(req.params.id).success) return fail(res, 404, 'not_found');
    const out = await tx(async c => {
      const r = (await c.query('SELECT id,status FROM rfqs WHERE id=$1 FOR UPDATE', [req.params.id])).rows[0]; if (!r) return { code: 404 };
      if (!(RFQ_FLOW[r.status] || []).includes(b.status)) return { code: 409, error: 'invalid_transition' };
      await setRfqStatus(c, r.id, b.status, req.user.id, b.note); await audit(c, req.user.id, 'rfq.status', 'rfq', r.id, { from: r.status, to: b.status }); return { code: 200, body: { status: b.status } };
    });
    out.code === 200 ? res.json(out.body) : fail(res, out.code, out.error ?? 'not_found');
  }));
  app.get(`${V}/admin/rfqs`, need('rfq:read'), ah(async (req, res) => { const page = listPage(req.query.page, req.query.page_size); if (page === false) return fail(res, 400, 'invalid_page'); res.json(await readList(pool, `SELECT r.id,r.number,r.status,r.created_at,u.organisation,u.email FROM rfqs r JOIN users u ON u.id=r.user_id ${req.query.status === 'pending' ? "WHERE r.status='submitted'" : ''} ORDER BY r.created_at DESC, r.id DESC`, [], page, 200)); }));

  // ---------- Quotations ----------
  const quoteZ = z.object({ lines: z.array(z.object({ sku: z.string().max(40), qty: z.number().int().min(1).max(10000), unit_price_paise: z.number().int().min(0).max(1e11) }).strict()).min(1).max(200), discount_paise: z.number().int().min(0).default(0), delivery_charge_paise: z.number().int().min(0).default(0), installation_charge_paise: z.number().int().min(0).default(0), valid_days: z.number().int().min(1).max(90).default(15), payment_terms: z.string().max(500).default('50% advance with order  •  40% on delivery / installation  •  10% on handover.'), subject: z.string().max(300).optional(), attention: z.string().max(120).optional(), hardware_days: z.number().int().min(0).max(365).optional(), install_days: z.number().int().min(0).max(365).optional(), workmanship_months: z.number().int().min(0).max(120).optional(), change_note: z.string().trim().max(500).optional(), notes: z.string().trim().max(1000).optional() }).strict();
  app.post(`${V}/admin/rfqs/:id/quotations`, need('quotation:write'), ah(async (req, res) => {
    const b = parse(quoteZ, req.body, res); if (!b) return;
    if (!z.string().uuid().safeParse(req.params.id).success) return fail(res, 404, 'not_found');
    const out = await tx(async c => {
      const rfq = (await c.query('SELECT * FROM rfqs WHERE id=$1 FOR UPDATE', [req.params.id])).rows[0]; if (!rfq) return { code: 404 };
      const prods = (await c.query('SELECT sku,name,hsn_sac,gst_bps FROM products WHERE sku=ANY($1)', [b.lines.map(l => l.sku)])).rows; const pm = new Map(prods.map(p => [p.sku, p]));
      if (b.lines.some(l => !pm.has(l.sku))) return { code: 400, error: 'unknown_sku' };
      const lines = b.lines.map(l => { const p = pm.get(l.sku); return { sku: l.sku, description: p.name, hsnSac: p.hsn_sac, qty: l.qty, unitPaise: l.unit_price_paise, gstBps: p.gst_bps }; }); // rate/HSN come from the database, never the client
      const extra = []; if (b.installation_charge_paise) extra.push({ sku: null, description: 'Installation and configuration', hsnSac: '998734', qty: 1, unitPaise: b.installation_charge_paise, gstBps: config.extraGstBps });
      if (b.delivery_charge_paise) extra.push({ sku: null, description: 'Delivery', hsnSac: 'TBC', qty: 1, unitPaise: b.delivery_charge_paise, gstBps: config.extraGstBps });
      let calc; try { calc = computeQuotation({ lines, discountPaise: b.discount_paise, extraLines: extra, placeOfSupply: rfq.place_of_supply }); } catch { return { code: 400, error: 'invalid_discount' }; }
      const prev = (await c.query('SELECT base_number, max(revision) r FROM quotations WHERE rfq_id=$1 GROUP BY base_number', [rfq.id])).rows[0];
      const base = prev?.base_number ?? `SRTS-QTN-${ym()}-${await nextNo(c, 'qtn-' + ym(), 3)}`, rev = (prev?.r ?? 0) + 1, number = rev === 1 ? base : `${base}-R${rev}`;
      await c.query(`UPDATE quotations SET status='superseded' WHERE rfq_id=$1 AND status IN ('draft','sent','revision_requested')`, [rfq.id]);
      const q = (await c.query(`INSERT INTO quotations(rfq_id,base_number,revision,number,valid_until,payment_terms,place_of_supply,discount_paise,taxable_paise,cgst_paise,sgst_paise,igst_paise,total_paise,created_by) VALUES($1,$2,$3,$4,current_date+$5::int,$6,$7,$8,$9,$10,$11,$12,$13,$14) RETURNING id`, [rfq.id, base, rev, number, b.valid_days, b.payment_terms, rfq.place_of_supply, calc.discountPaise, calc.taxable, calc.cgst, calc.sgst, calc.igst, calc.total, req.user.id])).rows[0].id;
      for (const [i, l] of calc.lines.entries()) await c.query('INSERT INTO quotation_lines VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)', [q, i + 1, l.sku, l.description, l.hsnSac, l.qty, l.unitPaise, l.gstBps, l.taxable, l.cgst, l.sgst, l.igst]);
      await c.query('UPDATE quotations SET subject=$1,attention=$2,hardware_days=$3,install_days=$4,workmanship_months=$5, change_note=$7, notes=$8 WHERE id=$6', [b.subject ?? null, b.attention ?? null, b.hardware_days ?? null, b.install_days ?? null, b.workmanship_months ?? null, q, b.change_note ?? null, b.notes ?? null]);
      await setRfqStatus(c, rfq.id, 'quoted', req.user.id, `Quotation ${number} prepared`);
      await audit(c, req.user.id, 'quotation.create', 'quotation', q, { number, total: calc.total }); return { code: 201, body: { id: q, number, total_paise: calc.total, intra_state: calc.intra } };
    });
    out.code === 201 ? res.status(201).json(out.body) : fail(res, out.code, out.error ?? 'not_found');
  }));
  app.post(`${V}/admin/quotations/:id/send`, need('quotation:write'), ah(async (req, res) => {
    if (!z.string().uuid().safeParse(req.params.id).success) return fail(res, 404, 'not_found');
    const r = await tx(async c => {
      const q = (await c.query(`UPDATE quotations SET status='sent' WHERE id=$1 AND status='draft' RETURNING number, rfq_id`, [req.params.id])).rows[0]; if (!q) return false;
      const u = (await c.query('SELECT r.created_at,u.email,u.id uid FROM rfqs r JOIN users u ON u.id=r.user_id WHERE r.id=$1', [q.rfq_id])).rows[0];
      await fanMail(c, u.uid, 'quotation:read', { to: u.email, subject: `Quotation ${q.number}`, body: 'Your quotation is ready. Sign in to review and accept it.', link: `${config.publicUrl}/account/#quotes` }, u.created_at); await audit(c, req.user.id, 'quotation.send', 'quotation', req.params.id); return true;
    });
    r ? res.json({ ok: true }) : fail(res, 409, 'not_a_draft');
  }));
  const quoteFull = async (id, userId) => { // userId: null = staff view, otherwise the array of customer ids that may see it
    const q = (await pool.query(`SELECT q.* FROM quotations q JOIN rfqs r ON r.id=q.rfq_id WHERE q.id=$1 ${userId ? `AND r.user_id = ANY($2::uuid[]) AND org_row_visible(r.user_id, r.created_at, $2::uuid[]) AND q.status<>'draft'` : ''}`, userId ? [id, userId] : [id])).rows[0];
    if (q) q.lines = (await pool.query('SELECT * FROM quotation_lines WHERE quotation_id=$1 ORDER BY line_no', [id])).rows; return q;
  };
  app.get(`${V}/quotations/:id`, auth, ah(async (req, res) => {
    if (!z.string().uuid().safeParse(req.params.id).success) return fail(res, 404, 'not_found');
    const q = await quoteFull(req.params.id, can(req.user.role, 'quotation:read') ? null : await scoped(req, 'quotation:read')); q ? res.json(q) : fail(res, 404, 'not_found');
  }));
  app.post(`${V}/quotations/:id/respond`, auth, ah(async (req, res) => {
    const b = parse(z.object({ decision: z.enum(['accept', 'reject', 'revise']), note: z.string().trim().min(3).max(1000).optional() }).strict().refine(v => v.decision !== 'revise' || v.note, { message: 'note_required' }), req.body, res); if (!b) return;
    if (!z.string().uuid().safeParse(req.params.id).success) return fail(res, 404, 'not_found');
    if (!(await mayDo(req, 'quotation:write'))) return fail(res, 403, 'forbidden'); const owners = await scoped(req, 'quotation:write');
    const r = await tx(async c => {
      const q = (await c.query(`SELECT q.* FROM quotations q JOIN rfqs r ON r.id=q.rfq_id WHERE q.id=$1 AND r.user_id = ANY($2::uuid[]) AND org_row_visible(r.user_id, r.created_at, $2::uuid[]) AND q.status='sent' FOR UPDATE OF q`, [req.params.id, owners])).rows[0];
      if (!q) return { code: 404 }; if (new Date(q.valid_until) < new Date(new Date().toDateString())) { await c.query(`UPDATE quotations SET status='expired' WHERE id=$1`, [q.id]); return { code: 409, error: 'expired' }; }
      if (b.decision === 'revise') { await c.query(`UPDATE quotations SET status='revision_requested', revision_note=$2, responded_at=now() WHERE id=$1`, [q.id, b.note]); await setRfqStatus(c, q.rfq_id, 'revision_requested', req.user.id, `Customer requested changes to ${q.number}`); await audit(c, req.user.id, 'quotation.revise', 'quotation', q.id); return { code: 200, body: { status: 'revision_requested' } }; }
      if (b.decision === 'reject') { await c.query(`UPDATE quotations SET status='rejected', responded_at=now() WHERE id=$1`, [q.id]); await setRfqStatus(c, q.rfq_id, 'rejected', req.user.id, `Customer rejected ${q.number}`); await audit(c, req.user.id, 'quotation.reject', 'quotation', q.id); return { code: 200, body: { status: 'rejected' } }; }
      await c.query(`UPDATE quotations SET status='accepted', responded_at=now() WHERE id=$1`, [q.id]);
      const o = (await c.query('INSERT INTO orders(user_id,quotation_id,total_paise) VALUES($1,$2,$3) RETURNING id', [req.user.id, q.id, Math.floor((q.total_paise + 50) / 100) * 100])).rows[0];
      await setRfqStatus(c, q.rfq_id, 'converted_to_order', req.user.id, `Customer accepted ${q.number}; order created`); await audit(c, req.user.id, 'quotation.accept', 'quotation', q.id, { order: o.id }); await orderConfirmed(c, o.id); return { code: 200, body: { status: 'accepted', order_id: o.id } };
    });
    r.code === 200 ? res.json(r.body) : fail(res, r.code, r.error ?? 'not_found');
  }));

  app.get(`${V}/quotations`, auth, ah(async (req, res) => { const page = listPage(req.query.page, req.query.page_size); if (page === false) return fail(res, 400, 'invalid_page'); res.json(await readList(pool, `SELECT q.id,q.number,q.status,q.total_paise,q.valid_until,r.number rfq_number FROM quotations q JOIN rfqs r ON r.id=q.rfq_id WHERE r.user_id = ANY($1::uuid[]) AND org_row_visible(r.user_id, r.created_at, $1::uuid[]) AND q.status<>'draft' ORDER BY q.created_at DESC, q.id DESC`, [await scoped(req, 'quotation:read')], page, 100)); }));

  // ---------- Orders ----------
  app.get(`${V}/orders`, auth, ah(async (req, res) => { const page = listPage(req.query.page, req.query.page_size); if (page === false) return fail(res, 400, 'invalid_page'); res.json(await readList(pool, 'SELECT o.id,o.status,o.payment_status,o.total_paise,o.created_at,o.carrier,o.tracking_number,o.expected_dispatch_date::text expected_dispatch_date,o.expected_delivery_date::text expected_delivery_date,i.id invoice_id,i.number invoice_number,po.file_id po_file_id,po.po_number,(SELECT m.status FROM manual_payments m WHERE m.order_id=o.id ORDER BY m.created_at DESC LIMIT 1) pay_review FROM orders o LEFT JOIN invoices i ON i.order_id=o.id LEFT JOIN LATERAL (SELECT d.file_id,d.po_number FROM order_documents d WHERE d.order_id=o.id ORDER BY d.created_at DESC LIMIT 1) po ON true WHERE o.user_id = ANY($1::uuid[]) AND org_row_visible(o.user_id, o.created_at, $1::uuid[]) ORDER BY o.created_at DESC, o.id DESC', [await scoped(req, 'order:read')], page, 100)); }));
  app.get(`${V}/admin/orders`, need('order:read'), ah(async (req, res) => {
    const page = req.query.format === 'csv' ? null : listPage(req.query.page, req.query.page_size); if (page === false) return fail(res, 400, 'invalid_page');
    const listing = await readList(pool, 'SELECT o.*,u.organisation,i.id invoice_id,i.number invoice_number,po.file_id po_file_id,po.po_number FROM orders o JOIN users u ON u.id=o.user_id LEFT JOIN invoices i ON i.order_id=o.id LEFT JOIN LATERAL (SELECT d.file_id,d.po_number FROM order_documents d WHERE d.order_id=o.id ORDER BY d.created_at DESC LIMIT 1) po ON true' + (page && req.query.status === 'unpaid' ? " WHERE o.payment_status='unpaid' AND o.status<>'cancelled'" : '') + ' ORDER BY o.created_at DESC, o.id DESC', [], page, 200), rows = listing.items;
    if (req.query.format === 'csv') { // register of orders for accounts; the same rows and fields the screen has (no supplier cost or margin)
      await audit(pool, req.user.id, 'orders.export', 'order', null, { format: 'csv', rows: rows.length });
      res.set({ 'content-type': 'text/csv; charset=utf-8', 'content-disposition': `attachment; filename="${downloadFilename('Orders-and-Invoices-Register', [documentDate()], 'csv')}"`, 'cache-control': 'no-store' });
      return res.send('\ufeff' + csv([['Order', 'Date', 'Customer organisation', 'Status', 'Payment', 'Total incl. GST (INR)', 'Invoice', 'PO number', 'Carrier', 'Tracking', 'Expected dispatch', 'Expected delivery'], ...rows.map(o => [o.id, String(o.created_at instanceof Date ? o.created_at.toISOString() : o.created_at).slice(0, 10), o.organisation, o.status, o.payment_status, rupees(o.total_paise), o.invoice_number, o.po_number, o.carrier, o.tracking_number, o.expected_dispatch_date && String(o.expected_dispatch_date instanceof Date ? o.expected_dispatch_date.toISOString() : o.expected_dispatch_date).slice(0, 10), o.expected_delivery_date && String(o.expected_delivery_date instanceof Date ? o.expected_delivery_date.toISOString() : o.expected_delivery_date).slice(0, 10)])]));
    }
    res.json(listing);
  }));
  // ---------- Online payment (Razorpay) ----------
  app.get(`${V}/payments/config`, ah(async (_q, res) => { const manual = manualEnabled(await paySettings(pool)); res.json({ enabled: payOn(), provider: payOn() ? 'razorpay' : null, manual }); })); // manual = UPI QR / bank transfer, verified by finance
  const ownOrder = async (id, ids) => (await pool.query('SELECT * FROM orders WHERE id=$1 AND user_id = ANY($2::uuid[]) AND org_row_visible(user_id, created_at, $2::uuid[])', [id, ids])).rows[0];
  app.post(`${V}/orders/:id/pay`, auth, ah(async (req, res) => {
    if (!payOn()) return fail(res, 503, 'payments_not_configured'); if (!isId(req.params.id)) return fail(res, 404, 'not_found');
    if (!(await mayDo(req, 'order:pay'))) return fail(res, 403, 'forbidden');
    const o = await ownOrder(req.params.id, await scoped(req, 'order:read')); if (!o) return fail(res, 404, 'not_found');
    if (o.payment_status !== 'unpaid' || o.status !== 'pending_payment') return fail(res, 409, 'not_payable');
    let gid = o.gateway_order_id;
    if (!gid) {
      let g; try { g = await createOrder({ amountPaise: o.total_paise, receipt: o.id.replace(/-/g, '').slice(0, 24), notes: { order_id: o.id } }); } catch (e) { if (e.gateway) return fail(res, 502, 'gateway_error'); throw e; }
      gid = (await pool.query('UPDATE orders SET gateway_order_id=COALESCE(gateway_order_id,$1) WHERE id=$2 RETURNING gateway_order_id', [g.id, o.id])).rows[0].gateway_order_id; // concurrent requests converge on one gateway order
    }
    const u = (await pool.query('SELECT email,full_name,phone FROM users WHERE id=$1', [req.user.id])).rows[0];
    res.json({ key_id: config.razorpay.keyId, gateway_order_id: gid, amount_paise: o.total_paise, currency: 'INR', name: 'Sri Ranga Tech Solutions', description: `Order ${o.id.slice(0, 8)}`, prefill: { email: u.email, ...(u.full_name ? { name: u.full_name } : {}), ...(u.phone ? { contact: u.phone } : {}) } });
  }));
  app.post(`${V}/orders/:id/pay/verify`, auth, ah(async (req, res) => {
    const b = parse(z.object({ razorpay_payment_id: z.string().max(64), razorpay_order_id: z.string().max(64), razorpay_signature: z.string().max(128) }).strict(), req.body, res); if (!b) return;
    if (!isId(req.params.id)) return fail(res, 404, 'not_found'); if (!(await mayDo(req, 'order:pay'))) return fail(res, 403, 'forbidden'); const o = await ownOrder(req.params.id, await scoped(req, 'order:read')); if (!o) return fail(res, 404, 'not_found');
    if (!o.gateway_order_id || o.gateway_order_id !== b.razorpay_order_id) return fail(res, 400, 'order_mismatch');
    if (!verifyCheckout(b.razorpay_order_id, b.razorpay_payment_id, b.razorpay_signature)) return fail(res, 400, 'bad_signature');
    const r = await tx(c => markPaid(c, { orderId: o.id, paymentId: b.razorpay_payment_id, amount: o.total_paise, provider: 'razorpay' }));
    r === 'mismatch' ? fail(res, 409, 'amount_mismatch') : res.json({ paid: true });
  }));

  // ---------- Uploads (datasheets, purchase orders, ticket attachments) ----------
  const rawUpload = express.raw({ type: 'application/octet-stream', limit: config.maxUploadBytes });
  // Validates size and the real file type, optionally virus-scans, stores outside the web root, and records it. Sends the error itself and returns null on failure.
  const ingest = async (req, res, { kind, allowed, ownerId, bind, strip = false }) => {
    let buf = req.body; if (!Buffer.isBuffer(buf) || !buf.length) { fail(res, 400, 'file_required'); return null; }
    const type = sniff(buf); if (!type || !allowed.includes(type)) { fail(res, 415, 'unsupported_file_type', `allowed: ${allowed.join(', ')}`); return null; }
    if (strip) buf = stripMetadata(buf, type); // photos: remove GPS, camera and owner details before anything is stored or scanned
    let scanned; try { scanned = await scan(buf); } catch (e) { e.code === 'infected' ? fail(res, 422, 'file_rejected') : fail(res, 503, 'scanner_unavailable'); return null; }
    let name = 'file'; try { name = decodeURIComponent(req.get('x-filename') || 'file'); } catch { /* keep default */ }
    const key = await putFile(buf);
    return tx(async c => {
      const f = (await c.query('INSERT INTO files(id,kind,owner_id,name,mime,size_bytes,sha256,scan) VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id,name,mime,size_bytes', [key, kind, ownerId, safeName(name, type), MIME[type], buf.length, sha256(buf), scanned])).rows[0];
      if (bind) await bind(c, f.id); return f;
    });
  };
  const sendFile = async (res, f, reference) => { res.set({ 'Content-Type': f.mime, 'Content-Disposition': `attachment; filename="${attachmentFilename(f, reference) || f.name.replace(/[^\w.\- ()]/g, '_')}"`, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'private, no-store', 'Content-Security-Policy': "default-src 'none'; sandbox" }); res.send(await getFile(f.id)); };
  app.post(`${V}/admin/products/:sku/datasheet`, need('product:write'), rawUpload, ah(async (req, res) => {
    const p = (await pool.query('SELECT sku FROM products WHERE sku=$1', [req.params.sku.slice(0, 40)])).rows[0]; if (!p) return fail(res, 404, 'not_found');
    const f = await ingest(req, res, { kind: 'datasheet', allowed: ['pdf'], ownerId: req.user.id, bind: async (c, id) => { await c.query('UPDATE products SET datasheet_file_id=$1 WHERE sku=$2', [id, p.sku]); await audit(c, req.user.id, 'datasheet.upload', 'product', p.sku, { file: id }); } }); if (f) res.status(201).json({ id: f.id, name: f.name });
  }));
  app.get(`${V}/catalogue/:sku/datasheet`, ah(async (req, res) => { // public: datasheets are manufacturer documents attached by staff
    const f = (await pool.query(`SELECT f.* FROM products p JOIN files f ON f.id=p.datasheet_file_id WHERE p.sku=$1 AND p.active`, [req.params.sku.slice(0, 40)])).rows[0]; f ? await sendFile(res, f, req.params.sku.slice(0, 40)) : fail(res, 404, 'not_found');
  }));
  app.post(`${V}/orders/:id/po`, auth, rawUpload, ah(async (req, res) => {
    if (!isId(req.params.id)) return fail(res, 404, 'not_found'); if (!(await mayDo(req, 'order:write'))) return fail(res, 403, 'forbidden'); const o = await ownOrder(req.params.id, await scoped(req, 'order:read')); if (!o) return fail(res, 404, 'not_found');
    const poNo = String(req.query.po_number || '').trim().slice(0, 60) || null;
    if (Number((await pool.query('SELECT count(*) c FROM order_documents WHERE order_id=$1', [o.id])).rows[0].c) >= 5) return fail(res, 409, 'too_many_documents');
    const f = await ingest(req, res, { kind: 'po', allowed: ['pdf', 'png', 'jpeg'], ownerId: req.user.id, bind: async (c, id) => { await c.query('INSERT INTO order_documents(file_id,order_id,po_number) VALUES($1,$2,$3)', [id, o.id, poNo]); await audit(c, req.user.id, 'po.upload', 'order', o.id, { file: id, po_number: poNo }); } }); if (f) res.status(201).json({ id: f.id, name: f.name, po_number: poNo });
  }));
  app.get(`${V}/files/:id`, auth, ah(async (req, res) => { // owner, or staff with the permission that matches the file's purpose
    if (!isId(req.params.id)) return fail(res, 404, 'not_found'); const f = (await pool.query('SELECT * FROM files WHERE id=$1', [req.params.id])).rows[0]; if (!f) return fail(res, 404, 'not_found');
    let ok = f.owner_id === req.user.id;
    if (!ok && f.kind === 'po') ok = can(req.user.role, 'order:read') || await (async () => { const ids = await scoped(req, 'order:read'); return ids.includes(f.owner_id) && (await pool.query('SELECT org_row_visible($1, $2, $3::uuid[]) v', [f.owner_id, f.created_at, ids])).rows[0].v; })(); // an organisation's purchase orders are visible to members whose role may see orders
    if (!ok && f.kind === 'datasheet') ok = can(req.user.role, 'product:read');
    if (!ok && f.kind === 'requirement') ok = can(req.user.role, 'solution:read') || !!(await pool.query(`SELECT 1 FROM requirement_files rf JOIN requirements r ON r.id=rf.requirement_id WHERE rf.file_id=$1 AND rf.added_by = ANY($2::uuid[]) AND r.user_id = ANY($2::uuid[]) AND org_row_visible(r.user_id, r.created_at, $2::uuid[])`, [f.id, await scoped(req, 'rfq:read')])).rowCount; // evidence a customer uploaded stays visible to their organisation; staff need solution:read
    if (!ok && f.kind === 'warranty_claim') ok = can(req.user.role, 'service:read') || !!(await pool.query('SELECT 1 FROM warranty_claim_files wf JOIN warranty_records w ON w.id=wf.warranty_id WHERE wf.file_id=$1 AND w.user_id = ANY($2::uuid[]) AND org_row_visible(w.user_id, w.created_at, $2::uuid[])', [f.id, await scoped(req, 'service:read', false)])).rowCount;
    if (!ok && f.kind === 'ticket') ok = can(req.user.role, 'ticket:read') || !!(await pool.query('SELECT 1 FROM ticket_files tf JOIN tickets t ON t.id=tf.ticket_id WHERE tf.file_id=$1 AND t.user_id = ANY($2::uuid[]) AND org_row_visible(t.user_id, t.created_at, $2::uuid[])', [f.id, await scoped(req, 'ticket:read')])).rowCount;
    ok ? await sendFile(res, f) : fail(res, 404, 'not_found');
  }));

  // ---------- Support tickets ----------
  const msgZ = z.object({ body: z.string().trim().min(1).max(5000), file_id: z.string().uuid().optional() }).strict();
  const ticketAccess = async (req, id, write = false) => { // returns the ticket if the caller owns it or is permitted staff
    if (!isId(id)) return null; const staff = can(req.user.role, write ? 'ticket:write' : 'ticket:read');
    return (await pool.query(`SELECT t.*,u.email,u.organisation FROM tickets t JOIN users u ON u.id=t.user_id WHERE t.id=$1 ${staff ? '' : 'AND t.user_id = ANY($2::uuid[]) AND org_row_visible(t.user_id, t.created_at, $2::uuid[])'}`, staff ? [id] : [id, await scoped(req, 'ticket:read')])).rows[0] ?? null;
  };
  const addMessage = async (c, t, user, staff, b) => {
    if (b.file_id && !(await c.query('SELECT 1 FROM ticket_files tf JOIN files f ON f.id=tf.file_id WHERE tf.file_id=$1 AND tf.ticket_id=$2 AND f.owner_id=$3', [b.file_id, t.id, user.id])).rowCount) return false;
    await c.query('INSERT INTO ticket_messages(ticket_id,author_id,staff,body,file_id) VALUES($1,$2,$3,$4,$5)', [t.id, user.id, staff, b.body, b.file_id ?? null]);
    if (staff) await c.query('UPDATE tickets SET status=$2, updated_at=now() WHERE id=$1', [t.id, 'pending_customer']);
    else await c.query(`UPDATE tickets SET status=CASE WHEN status IN ('pending_customer','resolved') THEN 'open' ELSE status END, updated_at=now() WHERE id=$1`, [t.id]); return true;
  };
  app.post(`${V}/tickets`, auth, ah(async (req, res) => {
    const b = parse(z.object({ subject: z.string().trim().min(3).max(200), body: z.string().trim().min(1).max(5000), order_id: z.string().uuid().optional(), category: z.enum(['general', 'installation', 'amc', 'warranty']).default('general') }).strict(), req.body, res); if (!b) return;
    if (Number((await pool.query(`SELECT count(*) c FROM tickets WHERE user_id=$1 AND created_at > now() - interval '1 hour'`, [req.user.id])).rows[0].c) >= 10) return fail(res, 429, 'rate_limited');
    if (b.order_id && !(await ownOrder(b.order_id, await scoped(req, 'order:read')))) return fail(res, 404, 'not_found');
    const r = await tx(async c => {
      const number = `SRTS-TKT-${ym()}-${await nextNo(c, 'tkt-' + ym(), 3)}`;
      const t = (await c.query('INSERT INTO tickets(number,user_id,order_id,subject,category) VALUES($1,$2,$3,$4,$5) RETURNING id,number', [number, req.user.id, b.order_id ?? null, b.subject, b.category])).rows[0];
      await c.query('INSERT INTO ticket_messages(ticket_id,author_id,staff,body) VALUES($1,$2,false,$3)', [t.id, req.user.id, b.body]);
      await email(c, config.supportEmail, `New support ticket ${number}`, `${b.subject}\n\nFrom: ${req.user.email}`, `${config.publicUrl}/admin/`); await audit(c, req.user.id, 'ticket.create', 'ticket', t.id, { number, category: b.category }); return t;
    }); res.status(201).json(r);
  }));
  app.get(`${V}/tickets`, auth, ah(async (req, res) => {
    const page = listPage(req.query.page, req.query.page_size); if (page === false) return fail(res, 400, 'invalid_page');
    const result = await readList(pool, 'SELECT id,number,subject,category,status,priority,created_at,updated_at' + (page ? ', count(*) OVER()::int AS page_total' : '') + ' FROM tickets WHERE user_id = ANY($1::uuid[]) AND org_row_visible(user_id, created_at, $1::uuid[]) ORDER BY updated_at DESC, id DESC', [await scoped(req, 'ticket:read')], page, 100);
    if (page) { result.page_info.total = result.items[0]?.page_total || 0; result.items = result.items.map(({ page_total, ...row }) => row); }
    res.json(result);
  }));
  const TK_STATUS = ['open', 'assigned', 'in_progress', 'pending_customer', 'waiting_supplier', 'resolved', 'closed'];
  // First-reply target, counted in calendar hours from when the ticket was raised: 8 h for high priority, 48 h for normal. Derived from the ticket and its messages, so it needs no stored timer.
  const SLA_HOURS = { high: 8, normal: 48 };
  const SLA_SQL = `(t.created_at + CASE t.priority WHEN 'high' THEN interval '${SLA_HOURS.high} hours' ELSE interval '${SLA_HOURS.normal} hours' END) due_at,
    (SELECT min(m.created_at) FROM ticket_messages m WHERE m.ticket_id=t.id AND m.staff) first_reply_at`;
  const slaOf = r => { const due = new Date(r.due_at), fr = r.first_reply_at ? new Date(r.first_reply_at) : null; return fr ? (fr <= due ? 'met' : 'late') : ['resolved', 'closed'].includes(r.status) ? 'na' : (Date.now() > due ? 'overdue' : 'due'); };
  app.get(`${V}/admin/tickets`, need('ticket:read'), ah(async (req, res) => {
    const q = parse(z.object({ status: z.enum(TK_STATUS).optional(), assigned: z.enum(['me', 'none']).optional(), page: z.string().optional(), page_size: z.string().optional() }).strict(), req.query, res); if (!q) return; const page = listPage(q.page, q.page_size); if (page === false) return fail(res, 400, 'invalid_page');
    const w = [], p = []; if (q.status) { p.push(q.status); w.push(`t.status=$${p.length}`); } if (q.assigned === 'me') { p.push(req.user.id); w.push(`a.staff_id=$${p.length}`); } if (q.assigned === 'none') w.push('a.staff_id IS NULL');
    const listing = await readList(pool, `SELECT t.id,t.number,t.subject,t.category,t.status,t.priority,t.created_at,t.updated_at,${SLA_SQL},u.organisation,u.email,a.staff_id assigned_to,s.email assigned_email FROM tickets t JOIN users u ON u.id=t.user_id LEFT JOIN ticket_assignments a ON a.ticket_id=t.id LEFT JOIN users s ON s.id=a.staff_id ${w.length ? 'WHERE ' + w.join(' AND ') : ''} ORDER BY (t.status IN ('open','assigned','in_progress')) DESC, t.updated_at DESC, t.id DESC`, p, page, 200); res.json({ ...listing, items: listing.items.map(r => ({ ...r, sla: slaOf(r) })) });
  }));
  app.get(`${V}/admin/ticket-assignees`, need('ticket:read'), ah(async (_q, res) => res.json({ items: (await pool.query(`SELECT id,email FROM users WHERE role = ANY($1) AND is_active ORDER BY email`, [Object.keys(PERMS).filter(r => can(r, 'ticket:write'))])).rows })));
  app.get(`${V}/tickets/:id`, auth, ah(async (req, res) => {
    const t = await ticketAccess(req, req.params.id); if (!t) return fail(res, 404, 'not_found');
    t.messages = (await pool.query('SELECT m.id,m.staff,m.body,m.file_id,m.created_at,f.name file_name FROM ticket_messages m LEFT JOIN files f ON f.id=m.file_id WHERE m.ticket_id=$1 ORDER BY m.id', [t.id])).rows;
    if (can(req.user.role, 'ticket:read')) t.assigned_to = (await pool.query('SELECT a.staff_id id,u.email FROM ticket_assignments a JOIN users u ON u.id=a.staff_id WHERE a.ticket_id=$1', [t.id])).rows[0] ?? null;
    res.json(t);
  }));
  app.post(`${V}/tickets/:id/files`, auth, rawUpload, ah(async (req, res) => {
    const t = await ticketAccess(req, req.params.id, true); if (!t) return fail(res, 404, 'not_found'); if (t.status === 'closed') return fail(res, 409, 'ticket_closed');
    const f = await ingest(req, res, { kind: 'ticket', allowed: ['pdf', 'png', 'jpeg'], ownerId: req.user.id, bind: (c, id) => c.query('INSERT INTO ticket_files(file_id,ticket_id) VALUES($1,$2)', [id, t.id]) }); if (f) res.status(201).json({ id: f.id, name: f.name });
  }));
  app.post(`${V}/tickets/:id/messages`, auth, ah(async (req, res) => {
    const b = parse(msgZ, req.body, res); if (!b) return; const staff = can(req.user.role, 'ticket:write'), t = await ticketAccess(req, req.params.id, true); if (!t) return fail(res, 404, 'not_found'); // writing needs ownership or ticket:write; read-only roles cannot post
    if (t.status === 'closed') return fail(res, 409, 'ticket_closed');
    const ok = await tx(async c => { const added = await addMessage(c, t, req.user, staff, b); if (added && staff) { await fanMail(c, t.user_id, 'ticket:read', { to: t.email, subject: `Update on ${t.number}`, body: `We replied to your support request "${t.subject}".`, link: `${config.publicUrl}/account/#tickets` }, t.created_at); await audit(c, req.user.id, 'ticket.reply', 'ticket', t.id); } return added; });
    ok ? res.status(201).json({ ok: true }) : fail(res, 400, 'invalid_attachment');
  }));
  app.patch(`${V}/admin/tickets/:id`, need('ticket:write'), ah(async (req, res) => {
    const b = parse(z.object({ status: z.enum(TK_STATUS).optional(), priority: z.enum(['normal', 'high']).optional(), assigned_to: z.string().uuid().nullable().optional() }).strict().refine(v => Object.keys(v).length > 0, { message: 'empty' }), req.body, res); if (!b) return; if (!isId(req.params.id)) return fail(res, 404, 'not_found');
    const r = await tx(async c => {
      const cur = (await c.query('SELECT status FROM tickets WHERE id=$1 FOR UPDATE', [req.params.id])).rows[0]; if (!cur) return { code: 404, error: 'not_found' };
      if (b.assigned_to) { const st = (await c.query('SELECT role FROM users WHERE id=$1 AND is_active', [b.assigned_to])).rows[0]; if (!st || !can(st.role, 'ticket:write')) return { code: 400, error: 'invalid_assignee' }; }
      let status = b.status ?? null; if (b.assigned_to && !status && cur.status === 'open') status = 'assigned'; // picking an owner moves a fresh ticket to Assigned
      if (cur.status === 'closed' && status && status !== 'closed') return { code: 409, error: 'ticket_closed' };
      await c.query('UPDATE tickets SET status=COALESCE($2,status), priority=COALESCE($3,priority), updated_at=now() WHERE id=$1', [req.params.id, status, b.priority ?? null]);
      if (b.assigned_to === null) await c.query('DELETE FROM ticket_assignments WHERE ticket_id=$1', [req.params.id]);
      else if (b.assigned_to) await c.query('INSERT INTO ticket_assignments(ticket_id,staff_id,assigned_by) VALUES($1,$2,$3) ON CONFLICT (ticket_id) DO UPDATE SET staff_id=$2, assigned_by=$3, assigned_at=now()', [req.params.id, b.assigned_to, req.user.id]);
      await audit(c, req.user.id, 'ticket.update', 'ticket', req.params.id, { ...b, ...(status && !b.status ? { status } : {}) });
      if (status && status !== cur.status) await ticketStatus(c, req.params.id, status, Date.now()); return { code: 200 };
    });
    r.code === 200 ? res.json({ ok: true }) : fail(res, r.code, r.error);
  }));

  // ---------- Credit notes and refunds (finance) ----------
  const cnState = async (c, invId) => {
    const prior = new Map((await c.query(`SELECT l.invoice_line_no n, sum(l.qty)::int qty, sum(l.taxable_paise)::bigint taxable, sum(l.cgst_paise)::bigint cgst, sum(l.sgst_paise)::bigint sgst, sum(l.igst_paise)::bigint igst FROM credit_note_lines l JOIN credit_notes n ON n.id=l.credit_note_id WHERE n.invoice_id=$1 GROUP BY 1`, [invId])).rows.map(r => [r.n, { qty: r.qty, taxable: Number(r.taxable), cgst: Number(r.cgst), sgst: Number(r.sgst), igst: Number(r.igst) }]));
    return { prior, priorTotal: Number((await c.query('SELECT coalesce(sum(total_paise),0)::bigint t FROM credit_notes WHERE invoice_id=$1', [invId])).rows[0].t) };
  };
  app.get(`${V}/admin/invoices/:id/credit-notes`, need('credit_note:read'), ah(async (req, res) => {
    if (!isId(req.params.id)) return fail(res, 404, 'not_found');
    const lines = (await pool.query('SELECT line_no,qty FROM invoice_lines WHERE invoice_id=$1 ORDER BY line_no', [req.params.id])).rows, { prior } = await cnState(pool, req.params.id);
    const items = (await pool.query(`SELECT n.id,n.number,n.reason,n.total_paise,n.issued_on,(SELECT row_to_json(r) FROM (SELECT id,status,amount_paise,last_error,provider,method,reference,paid_on::text paid_on FROM refunds f WHERE f.credit_note_id=n.id AND f.status<>'failed' LIMIT 1) r) refund,(SELECT row_to_json(r) FROM (SELECT status,last_error FROM refunds f WHERE f.credit_note_id=n.id AND f.status='failed' ORDER BY created_at DESC LIMIT 1) r) failed_refund FROM credit_notes n WHERE n.invoice_id=$1 ORDER BY n.created_at`, [req.params.id])).rows;
    res.json({ items, remaining: lines.map(l => ({ invoice_line_no: l.line_no, remaining_qty: l.qty - (prior.get(l.line_no)?.qty || 0) })) });
  }));
  app.post(`${V}/admin/invoices/:id/credit-notes`, need('credit_note:write'), stepUp, ah(async (req, res) => {
    const b = parse(z.object({ reason: z.string().trim().min(3).max(300), lines: z.array(z.object({ invoice_line_no: z.number().int().min(1), qty: z.number().int().min(1).max(10000) }).strict()).min(1).max(200) }).strict(), req.body, res); if (!b) return;
    if (!isId(req.params.id)) return fail(res, 404, 'not_found');
    const r = await tx(async c => {
      const inv = (await c.query('SELECT * FROM invoices WHERE id=$1 FOR UPDATE', [req.params.id])).rows[0]; if (!inv) return { code: 404 };
      const lines = (await c.query('SELECT * FROM invoice_lines WHERE invoice_id=$1 ORDER BY line_no', [inv.id])).rows, st = await cnState(c, inv.id);
      let calc; try { calc = computeCredit({ invoice: inv, lines, prior: st.prior, priorTotal: st.priorTotal, requested: b.lines }); } catch (e) { if (e.code) return { code: 409, error: e.code }; throw e; }
      const number = `SRTS-CN-${ym()}-${await nextNo(c, 'cn-' + ym(), 3)}`;
      const id = (await c.query('INSERT INTO credit_notes(number,invoice_id,reason,taxable_paise,cgst_paise,sgst_paise,igst_paise,round_off_paise,total_paise,created_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id', [number, inv.id, b.reason, calc.taxable, calc.cgst, calc.sgst, calc.igst, calc.roundOff, calc.total, req.user.id])).rows[0].id;
      for (const [i, l] of calc.lines.entries()) await c.query('INSERT INTO credit_note_lines VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)', [id, i + 1, l.invoice_line_no, l.description, l.hsn_sac, l.qty, l.rate_paise, l.gst_bps, l.taxable, l.cgst, l.sgst, l.igst]);
      await audit(c, req.user.id, 'credit_note.issue', 'credit_note', id, { number, total: calc.total, invoice: inv.number }); return { code: 201, body: { id, number, total_paise: calc.total } };
    });
    r.code === 201 ? res.status(201).json(r.body) : fail(res, r.code, r.error ?? 'not_found');
  }));
  app.post(`${V}/admin/credit-notes/:id/refund`, need('refund:write'), stepUp, ah(async (req, res) => {
    if (!isId(req.params.id)) return fail(res, 404, 'not_found');
    const p = await tx(async c => {
      const cn = (await c.query('SELECT n.*,i.order_id FROM credit_notes n JOIN invoices i ON i.id=n.invoice_id WHERE n.id=$1 FOR UPDATE OF n', [req.params.id])).rows[0]; if (!cn) return { code: 404 };
      if ((await c.query(`SELECT 1 FROM refunds WHERE credit_note_id=$1 AND status<>'failed'`, [cn.id])).rowCount) return { code: 409, error: 'already_refunded' };
      const pay = (await c.query(`SELECT p.provider, p.gateway_payment_id, p.amount_paise - coalesce((SELECT sum(r.amount_paise) FROM refunds r WHERE r.gateway_payment_id=p.gateway_payment_id AND r.status<>'failed'),0) AS left FROM payments p WHERE p.order_id=$1 ORDER BY p.received_at`, [cn.order_id])).rows.find(x => Number(x.left) >= cn.total_paise);
      if (!pay) return { code: 409, error: 'no_refundable_payment' }; if (pay.provider === 'razorpay' && !payOn()) return { code: 503, error: 'payments_not_configured' };
      const id = (await c.query(`INSERT INTO refunds(order_id,credit_note_id,provider,gateway_payment_id,amount_paise,status,created_by) VALUES($1,$2,$3,$4,$5,'pending',$6) RETURNING id`, [cn.order_id, cn.id, pay.provider, pay.gateway_payment_id, cn.total_paise, req.user.id])).rows[0].id;
      await syncRefundStatus(c, cn.order_id); await audit(c, req.user.id, 'refund.request', 'credit_note', cn.id, { amount: cn.total_paise }); return { code: 200, id, cn, paymentId: pay.gateway_payment_id, manual: pay.provider !== 'razorpay' };
    });
    if (p.code !== 200) return fail(res, p.code, p.error ?? 'not_found');
    if (p.manual) return res.json({ status: 'pending', manual: true, id: p.id }); // paid by UPI / bank transfer: finance sends the money from the bank, then records it (POST /admin/refunds/:id/complete)
    try { // gateway call happens after the pending row is committed, so a retry can never double-refund
      const g = await refundPayment({ paymentId: p.paymentId, amountPaise: p.cn.total_paise, notes: { credit_note: p.cn.number } });
      await tx(async c => { await c.query('UPDATE refunds SET gateway_refund_id=$2,status=$3,updated_at=now() WHERE id=$1', [p.id, g.id, g.status === 'processed' ? 'processed' : 'pending']); });
      alertOp('refund_issued', `latest by user ${req.user.id}`);
      res.json({ status: g.status === 'processed' ? 'processed' : 'pending', gateway_refund_id: g.id });
    } catch (e) {
      await tx(async c => { await c.query(`UPDATE refunds SET status='failed',last_error=$2,updated_at=now() WHERE id=$1`, [p.id, 'gateway_error']); await syncRefundStatus(c, p.cn.order_id); });
      e.gateway ? fail(res, 502, 'gateway_error') : (() => { throw e; })();
    }
  }));
  const ownCn = async (id, user, ids) => (await pool.query(`SELECT n.*, i.number inv_number FROM credit_notes n JOIN invoices i ON i.id=n.invoice_id WHERE n.id=$1 ${can(user.role, 'credit_note:read') ? '' : 'AND i.user_id = ANY($2::uuid[]) AND org_row_visible(i.user_id, i.created_at, $2::uuid[])'}`, can(user.role, 'credit_note:read') ? [id] : [id, ids])).rows[0];
  app.get(`${V}/credit-notes`, auth, ah(async (req, res) => { const page = listPage(req.query.page, req.query.page_size); if (page === false) return fail(res, 400, 'invalid_page'); res.json(await readList(pool, 'SELECT n.id,n.number,n.issued_on,n.total_paise,i.number invoice_number FROM credit_notes n JOIN invoices i ON i.id=n.invoice_id WHERE i.user_id = ANY($1::uuid[]) AND org_row_visible(i.user_id, i.created_at, $1::uuid[]) ORDER BY n.created_at DESC, n.id DESC', [await scoped(req, 'invoice:read', false)], page, 100)); }));
  app.get(`${V}/credit-notes/:id/pdf`, auth, ah(async (req, res) => {
    if (!isId(req.params.id)) return fail(res, 404, 'not_found'); const cn = await ownCn(req.params.id, req.user, await scoped(req, 'invoice:read', false)); if (!cn) return fail(res, 404, 'not_found');
    const [lines, inv] = await Promise.all([pool.query('SELECT * FROM credit_note_lines WHERE credit_note_id=$1 ORDER BY line_no', [cn.id]), invFull(cn.invoice_id, null)]);
    sendPdf(res, await creditNotePdf({ cn, lines: lines.rows, inv }), 'Credit-Note', cn.number);
  }));

  const NEXT = { pending_payment: ['confirmed', 'cancelled'], confirmed: ['processing', 'cancelled'], processing: ['ready_for_dispatch', 'dispatched'], ready_for_dispatch: ['dispatched'], dispatched: ['in_transit', 'delivered'], in_transit: ['delivered'], delivered: ['installation_scheduled', 'completed'], installation_scheduled: ['installation_completed'], installation_completed: ['completed'] };
  const ORDER_STATUSES = ['confirmed', 'processing', 'ready_for_dispatch', 'dispatched', 'in_transit', 'delivered', 'installation_scheduled', 'installation_completed', 'completed', 'cancelled'];
  const ymd = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(v => !Number.isNaN(Date.parse(v)), 'bad_date');
  const trackingF = { carrier: z.string().trim().min(1).max(80).optional(), tracking_number: z.string().trim().min(1).max(80).regex(/^[A-Za-z0-9][A-Za-z0-9 \-\/]*$/).optional(), expected_dispatch_date: ymd.optional(), expected_delivery_date: ymd.optional() };
  const TRACK_COLS = ['carrier', 'tracking_number', 'expected_dispatch_date', 'expected_delivery_date'];
  const setTracking = async (c, id, b) => { const sets = TRACK_COLS.filter(k => b[k] !== undefined); if (sets.length) await c.query(`UPDATE orders SET ${sets.map((k, n) => `${k}=$${n + 2}`).join(',')} WHERE id=$1`, [id, ...sets.map(k => b[k])]); return sets; };
  // Dispatch takes the goods out of tracked stock. Only products that already have a stock record are touched; a product with fewer units on hand than the order needs is
  // left alone (never below zero, never blocks the dispatch) and its SKU is returned so staff can correct the count. Skips any product that already has an issue for this order.
  async function issueStockForOrder(c, orderId, actor) {
    const short = [];
    const lines = (await c.query(`SELECT l.sku,sum(l.qty)::int qty FROM orders o JOIN quotation_lines l ON l.quotation_id=o.quotation_id WHERE o.id=$1 AND l.sku IS NOT NULL GROUP BY l.sku ORDER BY l.sku`, [orderId])).rows;
    for (const l of lines) {
      const st = (await c.query('SELECT on_hand FROM product_stock WHERE sku=$1 FOR UPDATE', [l.sku])).rows[0]; if (!st) continue;
      if ((await c.query(`SELECT 1 FROM stock_movements WHERE order_id=$1 AND sku=$2 AND reason='issue'`, [orderId, l.sku])).rowCount) continue;
      if (st.on_hand < l.qty) { short.push(l.sku); continue; }
      const next = st.on_hand - l.qty;
      await c.query('UPDATE product_stock SET on_hand=$2, updated_at=now(), updated_by=$3 WHERE sku=$1', [l.sku, next, actor]);
      const id = (await c.query(`INSERT INTO stock_movements(sku,delta,balance_after,reason,order_id,note,created_by) VALUES($1,$2,$3,'issue',$4,'Issued automatically on dispatch',$5) RETURNING id`, [l.sku, -l.qty, next, orderId, actor])).rows[0].id;
      await audit(c, actor, 'stock.movement', 'product', l.sku, { movement: id, auto: true });
    }
    return short;
  }
  app.patch(`${V}/admin/orders/:id/status`, need('order:write'), ah(async (req, res) => {
    const b = parse(z.object({ status: z.enum(ORDER_STATUSES), note: z.string().trim().max(500).optional(), ...trackingF }).strict(), req.body, res); if (!b) return;
    if (!z.string().uuid().safeParse(req.params.id).success) return fail(res, 404, 'not_found');
    const r = await tx(async c => {
      const o = (await c.query('SELECT status FROM orders WHERE id=$1 FOR UPDATE', [req.params.id])).rows[0]; if (!o) return { code: 404 };
      if (!(NEXT[o.status] || []).includes(b.status)) return { code: 409 };
      await c.query(`SELECT set_config('srts.actor',$1,true), set_config('srts.note',$2,true)`, [req.user.id, b.note ?? '']); // read by the order-status history trigger
      await c.query('UPDATE orders SET status=$1 WHERE id=$2', [b.status, req.params.id]); await setTracking(c, req.params.id, b); await audit(c, req.user.id, 'order.status', 'order', req.params.id, { from: o.status, to: b.status }); await orderStatus(c, req.params.id, b.status);
      return { code: 200, short: b.status === 'dispatched' ? await issueStockForOrder(c, req.params.id, req.user.id) : [] };
    });
    r.code === 200 ? res.json({ ok: true, stock_not_issued: r.short }) : fail(res, r.code, r.code === 404 ? 'not_found' : 'invalid_transition');
  }));
  app.patch(`${V}/admin/orders/:id/tracking`, need('order:write'), ah(async (req, res) => {
    const b = parse(z.object(trackingF).strict().refine(v => Object.keys(v).length > 0, { message: 'empty' }), req.body, res); if (!b) return;
    if (!z.string().uuid().safeParse(req.params.id).success) return fail(res, 404, 'not_found');
    const r = await tx(async c => { if (!(await c.query('SELECT 1 FROM orders WHERE id=$1 FOR UPDATE', [req.params.id])).rowCount) return 404; const k = await setTracking(c, req.params.id, b); await audit(c, req.user.id, 'order.tracking', 'order', req.params.id, { fields: k }); return 200; });
    r === 200 ? res.json({ ok: true }) : fail(res, r, 'not_found');
  }));
  // ---------- Internal procurement (staff only; supplier details and purchase cost never reach customers) ----------
  const PROC_STATUSES = ['pending', 'po_created', 'supplier_processing', 'shipped_to_us', 'received', 'cancelled'];
  const procF = { vendor_id: z.string().uuid().nullable().optional(), supplier_sku: z.string().trim().min(1).max(120).optional(), po_reference: z.string().trim().min(1).max(120).optional(), purchase_cost_paise: z.number().int().min(0).max(100_000_000_000).optional(), status: z.enum(PROC_STATUSES).optional(), expected_dispatch_date: ymd.optional(), actual_dispatch_date: ymd.optional(), received_on: ymd.optional(), supplier_tracking_number: z.string().trim().min(1).max(120).optional(), note: z.string().trim().min(1).max(1000).optional() };
  const PROC_COLS = ['vendor_id', 'supplier_sku', 'po_reference', 'purchase_cost_paise', 'status', 'expected_dispatch_date', 'actual_dispatch_date', 'received_on', 'supplier_tracking_number', 'note'];
  const PROC_SELECT = `SELECT p.id,p.order_id,p.vendor_id,v.name vendor_name,p.supplier_sku,p.po_reference,p.purchase_cost_paise,p.status,p.expected_dispatch_date::text expected_dispatch_date,p.actual_dispatch_date::text actual_dispatch_date,p.received_on::text received_on,p.supplier_confirmed_at,p.supplier_tracking_number,p.note,p.created_at,p.updated_at FROM order_procurement p LEFT JOIN vendors v ON v.id=p.vendor_id`;
  // Moving a row to "shipped to us" or "received" records today's date (IST) unless a date was already entered; staff can correct either date.
  const stampProcDates = async (c, id, status) => {
    if (status === 'shipped_to_us') await c.query(`UPDATE order_procurement SET actual_dispatch_date=COALESCE(actual_dispatch_date, (now() AT TIME ZONE 'Asia/Kolkata')::date) WHERE id=$1`, [id]);
    if (status === 'received') await c.query(`UPDATE order_procurement SET received_on=COALESCE(received_on, (now() AT TIME ZONE 'Asia/Kolkata')::date), actual_dispatch_date=COALESCE(actual_dispatch_date, received_on, (now() AT TIME ZONE 'Asia/Kolkata')::date) WHERE id=$1`, [id]);
  };
  const vendorOk = async (c, id) => id == null || (await c.query(`SELECT 1 FROM vendors WHERE id=$1 AND status<>'inactive'`, [id])).rowCount > 0;
  app.get(`${V}/admin/orders/:id/procurement`, need('procurement:read'), ah(async (req, res) => {
    if (!z.string().uuid().safeParse(req.params.id).success) return fail(res, 404, 'not_found');
    if (!(await pool.query('SELECT 1 FROM orders WHERE id=$1', [req.params.id])).rowCount) return fail(res, 404, 'not_found');
    const items = (await pool.query(`${PROC_SELECT} WHERE p.order_id=$1 ORDER BY p.created_at, p.id`, [req.params.id])).rows;
    const out = { items, statuses: PROC_STATUSES, invoices: (await pool.query(`${SI_SELECT} WHERE p.order_id=$1 ORDER BY i.invoice_date, i.created_at`, [req.params.id])).rows }; if (can(req.user.role, 'procurement:write')) out.vendors = (await pool.query(`SELECT id,name FROM vendors WHERE status<>'inactive' ORDER BY name LIMIT 500`)).rows;
    res.json(out);
  }));
  app.post(`${V}/admin/orders/:id/procurement`, need('procurement:write'), ah(async (req, res) => {
    const b = parse(z.object(procF).strict(), req.body, res); if (!b) return;
    if (!z.string().uuid().safeParse(req.params.id).success) return fail(res, 404, 'not_found');
    const r = await tx(async c => {
      const o = (await c.query('SELECT status FROM orders WHERE id=$1 FOR UPDATE', [req.params.id])).rows[0]; if (!o) return { code: 404, error: 'not_found' };
      if (o.status === 'cancelled') return { code: 409, error: 'order_cancelled' };
      if (!(await vendorOk(c, b.vendor_id))) return { code: 400, error: 'unknown_vendor' };
      const cols = PROC_COLS.filter(k => b[k] !== undefined);
      const id = (await c.query(`INSERT INTO order_procurement(order_id,created_by${cols.map(k => ',' + k).join('')}) VALUES($1,$2${cols.map((_, n) => `,$${n + 3}`).join('')}) RETURNING id`, [req.params.id, req.user.id, ...cols.map(k => b[k])])).rows[0].id;
      await stampProcDates(c, id, b.status);
      await audit(c, req.user.id, 'procurement.create', 'order', req.params.id, { procurement: id }); return { code: 201, id };
    });
    r.code === 201 ? res.status(201).json({ id: r.id }) : fail(res, r.code, r.error);
  }));
  // ---------- Supplier invoices and payables (staff only; same gating as procurement) ----------
  const SI_SELECT = `SELECT i.id,i.procurement_id,p.order_id,i.vendor_id,v.name vendor_name,i.invoice_number,i.invoice_date::text invoice_date,i.due_date::text due_date,i.amount_paise,i.gst_paise,i.paid_on::text paid_on,i.payment_reference,i.note,i.created_at,
    (i.paid_on IS NULL AND i.due_date IS NOT NULL AND i.due_date < (now() AT TIME ZONE 'Asia/Kolkata')::date) overdue FROM supplier_invoices i JOIN order_procurement p ON p.id=i.procurement_id LEFT JOIN vendors v ON v.id=i.vendor_id`;
  const siF = { invoice_number: z.string().trim().min(1).max(120), invoice_date: ymd, due_date: ymd.optional(), amount_paise: z.number().int().min(0).max(100_000_000_000), gst_paise: z.number().int().min(0).max(100_000_000_000).optional(), note: z.string().trim().min(1).max(1000).optional() };
  const siDup = e => e.code === '23505';
  app.get(`${V}/admin/procurement/:id/invoices`, need('procurement:read'), ah(async (req, res) => {
    if (!z.string().uuid().safeParse(req.params.id).success) return fail(res, 404, 'not_found');
    if (!(await pool.query('SELECT 1 FROM order_procurement WHERE id=$1', [req.params.id])).rowCount) return fail(res, 404, 'not_found');
    res.json({ items: (await pool.query(`${SI_SELECT} WHERE i.procurement_id=$1 ORDER BY i.invoice_date, i.created_at`, [req.params.id])).rows });
  }));
  app.post(`${V}/admin/procurement/:id/invoices`, need('procurement:write'), ah(async (req, res) => {
    const b = parse(z.object(siF).strict().refine(x => (x.gst_paise ?? 0) <= x.amount_paise, { message: 'gst_paise: cannot exceed amount_paise', path: ['gst_paise'] }).refine(x => !x.due_date || x.due_date >= x.invoice_date, { message: 'due_date: cannot be before invoice_date', path: ['due_date'] }), req.body, res); if (!b) return;
    if (!z.string().uuid().safeParse(req.params.id).success) return fail(res, 404, 'not_found');
    try {
      const r = await tx(async c => {
        const p = (await c.query('SELECT vendor_id,status FROM order_procurement WHERE id=$1 FOR UPDATE', [req.params.id])).rows[0]; if (!p) return { code: 404, error: 'not_found' };
        if (!p.vendor_id) return { code: 409, error: 'no_supplier' }; if (p.status === 'cancelled') return { code: 409, error: 'procurement_cancelled' };
        const id = (await c.query('INSERT INTO supplier_invoices(procurement_id,vendor_id,invoice_number,invoice_date,due_date,amount_paise,gst_paise,note,created_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id', [req.params.id, p.vendor_id, b.invoice_number, b.invoice_date, b.due_date ?? null, b.amount_paise, b.gst_paise ?? 0, b.note ?? null, req.user.id])).rows[0].id;
        await audit(c, req.user.id, 'supplier_invoice.create', 'procurement', req.params.id, { supplier_invoice: id }); return { code: 201, id };
      });
      r.code === 201 ? res.status(201).json({ id: r.id }) : fail(res, r.code, r.error);
    } catch (e) { if (siDup(e)) return fail(res, 409, 'duplicate_invoice_number'); throw e; }
  }));
  const siPatch = z.object({ paid_on: ymd.nullable().optional(), payment_reference: z.string().trim().min(1).max(120).nullable().optional(), due_date: ymd.nullable().optional(), note: z.string().trim().min(1).max(1000).nullable().optional() }).strict();
  app.patch(`${V}/admin/supplier-invoices/:id`, need('procurement:write'), ah(async (req, res) => {
    const b = parse(siPatch, req.body, res); if (!b) return; const keys = Object.keys(b); if (!keys.length) return fail(res, 400, 'invalid_request', ['no fields to change']);
    if (!z.string().uuid().safeParse(req.params.id).success) return fail(res, 404, 'not_found');
    const r = await tx(async c => {
      const cur = (await c.query('SELECT invoice_date::text invoice_date,due_date::text due_date,paid_on::text paid_on FROM supplier_invoices WHERE id=$1 FOR UPDATE', [req.params.id])).rows[0]; if (!cur) return { code: 404, error: 'not_found' };
      const due = b.due_date !== undefined ? b.due_date : cur.due_date, paid = b.paid_on !== undefined ? b.paid_on : cur.paid_on;
      if (due && due < cur.invoice_date) return { code: 400, error: 'due_before_invoice' }; if (paid && paid < cur.invoice_date) return { code: 400, error: 'paid_before_invoice' };
      await c.query(`UPDATE supplier_invoices SET ${keys.map((k, n) => `${k}=$${n + 2}`).join(',')}, updated_at=now() WHERE id=$1`, [req.params.id, ...keys.map(k => b[k])]);
      await audit(c, req.user.id, 'supplier_invoice.update', 'supplier_invoice', req.params.id, { fields: keys }); return { code: 200 };
    });
    r.code === 200 ? res.json({ ok: true }) : fail(res, r.code, r.error);
  }));
  // Payables: supplier invoices not yet paid, oldest due date first, with the totals.
  app.get(`${V}/admin/payables`, need('procurement:read'), ah(async (req, res) => {
    const items = (await pool.query(`${SI_SELECT} WHERE i.paid_on IS NULL ORDER BY i.due_date NULLS LAST, i.invoice_date LIMIT 500`)).rows;
    const sum = a => a.reduce((t, x) => t + Number(x.amount_paise), 0);
    res.json({ items, total_paise: sum(items), overdue_count: items.filter(x => x.overdue).length, overdue_paise: sum(items.filter(x => x.overdue)) });
  }));
  // Supplier purchase order PDF: every open line of this order placed with the same supplier. Staff only; carries purchase cost, never customer prices.
  app.get(`${V}/admin/procurement/:id/po.pdf`, need('procurement:read'), ah(async (req, res) => {
    if (!z.string().uuid().safeParse(req.params.id).success) return fail(res, 404, 'not_found');
    const p = (await pool.query(`SELECT p.order_id,p.vendor_id,p.po_reference,qt.number order_ref,u.full_name prep FROM order_procurement p JOIN orders o ON o.id=p.order_id JOIN quotations qt ON qt.id=o.quotation_id LEFT JOIN users u ON u.id=$2 WHERE p.id=$1`, [req.params.id, req.user.id])).rows[0];
    if (!p) return fail(res, 404, 'not_found'); if (!p.vendor_id) return fail(res, 409, 'no_supplier');
    const vendor = (await pool.query('SELECT name,contact_name,email,phone,gstin,city,state FROM vendors WHERE id=$1', [p.vendor_id])).rows[0]; if (!vendor) return fail(res, 409, 'no_supplier');
    const items = (await pool.query(`SELECT supplier_sku,note,expected_dispatch_date::text expected_dispatch_date,purchase_cost_paise FROM order_procurement WHERE order_id=$1 AND vendor_id=$2 AND status<>'cancelled' ORDER BY created_at,id`, [p.order_id, p.vendor_id])).rows;
    const dates = items.map(i => i.expected_dispatch_date).filter(Boolean).sort();
    const issued_on = (await pool.query(`SELECT (now() AT TIME ZONE 'Asia/Kolkata')::date::text d`)).rows[0].d;
    sendPdf(res, await purchaseOrderPdf({ po: { reference: p.po_reference, order_ref: p.order_ref, issued_on, expected: dates.at(-1) }, vendor, items, preparedBy: p.prep || QUOTE_ISSUER.preparedBy }), 'Supplier-Purchase-Order', p.po_reference || p.order_ref);
  }));
  app.patch(`${V}/admin/procurement/:id`, need('procurement:write'), ah(async (req, res) => {
    const b = parse(z.object({ ...procF, supplier_confirmed: z.boolean().optional() }).strict().refine(v => Object.keys(v).length > 0, { message: 'empty' }), req.body, res); if (!b) return;
    if (!z.string().uuid().safeParse(req.params.id).success) return fail(res, 404, 'not_found');
    const r = await tx(async c => {
      if (!(await c.query('SELECT 1 FROM order_procurement WHERE id=$1 FOR UPDATE', [req.params.id])).rowCount) return { code: 404, error: 'not_found' };
      if (b.vendor_id !== undefined && !(await vendorOk(c, b.vendor_id))) return { code: 400, error: 'unknown_vendor' };
      const cols = PROC_COLS.filter(k => b[k] !== undefined), sets = cols.map((k, n) => `${k}=$${n + 2}`); if (b.supplier_confirmed !== undefined) sets.push(`supplier_confirmed_at=${b.supplier_confirmed ? 'COALESCE(supplier_confirmed_at, now())' : 'NULL'}`);
      await c.query(`UPDATE order_procurement SET ${sets.join(',')}, updated_at=now() WHERE id=$1`, [req.params.id, ...cols.map(k => b[k])]);
      await stampProcDates(c, req.params.id, b.status);
      await audit(c, req.user.id, 'procurement.update', 'procurement', req.params.id, { fields: [...cols, ...(b.supplier_confirmed !== undefined ? ['supplier_confirmed'] : [])] }); return { code: 200 };
    });
    r.code === 200 ? res.json({ ok: true }) : fail(res, r.code, r.error);
  }));
  // ---------- Internal margin and reports (staff only; margin:* is finance_manager and super_admin) ----------
  const money = z.number().int().min(0).max(100_000_000_000);
  app.post(`${V}/admin/margin/calculate`, need('margin:read'), ah(async (req, res) => {
    const b = parse(z.object({ purchase_paise: money.optional(), freight_paise: money.optional(), other_cost_paise: money.optional(), selling_paise: money, discount_paise: money.optional(), service_paise: money.optional(), gst_bps: z.number().int().min(0).max(4000).optional() }).strict(), req.body, res); if (!b) return;
    const r = marginOf(b); r.error ? fail(res, 400, r.error) : res.json(r);
  }));
  // Gross margin of one order: quotation value excluding GST against the purchase costs recorded in procurement. Says so when no cost has been recorded.
  app.get(`${V}/admin/orders/:id/margin`, need('margin:read'), ah(async (req, res) => {
    if (!z.string().uuid().safeParse(req.params.id).success) return fail(res, 404, 'not_found');
    const o = (await pool.query(`SELECT q.taxable_paise revenue, (SELECT count(*)::int FROM order_procurement p WHERE p.order_id=o.id AND p.status<>'cancelled' AND p.purchase_cost_paise IS NOT NULL) cost_rows, (SELECT coalesce(sum(p.purchase_cost_paise),0)::bigint FROM order_procurement p WHERE p.order_id=o.id AND p.status<>'cancelled') cost FROM orders o JOIN quotations q ON q.id=o.quotation_id WHERE o.id=$1`, [req.params.id])).rows[0];
    if (!o) return fail(res, 404, 'not_found');
    const revenue = Number(o.revenue), cost = Number(o.cost), have = o.cost_rows > 0;
    res.json({ revenue_ex_gst_paise: revenue, cost_rows: o.cost_rows, cost_paise: have ? cost : null, gross_profit_paise: have ? revenue - cost : null, margin_bps: have && revenue > 0 ? divRound((revenue - cost) * 10000, revenue) : null });
  }));
  // The report numbers, built once for the screen, the CSV and the scheduled emails. `role` decides whether margin and supplier spend are included.
  const buildReport = async (from, to, role) => {
    const D = col => `(${col} AT TIME ZONE 'Asia/Kolkata')::date BETWEEN $1::date AND $2::date`, P = [from, to], one = async (sql, p = P) => (await pool.query(sql, p)).rows[0], num = r => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, v == null ? v : Number(v)]));
    const [sales, byStatus, rfq, out, gstInv, gstCn] = await Promise.all([
      one(`SELECT count(*)::int orders, coalesce(sum(total_paise),0)::bigint total_paise, coalesce(sum(total_paise) FILTER (WHERE payment_status='paid'),0)::bigint paid_paise FROM orders o WHERE status<>'cancelled' AND ${D('o.created_at')}`),
      pool.query(`SELECT status, count(*)::int n FROM orders o WHERE ${D('o.created_at')} GROUP BY status ORDER BY status`, P),
      one(`SELECT count(*)::int received, count(*) FILTER (WHERE EXISTS (SELECT 1 FROM quotations x WHERE x.rfq_id=r.id AND x.status<>'draft'))::int quoted, count(*) FILTER (WHERE EXISTS (SELECT 1 FROM quotations x JOIN orders o ON o.quotation_id=x.id WHERE x.rfq_id=r.id))::int converted FROM rfqs r WHERE ${D('r.created_at')}`),
      one(`SELECT count(*)::int orders, coalesce(sum(total_paise),0)::bigint total_paise, min(created_at) oldest FROM orders WHERE payment_status='unpaid' AND status<>'cancelled'`, []),
      one(`SELECT count(*)::int documents, coalesce(sum(taxable_paise),0)::bigint taxable_paise, coalesce(sum(cgst_paise),0)::bigint cgst_paise, coalesce(sum(sgst_paise),0)::bigint sgst_paise, coalesce(sum(igst_paise),0)::bigint igst_paise, coalesce(sum(total_paise),0)::bigint total_paise FROM invoices WHERE issued_on BETWEEN $1::date AND $2::date`),
      one(`SELECT count(*)::int documents, coalesce(sum(taxable_paise),0)::bigint taxable_paise, coalesce(sum(cgst_paise),0)::bigint cgst_paise, coalesce(sum(sgst_paise),0)::bigint sgst_paise, coalesce(sum(igst_paise),0)::bigint igst_paise, coalesce(sum(total_paise),0)::bigint total_paise FROM credit_notes WHERE issued_on BETWEEN $1::date AND $2::date`),
    ]);
    const out2 = { from, to, sales: num(sales), orders_by_status: byStatus.rows, rfq: { ...num(rfq), conversion_bps: rfq.received ? divRound(rfq.converted * 10000, rfq.received) : null },
      outstanding: { ...num(out), oldest: out.oldest }, gst: { invoices: num(gstInv), credit_notes: num(gstCn), note: 'Totals of issued documents in the period. This is not a GST return.' } };
    const IST = `(now() AT TIME ZONE 'Asia/Kolkata')::date`;
    out2.service = { amc_due_60_days: (await pool.query(`SELECT a.number, coalesce(u.organisation,u.email) customer, a.plan, a.end_date::text end_date, a.renewal_status FROM amc_contracts a JOIN users u ON u.id=a.user_id WHERE a.end_date BETWEEN ${IST} AND ${IST} + 60 AND a.renewal_status NOT IN ('renewed','cancelled','lapsed') ORDER BY a.end_date, a.number LIMIT 50`)).rows, ...num(await one(`SELECT (SELECT count(*) FROM amc_contracts WHERE renewal_status NOT IN ('renewed','cancelled','lapsed') AND end_date >= ${IST})::int amc_active, (SELECT count(*) FROM amc_contracts WHERE plan='free_first_year' AND renewal_status<>'cancelled' AND end_date >= ${IST})::int free_first_year_active, (SELECT count(*) FROM warranty_records WHERE warranty_end BETWEEN ${IST} AND ${IST} + 60)::int warranties_expiring_60_days`, [])) };
    // Product and supplier performance. Everything is counted from recorded orders and procurement rows; nothing is estimated.
    // Per-product margin is deliberately not produced: purchase costs are recorded per order, not per line. Supplier spend is shown only to roles with margin access.
    const [prod, other, sup] = await Promise.all([
      pool.query(`SELECT l.sku, max(l.description) name, count(DISTINCT o.id)::int orders, coalesce(sum(l.qty),0)::int units, coalesce(sum(l.taxable_paise),0)::bigint revenue_ex_gst_paise FROM orders o JOIN quotation_lines l ON l.quotation_id=o.quotation_id WHERE o.status<>'cancelled' AND l.sku IS NOT NULL AND ${D('o.created_at')} GROUP BY l.sku ORDER BY revenue_ex_gst_paise DESC, l.sku LIMIT 10`, P),
      one(`SELECT coalesce(sum(l.taxable_paise),0)::bigint revenue_ex_gst_paise FROM orders o JOIN quotation_lines l ON l.quotation_id=o.quotation_id WHERE o.status<>'cancelled' AND l.sku IS NULL AND ${D('o.created_at')}`),
      pool.query(`SELECT coalesce(v.name,'(no supplier recorded)') supplier, v.kind, count(*)::int items, count(*) FILTER (WHERE p.status='received')::int received, count(*) FILTER (WHERE p.status='cancelled')::int cancelled, count(*) FILTER (WHERE p.status NOT IN ('received','cancelled'))::int open, count(p.supplier_confirmed_at)::int confirmed, round(avg(extract(epoch FROM (p.supplier_confirmed_at - p.created_at)) / 86400)::numeric, 1) avg_days_to_confirm, count(*) FILTER (WHERE p.actual_dispatch_date IS NOT NULL AND p.expected_dispatch_date IS NOT NULL)::int dispatch_dated, count(*) FILTER (WHERE p.actual_dispatch_date IS NOT NULL AND p.expected_dispatch_date IS NOT NULL AND p.actual_dispatch_date <= p.expected_dispatch_date)::int dispatched_on_time, round(avg(p.actual_dispatch_date - p.expected_dispatch_date) FILTER (WHERE p.actual_dispatch_date > p.expected_dispatch_date)::numeric, 1) avg_days_late, coalesce(sum(p.purchase_cost_paise) FILTER (WHERE p.status<>'cancelled'),0)::bigint purchase_total_paise FROM order_procurement p LEFT JOIN vendors v ON v.id=p.vendor_id WHERE ${D('p.created_at')} GROUP BY v.id, v.name, v.kind ORDER BY items DESC, supplier LIMIT 25`, P)
    ]);
    const showSpend = can(role, 'margin:read');
    out2.products = { top: prod.rows.map(r => ({ ...r, revenue_ex_gst_paise: Number(r.revenue_ex_gst_paise) })), services_and_custom_ex_gst_paise: Number(other.revenue_ex_gst_paise), note: 'Top 10 catalogue products by sales excluding GST on orders created in the period (cancelled orders excluded). Lines without a catalogue SKU are shown together.' };
    out2.suppliers = { items: sup.rows.map(r => { const x = { ...r, purchase_total_paise: Number(r.purchase_total_paise), avg_days_to_confirm: r.avg_days_to_confirm == null ? null : Number(r.avg_days_to_confirm), avg_days_late: r.avg_days_late == null ? null : Number(r.avg_days_late) }; if (!showSpend) delete x.purchase_total_paise; return x; }), note: 'Procurement rows created in the period, grouped by supplier. Days to confirm is the average from the row being created to the supplier confirmation date, over rows that were confirmed. On-time dispatch counts rows that have both an expected and an actual dispatch date: the actual date is recorded when a row is marked shipped or received (or entered by staff) and is on time when it is on or before the expected date. Rows without both dates are not counted.' };
    if (can(role, 'margin:read')) {
      const m = await one(`SELECT count(*)::int orders_counted, coalesce(sum(q.taxable_paise),0)::bigint revenue, coalesce(sum(c.cost),0)::bigint cost FROM orders o JOIN quotations q ON q.id=o.quotation_id JOIN LATERAL (SELECT sum(p.purchase_cost_paise) cost FROM order_procurement p WHERE p.order_id=o.id AND p.status<>'cancelled' AND p.purchase_cost_paise IS NOT NULL) c ON c.cost IS NOT NULL WHERE o.status<>'cancelled' AND ${D('o.created_at')}`);
      const rev = Number(m.revenue), cost = Number(m.cost);
      out2.margin = { orders_counted: m.orders_counted, orders_without_costs: sales.orders - m.orders_counted, revenue_ex_gst_paise: rev, cost_paise: cost, gross_profit_paise: rev - cost, margin_bps: rev > 0 ? divRound((rev - cost) * 10000, rev) : null, note: 'Only orders with a recorded purchase cost are counted; orders without one are listed separately.' };
    }
    return out2;
  };
  app.get(`${V}/admin/reports`, need('report:read'), ah(async (req, res) => {
    const q = parse(z.object({ from: ymd.optional(), to: ymd.optional(), format: z.enum(['json', 'csv']).optional() }).strict(), req.query, res); if (!q) return;
    const today = (await pool.query(`SELECT ((now() AT TIME ZONE 'Asia/Kolkata')::date)::text d, ((now() AT TIME ZONE 'Asia/Kolkata')::date - 29)::text f`)).rows[0];
    const from = q.from ?? today.f, to = q.to ?? today.d;
    if (from > to) return fail(res, 400, 'bad_range'); if ((Date.parse(to) - Date.parse(from)) / 86400000 > 366) return fail(res, 400, 'range_too_long');
    const out2 = await buildReport(from, to, req.user.role);
    if (q.format === 'csv') { // same payload as the screen, so a role never gets a column it cannot see there (purchase totals and margin need margin:read)
      await audit(pool, req.user.id, 'report.export', 'report', null, { from, to, format: 'csv' });
      res.set({ 'content-type': 'text/csv; charset=utf-8', 'content-disposition': `attachment; filename="${downloadFilename('Management-Report', [from, 'to', to], 'csv')}"`, 'cache-control': 'no-store' });
      return res.send('\ufeff' + csv(reportRows(out2)));
    }
    res.json(out2);
  }));
  // ---------- Stock levels (staff only; informational: it never blocks a quotation or an order) ----------
  const skuP = z.string().min(1).max(40);
  app.get(`${V}/admin/stock`, need('procurement:read'), ah(async (req, res) => {
    const q = parse(z.object({ low: z.enum(['1']).optional(), page: z.string().optional(), page_size: z.string().optional() }).strict(), req.query, res); if (!q) return; const page = listPage(q.page, q.page_size); if (page === false) return fail(res, 400, 'invalid_page');
    // "Committed" is derived, never stored, so it cannot drift: units on open orders (not cancelled, not yet dispatched) that have no stock issue recorded against that order and product.
    const stockSql = `SELECT p.sku,p.name,p.brand,p.model,coalesce(s.on_hand,0)::int on_hand,coalesce(s.reorder_level,0)::int reorder_level,(coalesce(s.reorder_level,0) > 0 AND coalesce(s.on_hand,0) <= s.reorder_level) low,s.updated_at,
      coalesce(cm.committed,0)::int committed,(coalesce(s.on_hand,0) - coalesce(cm.committed,0))::int available,(coalesce(cm.committed,0) > coalesce(s.on_hand,0)) short
      FROM products p LEFT JOIN product_stock s ON s.sku=p.sku
      LEFT JOIN LATERAL (SELECT sum(l.qty) committed FROM orders o JOIN quotation_lines l ON l.quotation_id=o.quotation_id WHERE l.sku=p.sku AND o.status IN ('pending_payment','confirmed','processing','ready_for_dispatch')
        AND NOT EXISTS (SELECT 1 FROM stock_movements m WHERE m.order_id=o.id AND m.sku=p.sku AND m.reason='issue')) cm ON true WHERE p.kind='product' AND p.active ${q.low ? 'AND coalesce(s.reorder_level,0) > 0 AND coalesce(s.on_hand,0) <= s.reorder_level' : ''} `;
    const listing = await readList(pool, 'WITH stock AS (' + stockSql + ') SELECT stock.*, count(*) FILTER (WHERE low) OVER()::int AS page_low_count, count(*) FILTER (WHERE short) OVER()::int AS page_short_count FROM stock ORDER BY low DESC, brand NULLS LAST, name, sku', [], page, 1000);
    const lowCount = listing.items[0]?.page_low_count || 0, shortCount = listing.items[0]?.page_short_count || 0;
    const items = listing.items.map(({page_low_count, page_short_count, ...row}) => row);
    res.json({ ...listing, items, low_count: page ? lowCount : items.filter(i => i.low).length, short_count: page ? shortCount : items.filter(i => i.short).length });
  }));
  const stockMoveZ = z.object({ reason: z.enum(['receipt', 'issue', 'adjustment']), qty: z.number().int().min(1).max(1_000_000).optional(), delta: z.number().int().min(-1_000_000).max(1_000_000).optional(), order_id: z.string().uuid().optional(), note: z.string().trim().min(1).max(500).optional() }).strict()
    .refine(x => x.reason === 'adjustment' ? x.delta !== undefined && x.delta !== 0 && x.qty === undefined && !!x.note : x.qty !== undefined && x.delta === undefined, { message: 'receipt/issue need qty; adjustment needs a non-zero delta and a note' });
  app.post(`${V}/admin/stock/:sku/movements`, need('procurement:write'), ah(async (req, res) => {
    const b = parse(stockMoveZ, req.body, res); if (!b) return; if (!skuP.safeParse(req.params.sku).success) return fail(res, 404, 'not_found');
    const delta = b.reason === 'adjustment' ? b.delta : b.reason === 'receipt' ? b.qty : -b.qty;
    const r = await tx(async c => {
      if (!(await c.query(`SELECT 1 FROM products WHERE sku=$1 AND kind='product'`, [req.params.sku])).rowCount) return { code: 404, error: 'not_found' };
      if (b.order_id && !(await c.query('SELECT 1 FROM orders WHERE id=$1', [b.order_id])).rowCount) return { code: 400, error: 'unknown_order' };
      await c.query('INSERT INTO product_stock(sku) VALUES($1) ON CONFLICT DO NOTHING', [req.params.sku]);
      const cur = (await c.query('SELECT on_hand FROM product_stock WHERE sku=$1 FOR UPDATE', [req.params.sku])).rows[0].on_hand, next = cur + delta;
      if (next < 0) return { code: 409, error: 'insufficient_stock' };
      await c.query('UPDATE product_stock SET on_hand=$2, updated_at=now(), updated_by=$3 WHERE sku=$1', [req.params.sku, next, req.user.id]);
      const id = (await c.query('INSERT INTO stock_movements(sku,delta,balance_after,reason,order_id,note,created_by) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING id', [req.params.sku, delta, next, b.reason, b.order_id ?? null, b.note ?? null, req.user.id])).rows[0].id;
      await audit(c, req.user.id, 'stock.movement', 'product', req.params.sku, { movement: id }); return { code: 201, body: { id: Number(id), on_hand: next } };
    });
    r.code === 201 ? res.status(201).json(r.body) : fail(res, r.code, r.error);
  }));
  app.patch(`${V}/admin/stock/:sku`, need('procurement:write'), ah(async (req, res) => {
    const b = parse(z.object({ reorder_level: z.number().int().min(0).max(1_000_000) }).strict(), req.body, res); if (!b) return; if (!skuP.safeParse(req.params.sku).success) return fail(res, 404, 'not_found');
    const r = await tx(async c => {
      if (!(await c.query(`SELECT 1 FROM products WHERE sku=$1 AND kind='product'`, [req.params.sku])).rowCount) return 404;
      await c.query('INSERT INTO product_stock(sku,reorder_level,updated_by) VALUES($1,$2,$3) ON CONFLICT (sku) DO UPDATE SET reorder_level=$2, updated_at=now(), updated_by=$3', [req.params.sku, b.reorder_level, req.user.id]);
      await audit(c, req.user.id, 'stock.reorder_level', 'product', req.params.sku, {}); return 200;
    });
    r === 200 ? res.json({ ok: true }) : fail(res, r, 'not_found');
  }));
  app.get(`${V}/admin/stock/:sku/orders`, need('procurement:read'), ah(async (req, res) => {
    if (!skuP.safeParse(req.params.sku).success) return fail(res, 404, 'not_found');
    res.json({ items: (await pool.query(`SELECT o.id,q.number quotation_number,o.status,u.organisation,sum(l.qty)::int qty FROM orders o JOIN quotations q ON q.id=o.quotation_id JOIN quotation_lines l ON l.quotation_id=q.id JOIN users u ON u.id=o.user_id
      WHERE l.sku=$1 AND o.status IN ('pending_payment','confirmed','processing','ready_for_dispatch') AND NOT EXISTS (SELECT 1 FROM stock_movements m WHERE m.order_id=o.id AND m.sku=$1 AND m.reason='issue')
      GROUP BY o.id,q.number,u.organisation ORDER BY o.created_at LIMIT 100`, [req.params.sku])).rows });
  }));
  app.get(`${V}/admin/stock/:sku/movements`, need('procurement:read'), ah(async (req, res) => {
    if (!skuP.safeParse(req.params.sku).success) return fail(res, 404, 'not_found');
    if (!(await pool.query(`SELECT 1 FROM products WHERE sku=$1 AND kind='product'`, [req.params.sku])).rowCount) return fail(res, 404, 'not_found');
    res.json({ items: (await pool.query('SELECT m.id::int id,m.delta,m.balance_after,m.reason,m.order_id,m.note,m.created_at,u.full_name AS by FROM stock_movements m LEFT JOIN users u ON u.id=m.created_by WHERE m.sku=$1 ORDER BY m.id DESC LIMIT 50', [req.params.sku])).rows });
  }));
  // GSTR-1 working papers for one calendar month (India dates), from issued invoices and credit notes only: CSV in the GSTR-1 table layout or a branded PDF summary. Not a filed return.
  app.get(`${V}/admin/reports/gstr1`, need('report:read'), ah(async (req, res) => {
    const q = parse(z.object({ month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/), format: z.enum(['csv', 'pdf']).default('csv') }).strict(), req.query, res); if (!q) return;
    const [y, m] = q.month.split('-').map(Number), from = `${q.month}-01`, to = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
    const [inv, cn, hsnI, hsnC, di, dc] = await Promise.all([
      pool.query(`SELECT i.number, i.issued_on::text d, i.buyer_name, i.buyer_gstin, i.place_of_supply pos, i.total_paise, l.gst_bps, sum(l.taxable_paise)::bigint taxable, sum(l.cgst_paise)::bigint cgst, sum(l.sgst_paise)::bigint sgst, sum(l.igst_paise)::bigint igst FROM invoices i JOIN invoice_lines l ON l.invoice_id=i.id WHERE i.issued_on BETWEEN $1::date AND $2::date GROUP BY i.id, l.gst_bps ORDER BY i.issued_on, i.number, l.gst_bps`, [from, to]),
      pool.query(`SELECT n.number, n.issued_on::text d, n.total_paise, i.number against, i.issued_on::text against_d, i.total_paise against_total_paise, i.buyer_gstin against_gstin, i.buyer_name, i.place_of_supply pos, l.gst_bps, sum(l.taxable_paise)::bigint taxable, sum(l.cgst_paise)::bigint cgst, sum(l.sgst_paise)::bigint sgst, sum(l.igst_paise)::bigint igst FROM credit_notes n JOIN invoices i ON i.id=n.invoice_id JOIN credit_note_lines l ON l.credit_note_id=n.id WHERE n.issued_on BETWEEN $1::date AND $2::date GROUP BY n.id, i.id, l.gst_bps ORDER BY n.issued_on, n.number, l.gst_bps`, [from, to]),
      pool.query(`SELECT 1 sign, l.hsn_sac, l.gst_bps, sum(l.qty)::bigint qty, sum(l.taxable_paise)::bigint taxable, sum(l.cgst_paise)::bigint cgst, sum(l.sgst_paise)::bigint sgst, sum(l.igst_paise)::bigint igst FROM invoices i JOIN invoice_lines l ON l.invoice_id=i.id WHERE i.issued_on BETWEEN $1::date AND $2::date GROUP BY l.hsn_sac, l.gst_bps`, [from, to]),
      pool.query(`SELECT -1 sign, l.hsn_sac, l.gst_bps, sum(l.qty)::bigint qty, sum(l.taxable_paise)::bigint taxable, sum(l.cgst_paise)::bigint cgst, sum(l.sgst_paise)::bigint sgst, sum(l.igst_paise)::bigint igst FROM credit_notes n JOIN credit_note_lines l ON l.credit_note_id=n.id WHERE n.issued_on BETWEEN $1::date AND $2::date GROUP BY l.hsn_sac, l.gst_bps`, [from, to]),
      pool.query(`SELECT count(*)::int count, (array_agg(number ORDER BY issued_on, created_at))[1] first, (array_agg(number ORDER BY issued_on DESC, created_at DESC))[1] last FROM invoices WHERE issued_on BETWEEN $1::date AND $2::date`, [from, to]),
      pool.query(`SELECT count(*)::int count, (array_agg(number ORDER BY issued_on, created_at))[1] first, (array_agg(number ORDER BY issued_on DESC, created_at DESC))[1] last FROM credit_notes WHERE issued_on BETWEEN $1::date AND $2::date`, [from, to]),
    ]);
    const g = buildGstr1({ inv: inv.rows, cn: cn.rows, hsn: [...hsnI.rows, ...hsnC.rows], docs: { invoices: di.rows[0].count ? di.rows[0] : null, credit_notes: dc.rows[0].count ? dc.rows[0] : null } }), o = { from, to, gstin: DOCUMENT_ISSUER.gstin };
    await audit(pool, req.user.id, 'report.export', 'report', null, { month: q.month, format: `gstr1-${q.format}` });
    if (q.format === 'pdf') { res.set({ 'content-type': 'application/pdf', 'content-disposition': `attachment; filename="${downloadFilename('GSTR-1-Summary', [q.month], 'pdf')}"`, 'cache-control': 'no-store' }); return res.send(await gstr1Pdf(g, o)); }
    res.set({ 'content-type': 'text/csv; charset=utf-8', 'content-disposition': `attachment; filename="${downloadFilename('GSTR-1-Working-Papers', [q.month], 'csv')}"`, 'cache-control': 'no-store' }); res.send(gstr1Csv(g, o));
  }));
  // GST sales register: issued invoices and credit notes, one row per document and GST rate, as a CSV for the accountant. Not a filed return.
  app.get(`${V}/admin/reports/gst-register`, need('report:read'), ah(async (req, res) => {
    const q = parse(z.object({ from: ymd.optional(), to: ymd.optional(), detail: z.enum(['document', 'lines']).default('document') }).strict(), req.query, res); if (!q) return;
    const today = (await pool.query(`SELECT ((now() AT TIME ZONE 'Asia/Kolkata')::date)::text d, ((now() AT TIME ZONE 'Asia/Kolkata')::date - 29)::text f`)).rows[0];
    const from = q.from ?? today.f, to = q.to ?? today.d;
    if (from > to) return fail(res, 400, 'bad_range'); if ((Date.parse(to) - Date.parse(from)) / 86400000 > 366) return fail(res, 400, 'range_too_long');
    if (q.detail === 'lines') { // one row per invoice or credit-note line, with HSN/SAC, quantity and rate; the default document view below is unchanged
      const [li, lc] = await Promise.all([
        pool.query(`SELECT i.number, i.issued_on::text d, '' against, i.buyer_name, i.buyer_gstin, i.place_of_supply pos, l.line_no, l.description, l.hsn_sac, l.qty, l.rate_paise, l.gst_bps, l.taxable_paise taxable, l.cgst_paise cgst, l.sgst_paise sgst, l.igst_paise igst FROM invoices i JOIN invoice_lines l ON l.invoice_id=i.id WHERE i.issued_on BETWEEN $1::date AND $2::date ORDER BY i.issued_on, i.number, l.line_no`, [from, to]),
        pool.query(`SELECT n.number, n.issued_on::text d, i.number against, i.buyer_name, i.buyer_gstin, i.place_of_supply pos, l.line_no, l.description, l.hsn_sac, l.qty, l.rate_paise, l.gst_bps, l.taxable_paise taxable, l.cgst_paise cgst, l.sgst_paise sgst, l.igst_paise igst FROM credit_notes n JOIN invoices i ON i.id=n.invoice_id JOIN credit_note_lines l ON l.credit_note_id=n.id WHERE n.issued_on BETWEEN $1::date AND $2::date ORDER BY n.issued_on, n.number, l.line_no`, [from, to]),
      ]);
      const Rl = rupees, sumL = (rows, k) => rows.reduce((t, x) => t + Number(x[k]), 0);
      const rowL = (type, x) => [type, x.number, x.d, x.against, x.buyer_name, x.buyer_gstin || 'Unregistered', x.pos, x.line_no, x.description, x.hsn_sac || '', x.qty, Rl(x.rate_paise), x.gst_bps / 100, Rl(x.taxable), Rl(x.cgst), Rl(x.sgst), Rl(x.igst), Rl(Number(x.taxable) + Number(x.cgst) + Number(x.sgst) + Number(x.igst))];
      const linesOut = [['Sri Ranga Tech Emarket GST sales register (line level)'], ...issuerRows(), ['Period', from, to], ['Issued documents only. One row per document line. Credit notes are shown as their own rows and are not netted. This is not a GST return.'], [],
        ['Type', 'Document no.', 'Date', 'Against invoice', 'Customer', 'Customer GSTIN', 'Place of supply (state code)', 'Line', 'Description', 'HSN/SAC', 'Qty', 'Rate (INR)', 'GST rate %', 'Taxable (INR)', 'CGST (INR)', 'SGST (INR)', 'IGST (INR)', 'Total (INR)'],
        ...li.rows.map(x => rowL('Invoice', x)), ...lc.rows.map(x => rowL('Credit note', x)), [],
        ['Invoices total', '', '', '', '', '', '', '', '', '', '', '', '', Rl(sumL(li.rows, 'taxable')), Rl(sumL(li.rows, 'cgst')), Rl(sumL(li.rows, 'sgst')), Rl(sumL(li.rows, 'igst'))],
        ['Credit notes total', '', '', '', '', '', '', '', '', '', '', '', '', Rl(sumL(lc.rows, 'taxable')), Rl(sumL(lc.rows, 'cgst')), Rl(sumL(lc.rows, 'sgst')), Rl(sumL(lc.rows, 'igst'))]];
      await audit(pool, req.user.id, 'report.export', 'report', null, { from, to, format: 'gst-register-lines' });
      res.set({ 'content-type': 'text/csv; charset=utf-8', 'content-disposition': `attachment; filename="${downloadFilename('GST-Register-Line-Details', [from, 'to', to], 'csv')}"`, 'cache-control': 'no-store' });
      return res.send('\ufeff' + csv(linesOut));
    }
    const [inv, cn] = await Promise.all([
      pool.query(`SELECT i.number, i.issued_on::text d, '' against, i.buyer_name, i.buyer_gstin, i.place_of_supply pos, l.gst_bps, sum(l.taxable_paise)::bigint taxable, sum(l.cgst_paise)::bigint cgst, sum(l.sgst_paise)::bigint sgst, sum(l.igst_paise)::bigint igst FROM invoices i JOIN invoice_lines l ON l.invoice_id=i.id WHERE i.issued_on BETWEEN $1::date AND $2::date GROUP BY i.id, l.gst_bps ORDER BY i.issued_on, i.number, l.gst_bps`, [from, to]),
      pool.query(`SELECT n.number, n.issued_on::text d, i.number against, i.buyer_name, i.buyer_gstin, i.place_of_supply pos, l.gst_bps, sum(l.taxable_paise)::bigint taxable, sum(l.cgst_paise)::bigint cgst, sum(l.sgst_paise)::bigint sgst, sum(l.igst_paise)::bigint igst FROM credit_notes n JOIN invoices i ON i.id=n.invoice_id JOIN credit_note_lines l ON l.credit_note_id=n.id WHERE n.issued_on BETWEEN $1::date AND $2::date GROUP BY n.id, i.id, l.gst_bps ORDER BY n.issued_on, n.number, l.gst_bps`, [from, to]),
    ]);
    const R = rupees, row = (type, x) => [type, x.number, x.d, x.against, x.buyer_name, x.buyer_gstin || 'Unregistered', x.pos, x.gst_bps / 100, R(x.taxable), R(x.cgst), R(x.sgst), R(x.igst), R(Number(x.taxable) + Number(x.cgst) + Number(x.sgst) + Number(x.igst))];
    const sum = (rows, k) => rows.reduce((t, x) => t + Number(x[k]), 0);
    const lines = [['Sri Ranga Tech Emarket GST sales register'], ...issuerRows(), ['Period', from, to], ['Issued documents only. Credit notes are shown as their own rows and are not netted. This is not a GST return.'], [],
      ['Type', 'Document no.', 'Date', 'Against invoice', 'Customer', 'Customer GSTIN', 'Place of supply (state code)', 'GST rate %', 'Taxable (INR)', 'CGST (INR)', 'SGST (INR)', 'IGST (INR)', 'Total (INR)'],
      ...inv.rows.map(x => row('Invoice', x)), ...cn.rows.map(x => row('Credit note', x)), [],
      ['Invoices total', '', '', '', '', '', '', '', R(sum(inv.rows, 'taxable')), R(sum(inv.rows, 'cgst')), R(sum(inv.rows, 'sgst')), R(sum(inv.rows, 'igst'))],
      ['Credit notes total', '', '', '', '', '', '', '', R(sum(cn.rows, 'taxable')), R(sum(cn.rows, 'cgst')), R(sum(cn.rows, 'sgst')), R(sum(cn.rows, 'igst'))]];
    await audit(pool, req.user.id, 'report.export', 'report', null, { from, to, format: 'gst-register' });
    res.set({ 'content-type': 'text/csv; charset=utf-8', 'content-disposition': `attachment; filename="${downloadFilename('GST-Register', [from, 'to', to], 'csv')}"`, 'cache-control': 'no-store' });
    res.send('\ufeff' + csv(lines));
  }));
  // ---------- Warranty and AMC (staff manage; customers read their own) ----------
  const AMC_SERVICES = ['supply', 'installation', 'configuration', 'security', 'support'], AMC_STATUSES = ['active', 'renewal_due', 'renewed', 'lapsed', 'cancelled'];
  const uid = z.string().uuid(), txt = n => z.string().trim().min(1).max(n);
  const addYear = d => { const x = new Date(d + 'T00:00:00Z'); x.setUTCFullYear(x.getUTCFullYear() + 1); return x.toISOString().slice(0, 10); };
  const whoFor = async (c, b) => { // customer from an order and/or an email; both must agree
    let o = null; if (b.order_id) { o = (await c.query('SELECT id,user_id,status FROM orders WHERE id=$1', [b.order_id])).rows[0]; if (!o) return { error: 'unknown_order' }; }
    let u = null; if (b.customer_email) { u = (await c.query(`SELECT id FROM users WHERE lower(email)=lower($1) AND role='customer' AND is_active`, [b.customer_email])).rows[0]; if (!u) return { error: 'unknown_customer' }; }
    if (o && u && o.user_id !== u.id) return { error: 'customer_mismatch' }; const id = o?.user_id ?? u?.id; return id ? { user_id: id, order: o } : { error: 'customer_required' };
  };
  const warrantyZ = { customer_email: z.string().email().max(254).optional(), order_id: uid.optional(), sku: txt(60).optional(), product_name: txt(200), serial_number: txt(120).optional(), purchase_date: ymd.optional(), warranty_start: ymd, warranty_end: ymd, manufacturer_info: txt(1000).optional() };
  const WARR_COLS = ['sku', 'product_name', 'serial_number', 'purchase_date', 'warranty_start', 'warranty_end', 'manufacturer_info'];
  const WARR_STAFF = `SELECT w.id,w.user_id,coalesce(u.organisation,u.email) customer,u.email customer_email,w.order_id,w.sku,w.product_name,w.serial_number,w.purchase_date::text purchase_date,w.warranty_start::text warranty_start,w.warranty_end::text warranty_end,w.manufacturer_info,w.claim_status,w.claim_note,w.claim_description,w.claimed_at,w.updated_at,w.source,(w.source='staff' OR w.verified_at IS NOT NULL) AS verified FROM warranty_records w JOIN users u ON u.id=w.user_id`;
  const expiring = z.object({ expiring_in: z.coerce.number().int().min(0).max(730).optional() }).strict();
  app.get(`${V}/admin/service/warranties`, need('service:read'), ah(async (req, res) => {
    const q = parse(expiring, req.query, res); if (!q) return;
    res.json({ items: (await pool.query(`${WARR_STAFF} ${q.expiring_in == null ? '' : `WHERE w.warranty_end BETWEEN (now() AT TIME ZONE 'Asia/Kolkata')::date AND (now() AT TIME ZONE 'Asia/Kolkata')::date + $1::int`} ORDER BY w.warranty_end, w.id LIMIT 300`, q.expiring_in == null ? [] : [q.expiring_in])).rows });
  }));
  app.post(`${V}/admin/service/warranties`, need('service:write'), ah(async (req, res) => {
    const b = parse(z.object(warrantyZ).strict().refine(v => v.warranty_end >= v.warranty_start, { message: 'bad_dates' }), req.body, res); if (!b) return;
    const r = await tx(async c => {
      const w = await whoFor(c, b); if (w.error) return { code: 400, error: w.error };
      const cols = WARR_COLS.filter(k => b[k] !== undefined);
      const id = (await c.query(`INSERT INTO warranty_records(user_id,order_id,created_by${cols.map(k => ',' + k).join('')}) VALUES($1,$2,$3${cols.map((_, n) => `,$${n + 4}`).join('')}) RETURNING id`, [w.user_id, b.order_id ?? null, req.user.id, ...cols.map(k => b[k])])).rows[0].id;
      await audit(c, req.user.id, 'warranty.create', 'warranty', id); return { code: 201, id };
    });
    r.code === 201 ? res.status(201).json({ id: r.id }) : fail(res, r.code, r.error);
  }));
  app.patch(`${V}/admin/service/warranties/:id`, need('service:write'), ah(async (req, res) => {
    const b = parse(z.object({ product_name: txt(200).optional(), serial_number: txt(120).optional(), purchase_date: ymd.optional(), warranty_start: ymd.optional(), warranty_end: ymd.optional(), manufacturer_info: txt(1000).optional(), claim_status: z.enum(['none', 'claimed', 'in_progress', 'approved', 'rejected', 'resolved']).optional(), claim_note: txt(1000).optional() }).strict().refine(v => Object.keys(v).length > 0, { message: 'empty' }), req.body, res); if (!b) return;
    if (!uid.safeParse(req.params.id).success) return fail(res, 404, 'not_found');
    const r = await tx(async c => {
      const cur = (await c.query('SELECT warranty_start::text s, warranty_end::text e, claim_status cs FROM warranty_records WHERE id=$1 FOR UPDATE', [req.params.id])).rows[0]; if (!cur) return { code: 404, error: 'not_found' };
      if ((b.warranty_end ?? cur.e) < (b.warranty_start ?? cur.s)) return { code: 400, error: 'bad_dates' };
      const cols = Object.keys(b); await c.query(`UPDATE warranty_records SET ${cols.map((k, n) => `${k}=$${n + 2}`).join(',')}, updated_at=now() WHERE id=$1`, [req.params.id, ...cols.map(k => b[k])]);
      await audit(c, req.user.id, 'warranty.update', 'warranty', req.params.id, { fields: cols });
      if (b.claim_status && b.claim_status !== cur.cs) await warrantyClaim(c, req.params.id, b.claim_status, Date.now()); return { code: 200 };
    });
    r.code === 200 ? res.json({ ok: true }) : fail(res, r.code, r.error);
  }));

  const AMC_STAFF = `SELECT a.id,a.number,a.user_id,coalesce(u.organisation,u.email) customer,u.email customer_email,a.order_id,a.plan,a.services,a.start_date::text start_date,a.end_date::text end_date,a.installation_details,a.scope,a.exclusions,a.renewal_status,(SELECT count(*)::int FROM amc_devices d WHERE d.amc_id=a.id) devices,a.updated_at FROM amc_contracts a JOIN users u ON u.id=a.user_id`;
  const amcZ = { customer_email: z.string().email().max(254).optional(), order_id: uid.optional(), plan: z.enum(['free_first_year', 'paid']), services: z.array(z.enum(AMC_SERVICES)).max(5).refine(a => new Set(a).size === a.length, 'duplicate_service'), start_date: ymd, end_date: ymd, installation_details: txt(2000).optional(), scope: txt(2000), exclusions: txt(2000).optional() };
  const deviceZ = z.object({ description: txt(300), sku: txt(60).optional(), serial_number: txt(120).optional(), location: txt(200).optional() }).strict();
  const addDevice = (c, amcId, d) => c.query('INSERT INTO amc_devices(amc_id,description,sku,serial_number,location) VALUES($1,$2,$3,$4,$5)', [amcId, d.description, d.sku ?? null, d.serial_number ?? null, d.location ?? null]);
  app.get(`${V}/admin/service/amc`, need('service:read'), ah(async (req, res) => {
    const q = parse(z.object({ expiring_in: z.coerce.number().int().min(0).max(730).optional(), renewal_status: z.enum(AMC_STATUSES).optional() }).strict(), req.query, res); if (!q) return;
    const w = [], p = []; if (q.expiring_in != null) { p.push(q.expiring_in); w.push(`a.end_date BETWEEN (now() AT TIME ZONE 'Asia/Kolkata')::date AND (now() AT TIME ZONE 'Asia/Kolkata')::date + $${p.length}::int AND a.renewal_status NOT IN ('renewed','cancelled','lapsed')`); } if (q.renewal_status) { p.push(q.renewal_status); w.push(`a.renewal_status=$${p.length}`); }
    res.json({ items: (await pool.query(`${AMC_STAFF} ${w.length ? 'WHERE ' + w.join(' AND ') : ''} ORDER BY a.end_date, a.number LIMIT 300`, p)).rows });
  }));
  app.get(`${V}/admin/service/amc/:id`, need('service:read'), ah(async (req, res) => {
    if (!uid.safeParse(req.params.id).success) return fail(res, 404, 'not_found');
    const a = (await pool.query(`${AMC_STAFF} WHERE a.id=$1`, [req.params.id])).rows[0]; if (!a) return fail(res, 404, 'not_found');
    a.device_list = (await pool.query('SELECT id,sku,description,serial_number,location FROM amc_devices WHERE amc_id=$1 ORDER BY created_at, id', [a.id])).rows;
    a.visits = (await pool.query(`SELECT v.id,v.visit_date::text visit_date,v.status,v.summary,v.internal_note,u.email performed_by FROM amc_visits v LEFT JOIN users u ON u.id=v.performed_by WHERE v.amc_id=$1 ORDER BY v.visit_date, v.created_at`, [a.id])).rows; res.json(a);
  }));
  app.post(`${V}/admin/service/amc`, need('service:write'), ah(async (req, res) => {
    const b = parse(z.object({ ...amcZ, devices: z.array(deviceZ).max(100).optional() }).strict().refine(v => v.end_date > v.start_date, { message: 'bad_dates' }), req.body, res); if (!b) return;
    if (b.plan === 'free_first_year') { // the owner's policy: free only for the end-to-end package, tied to a real order, for at most one year
      if (!b.order_id) return fail(res, 400, 'order_required'); if (!AMC_SERVICES.every(s => b.services.includes(s))) return fail(res, 400, 'not_eligible_for_free_amc'); if (b.end_date > addYear(b.start_date)) return fail(res, 400, 'free_amc_max_one_year');
    }
    const r = await tx(async c => {
      const w = await whoFor(c, b); if (w.error) return { code: 400, error: w.error };
      if (b.plan === 'free_first_year' && w.order.status === 'cancelled') return { code: 409, error: 'order_cancelled' };
      if (b.plan === 'free_first_year' && (await c.query(`SELECT 1 FROM amc_contracts WHERE order_id=$1 AND plan='free_first_year' AND renewal_status<>'cancelled'`, [b.order_id])).rowCount) return { code: 409, error: 'free_amc_already_recorded' };
      const number = `SRTS-AMC-${cy()}-${await nextNo(c, 'amc-cy-' + cy(), 5)}`;
      const id = (await c.query('INSERT INTO amc_contracts(number,user_id,order_id,plan,services,start_date,end_date,installation_details,scope,exclusions,created_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id', [number, w.user_id, b.order_id ?? null, b.plan, b.services, b.start_date, b.end_date, b.installation_details ?? null, b.scope, b.exclusions ?? null, req.user.id])).rows[0].id;
      for (const d of b.devices ?? []) await addDevice(c, id, d);
      await audit(c, req.user.id, 'amc.create', 'amc', id, { number, plan: b.plan }); return { code: 201, id, number };
    });
    r.code === 201 ? res.status(201).json({ id: r.id, number: r.number }) : fail(res, r.code, r.error);
  }));
  app.patch(`${V}/admin/service/amc/:id`, need('service:write'), ah(async (req, res) => {
    const b = parse(z.object({ scope: txt(2000).optional(), exclusions: txt(2000).optional(), installation_details: txt(2000).optional(), renewal_status: z.enum(AMC_STATUSES).optional() }).strict().refine(v => Object.keys(v).length > 0, { message: 'empty' }), req.body, res); if (!b) return;
    if (!uid.safeParse(req.params.id).success) return fail(res, 404, 'not_found');
    const r = await tx(async c => {
      if (!(await c.query('SELECT 1 FROM amc_contracts WHERE id=$1 FOR UPDATE', [req.params.id])).rowCount) return 404; const cols = Object.keys(b);
      await c.query(`UPDATE amc_contracts SET ${cols.map((k, n) => `${k}=$${n + 2}`).join(',')}, updated_at=now() WHERE id=$1`, [req.params.id, ...cols.map(k => b[k])]); await audit(c, req.user.id, 'amc.update', 'amc', req.params.id, { fields: cols }); return 200;
    });
    r === 200 ? res.json({ ok: true }) : fail(res, 404, 'not_found');
  }));
  app.post(`${V}/admin/service/amc/:id/devices`, need('service:write'), ah(async (req, res) => {
    const b = parse(deviceZ, req.body, res); if (!b) return; if (!uid.safeParse(req.params.id).success) return fail(res, 404, 'not_found');
    const r = await tx(async c => { if (!(await c.query('SELECT 1 FROM amc_contracts WHERE id=$1 FOR UPDATE', [req.params.id])).rowCount) return 404; await addDevice(c, req.params.id, b); await audit(c, req.user.id, 'amc.device', 'amc', req.params.id); return 201; });
    r === 201 ? res.status(201).json({ ok: true }) : fail(res, 404, 'not_found');
  }));
  const visitZ = { visit_date: ymd, status: z.enum(['scheduled', 'completed', 'cancelled']).optional(), summary: txt(2000).optional(), internal_note: txt(2000).optional() };
  app.post(`${V}/admin/service/amc/:id/visits`, need('service:write'), ah(async (req, res) => {
    const b = parse(z.object(visitZ).strict(), req.body, res); if (!b) return; if (!uid.safeParse(req.params.id).success) return fail(res, 404, 'not_found');
    const r = await tx(async c => { if (!(await c.query('SELECT 1 FROM amc_contracts WHERE id=$1 FOR UPDATE', [req.params.id])).rowCount) return null; const id = (await c.query('INSERT INTO amc_visits(amc_id,visit_date,status,summary,internal_note,performed_by) VALUES($1,$2,$3,$4,$5,$6) RETURNING id', [req.params.id, b.visit_date, b.status ?? 'scheduled', b.summary ?? null, b.internal_note ?? null, req.user.id])).rows[0].id; await audit(c, req.user.id, 'amc.visit', 'amc', req.params.id, { visit: id }); return id; });
    r ? res.status(201).json({ id: r }) : fail(res, 404, 'not_found');
  }));
  app.patch(`${V}/admin/service/visits/:id`, need('service:write'), ah(async (req, res) => {
    const b = parse(z.object({ ...visitZ, visit_date: ymd.optional() }).strict().refine(v => Object.keys(v).length > 0, { message: 'empty' }), req.body, res); if (!b) return; if (!uid.safeParse(req.params.id).success) return fail(res, 404, 'not_found');
    const r = await tx(async c => { if (!(await c.query('SELECT 1 FROM amc_visits WHERE id=$1 FOR UPDATE', [req.params.id])).rowCount) return 404; const cols = Object.keys(b); await c.query(`UPDATE amc_visits SET ${cols.map((k, n) => `${k}=$${n + 2}`).join(',')}, performed_by=$${cols.length + 2}, updated_at=now() WHERE id=$1`, [req.params.id, ...cols.map(k => b[k]), req.user.id]); await audit(c, req.user.id, 'amc.visit', 'visit', req.params.id, { fields: cols }); return 200; });
    r === 200 ? res.json({ ok: true }) : fail(res, 404, 'not_found');
  }));
  // Customer side: own records only; staff identities, internal notes and claim notes are never selected.
  // A customer raises a warranty claim on their own record: once, while the warranty is running, and only if their role may manage service records.
  // Staff take over from there through the existing claim_status workflow; the customer's text is shown to staff next to the internal note.
  app.post(`${V}/warranties/:id/claim`, auth, ah(async (req, res) => {
    if (!uid.safeParse(req.params.id).success) return fail(res, 404, 'not_found');
    const b = parse(z.object({ description: z.string().trim().min(10).max(1000) }).strict(), req.body, res); if (!b) return;
    if (!(await mayDo(req, 'service:write'))) return fail(res, 403, 'forbidden'); const owners = await scoped(req, 'service:read', false);
    const r = await tx(async c => {
      const w = (await c.query(`SELECT id,product_name,serial_number,claim_status,(warranty_end >= (now() AT TIME ZONE 'Asia/Kolkata')::date) running FROM warranty_records WHERE id=$1 AND user_id = ANY($2::uuid[]) AND org_row_visible(user_id, created_at, $2::uuid[]) FOR UPDATE`, [req.params.id, owners])).rows[0];
      if (!w) return { code: 404, error: 'not_found' }; if (w.claim_status !== 'none') return { code: 409, error: 'claim_exists' }; if (!w.running) return { code: 409, error: 'warranty_expired' };
      await c.query(`UPDATE warranty_records SET claim_status='claimed', claim_description=$2, claimed_at=now(), updated_at=now() WHERE id=$1`, [w.id, b.description]);
      await audit(c, req.user.id, 'warranty.claim_raised', 'warranty', w.id, {});
      await warrantyClaim(c, w.id, 'claimed', Date.now());
      await email(c, config.supportEmail, `Warranty claim raised: ${w.product_name}`, `${req.user.email} raised a warranty claim.\nProduct: ${w.product_name}${w.serial_number ? `\nSerial: ${w.serial_number}` : ''}`, `${config.publicUrl}/admin/`);
      return { code: 200 };
    });
    r.code === 200 ? res.json({ claim_status: 'claimed' }) : fail(res, r.code, r.error);
  }));
  // Photos on a warranty claim: the owner (or a member whose role may manage service records) adds PNG/JPEG evidence once a claim exists; staff read it.
  const claimPhotos = async wid => (await pool.query('SELECT f.id,f.name,f.size_bytes,wf.created_at FROM warranty_claim_files wf JOIN files f ON f.id=wf.file_id WHERE wf.warranty_id=$1 ORDER BY wf.created_at,f.id', [wid])).rows;
  app.get(`${V}/warranties/:id/claim-photos`, auth, ah(async (req, res) => {
    if (!uid.safeParse(req.params.id).success) return fail(res, 404, 'not_found');
    const w = (await pool.query('SELECT claim_status FROM warranty_records WHERE id=$1 AND user_id = ANY($2::uuid[]) AND org_row_visible(user_id, created_at, $2::uuid[])', [req.params.id, await scoped(req, 'service:read', false)])).rows[0]; if (!w) return fail(res, 404, 'not_found');
    res.json({ items: await claimPhotos(req.params.id), can_delete: ['claimed', 'in_progress'].includes(w.claim_status) && await mayDo(req, 'service:write') });
  }));
  app.post(`${V}/warranties/:id/claim-photos`, auth, rawUpload, ah(async (req, res) => {
    if (!uid.safeParse(req.params.id).success) return fail(res, 404, 'not_found');
    if (!(await mayDo(req, 'service:write'))) return fail(res, 403, 'forbidden');
    const w = (await pool.query('SELECT id,claim_status FROM warranty_records WHERE id=$1 AND user_id = ANY($2::uuid[]) AND org_row_visible(user_id, created_at, $2::uuid[])', [req.params.id, await scoped(req, 'service:read', false)])).rows[0]; if (!w) return fail(res, 404, 'not_found');
    if (w.claim_status === 'none') return fail(res, 409, 'no_claim');
    if (Number((await pool.query('SELECT count(*) c FROM warranty_claim_files WHERE warranty_id=$1', [w.id])).rows[0].c) >= 5) return fail(res, 409, 'too_many_photos');
    const f = await ingest(req, res, { kind: 'warranty_claim', allowed: ['png', 'jpeg'], strip: true, ownerId: req.user.id, bind: async (c, id) => { await c.query('INSERT INTO warranty_claim_files(file_id,warranty_id) VALUES($1,$2)', [id, w.id]); await audit(c, req.user.id, 'warranty.claim_photo', 'warranty', w.id, { file: id }); } });
    if (f) res.status(201).json({ id: f.id, name: f.name });
  }));
  app.delete(`${V}/warranties/:id/claim-photos/:fileId`, auth, ah(async (req, res) => {
    if (!uid.safeParse(req.params.id).success || !uid.safeParse(req.params.fileId).success) return fail(res, 404, 'not_found');
    if (!(await mayDo(req, 'service:write'))) return fail(res, 403, 'forbidden');
    const r = await tx(async c => {
      const w = (await c.query('SELECT id,claim_status FROM warranty_records WHERE id=$1 AND user_id = ANY($2::uuid[]) AND org_row_visible(user_id, created_at, $2::uuid[]) FOR UPDATE', [req.params.id, await scoped(req, 'service:read', false)])).rows[0]; if (!w) return 404;
      if (!['claimed', 'in_progress'].includes(w.claim_status)) return 409; // photos are evidence: they stay once the claim is decided
      if (!(await c.query('SELECT 1 FROM warranty_claim_files WHERE file_id=$1 AND warranty_id=$2', [req.params.fileId, w.id])).rowCount) return 404;
      await c.query('DELETE FROM files WHERE id=$1', [req.params.fileId]); await audit(c, req.user.id, 'warranty.claim_photo_delete', 'warranty', w.id, { file: req.params.fileId }); return 200;
    });
    if (r === 200) await deleteFile(req.params.fileId).catch(() => {});
    r === 200 ? res.json({ ok: true }) : fail(res, r, r === 409 ? 'claim_decided' : 'not_found');
  }));
  app.get(`${V}/admin/service/warranties/:id/claim-photos`, need('service:read'), ah(async (req, res) => {
    if (!uid.safeParse(req.params.id).success) return fail(res, 404, 'not_found');
    if (!(await pool.query('SELECT 1 FROM warranty_records WHERE id=$1', [req.params.id])).rowCount) return fail(res, 404, 'not_found');
    res.json({ items: await claimPhotos(req.params.id) });
  }));
  // A customer may reopen a resolved claim while the warranty is still running, with a new description, at most twice. Rejected claims are not reopened here: that is a dispute for staff.
  app.post(`${V}/warranties/:id/reopen`, auth, ah(async (req, res) => {
    if (!uid.safeParse(req.params.id).success) return fail(res, 404, 'not_found');
    const b = parse(z.object({ description: z.string().trim().min(10).max(1000) }).strict(), req.body, res); if (!b) return;
    if (!(await mayDo(req, 'service:write'))) return fail(res, 403, 'forbidden'); const owners = await scoped(req, 'service:read', false);
    const r = await tx(async c => {
      const w = (await c.query(`SELECT id,product_name,serial_number,claim_status,(warranty_end >= (now() AT TIME ZONE 'Asia/Kolkata')::date) running FROM warranty_records WHERE id=$1 AND user_id = ANY($2::uuid[]) AND org_row_visible(user_id, created_at, $2::uuid[]) FOR UPDATE`, [req.params.id, owners])).rows[0];
      if (!w) return { code: 404, error: 'not_found' }; if (w.claim_status !== 'resolved') return { code: 409, error: 'not_resolved' }; if (!w.running) return { code: 409, error: 'warranty_expired' };
      const n = (await c.query(`SELECT count(*)::int n FROM warranty_claim_events WHERE warranty_id=$1 AND from_status='resolved' AND to_status='claimed'`, [w.id])).rows[0].n; if (n >= 2) return { code: 409, error: 'reopen_limit' };
      await c.query(`UPDATE warranty_records SET claim_status='claimed', claim_description=$2, claimed_at=now(), updated_at=now() WHERE id=$1`, [w.id, b.description]);
      await audit(c, req.user.id, 'warranty.claim_reopened', 'warranty', w.id, {});
      await warrantyClaim(c, w.id, 'claimed', Date.now());
      await email(c, config.supportEmail, `Warranty claim reopened: ${w.product_name}`, `${req.user.email} reopened a resolved warranty claim.\nProduct: ${w.product_name}${w.serial_number ? `\nSerial: ${w.serial_number}` : ''}`, `${config.publicUrl}/admin/`);
      return { code: 200 };
    });
    r.code === 200 ? res.json({ claim_status: 'claimed' }) : fail(res, r.code, r.error);
  }));
  app.get(`${V}/warranties`, auth, ah(async (req, res) => res.json({ items: (await pool.query(`SELECT id,sku,product_name,serial_number,purchase_date::text purchase_date,warranty_start::text warranty_start,warranty_end::text warranty_end,manufacturer_info,claim_status,claim_description,claimed_at,source,(source='staff' OR verified_at IS NOT NULL) AS verified,(user_id=$2 AND source='customer' AND verified_at IS NULL AND claim_status='none') AS editable FROM warranty_records WHERE user_id = ANY($1::uuid[]) AND org_row_visible(user_id, created_at, $1::uuid[]) ORDER BY warranty_end, id`, [await scoped(req, 'service:read', false), req.user.id])).rows })));
  // Customer-safe claim timeline: status and time only. The actor, internal note and staff identities are never selected.
  const CLAIM_STEP = { claimed: 'Claim received', in_progress: 'Claim in progress', approved: 'Claim approved', rejected: 'Claim not accepted', resolved: 'Claim resolved' };
  app.get(`${V}/warranties/:id/timeline`, auth, ah(async (req, res) => {
    if (!uid.safeParse(req.params.id).success) return fail(res, 404, 'not_found');
    const own = (await pool.query('SELECT 1 FROM warranty_records WHERE id=$1 AND user_id = ANY($2::uuid[]) AND org_row_visible(user_id, created_at, $2::uuid[])', [req.params.id, await scoped(req, 'service:read', false)])).rows[0]; if (!own) return fail(res, 404, 'not_found');
    const rows = (await pool.query(`SELECT to_status, created_at FROM warranty_claim_events WHERE warranty_id=$1 AND to_status <> 'none' ORDER BY id`, [req.params.id])).rows;
    res.json({ items: rows.map(r => ({ status: r.to_status, label: CLAIM_STEP[r.to_status] || r.to_status, at: r.created_at })) });
  }));
  app.get(`${V}/amc`, auth, ah(async (req, res) => res.json({ items: (await pool.query(`SELECT a.id,a.number,a.plan,a.start_date::text start_date,a.end_date::text end_date,a.renewal_status,(SELECT count(*)::int FROM amc_devices d WHERE d.amc_id=a.id) devices FROM amc_contracts a WHERE a.user_id = ANY($1::uuid[]) AND org_row_visible(a.user_id, a.created_at, $1::uuid[]) ORDER BY a.end_date, a.number`, [await scoped(req, 'service:read', false)])).rows })));
  app.get(`${V}/amc/:id`, auth, ah(async (req, res) => {
    if (!uid.safeParse(req.params.id).success) return fail(res, 404, 'not_found');
    const a = (await pool.query(`SELECT id,number,plan,services,start_date::text start_date,end_date::text end_date,installation_details,scope,exclusions,renewal_status FROM amc_contracts WHERE id=$1 AND user_id = ANY($2::uuid[]) AND org_row_visible(user_id, created_at, $2::uuid[])`, [req.params.id, await scoped(req, 'service:read', false)])).rows[0]; if (!a) return fail(res, 404, 'not_found');
    a.devices = (await pool.query('SELECT description,sku,serial_number,location FROM amc_devices WHERE amc_id=$1 ORDER BY created_at, id', [a.id])).rows;
    a.visits = (await pool.query('SELECT visit_date::text visit_date,status,summary FROM amc_visits WHERE amc_id=$1 ORDER BY visit_date, created_at', [a.id])).rows; res.json(a);
  }));
  // One order with its progress. Customers receive their own order only, with statuses and times; staff also see who changed what and the notes.
  app.get(`${V}/orders/:id`, auth, ah(async (req, res) => {
    if (!z.string().uuid().safeParse(req.params.id).success) return fail(res, 404, 'not_found');
    const staff = can(req.user.role, 'order:read');
    const o = (await pool.query(`SELECT id,status,payment_status,total_paise,created_at,carrier,tracking_number,expected_dispatch_date::text expected_dispatch_date,expected_delivery_date::text expected_delivery_date FROM orders WHERE id=$1 ${staff ? '' : 'AND user_id = ANY($2::uuid[]) AND org_row_visible(user_id, created_at, $2::uuid[])'}`, staff ? [req.params.id] : [req.params.id, await scoped(req, 'order:read')])).rows[0];
    if (!o) return fail(res, 404, 'not_found');
    const h = (await pool.query('SELECT h.to_status,h.created_at,h.note,u.email FROM order_status_history h LEFT JOIN users u ON u.id=h.actor WHERE h.order_id=$1 ORDER BY h.id', [o.id])).rows;
    o.history = [{ status: 'pending_payment', at: o.created_at }, ...h.map(x => staff ? { status: x.to_status, at: x.created_at, by: x.email, note: x.note } : { status: x.to_status, at: x.created_at })];
    if (staff) o.next_statuses = can(req.user.role, 'order:write') ? NEXT[o.status] || [] : [];
    res.json(o);
  }));

  app.get(`${V}/admin/audit`, need('audit:read'), ah(async (req, res) => { const page = listPage(req.query.page, req.query.page_size); if (page === false) return fail(res, 400, 'invalid_page'); res.json(await readList(pool, 'SELECT * FROM audit_log ORDER BY id DESC', [], page, 200)); }));

  // ---------- Admin dashboard data ----------
  const staff = (req, res, next) => !req.user ? fail(res, 401, 'unauthenticated') : req.user.role === 'customer' ? (deny(req), fail(res, 403, 'forbidden')) : next();
  app.get(`${V}/admin/stats`, staff, ah(async (req, res) => {
    const out = (await pool.query(`SELECT
    (SELECT count(*) FROM rfqs WHERE status='submitted') pending_rfqs, (SELECT count(*) FROM quotations WHERE status='draft') draft_quotations, (SELECT count(*) FROM quotations WHERE status='sent') open_quotations,
    (SELECT count(*) FROM outbox WHERE sent_at IS NULL AND attempts>=5) mail_failed, (SELECT count(*) FROM orders WHERE status NOT IN ('delivered','installation_completed','completed','cancelled')) open_orders, (SELECT count(*) FROM orders WHERE payment_status='unpaid' AND status<>'cancelled') unpaid_orders, (SELECT count(*) FROM amc_contracts WHERE renewal_status NOT IN ('renewed','cancelled','lapsed') AND end_date BETWEEN (now() AT TIME ZONE 'Asia/Kolkata')::date AND (now() AT TIME ZONE 'Asia/Kolkata')::date + 30) amc_due_30d,
    (SELECT coalesce(sum(total_paise),0)::bigint FROM invoices) invoiced_paise, (SELECT count(*) FROM invoices i JOIN orders o ON o.id=i.order_id WHERE o.payment_status IN ('paid','partially_refunded','refunded')) invoices_paid, (SELECT count(*) FROM invoices i JOIN orders o ON o.id=i.order_id WHERE o.payment_status NOT IN ('paid','partially_refunded','refunded')) invoices_unpaid, (SELECT count(*) FROM users WHERE role='customer') customers`)).rows[0];
    // Supplier-side figures are internal: only roles that may read procurement receive them.
    if (can(req.user.role, 'procurement:read')) Object.assign(out, (await pool.query(`SELECT count(*) FILTER (WHERE status NOT IN ('received','cancelled'))::int procurement_open,
      count(*) FILTER (WHERE status IN ('pending','po_created','supplier_processing') AND expected_dispatch_date < (now() AT TIME ZONE 'Asia/Kolkata')::date)::int procurement_overdue FROM order_procurement`)).rows[0]);
    if (can(req.user.role, 'procurement:read')) Object.assign(out, (await pool.query(`SELECT count(*)::int stock_low FROM product_stock WHERE reorder_level > 0 AND on_hand <= reorder_level`)).rows[0]);
    if (can(req.user.role, 'ticket:read')) out.tickets_overdue = (await pool.query(`SELECT t.status,t.priority,${SLA_SQL} FROM tickets t WHERE t.status NOT IN ('resolved','closed') AND NOT EXISTS (SELECT 1 FROM ticket_messages m WHERE m.ticket_id=t.id AND m.staff)`)).rows.filter(r => slaOf(r) === 'overdue').length;
    if (can(req.user.role, 'procurement:read')) Object.assign(out, (await pool.query(`SELECT coalesce(sum(amount_paise) FILTER (WHERE paid_on IS NULL),0)::bigint payables_paise, count(*) FILTER (WHERE paid_on IS NULL AND due_date < (now() AT TIME ZONE 'Asia/Kolkata')::date)::int payables_overdue FROM supplier_invoices`)).rows[0]);
    res.json(out);
  }));
  app.get(`${V}/admin/rfqs/:id/quotations`, need('quotation:read'), ah(async (req, res) => { if (!z.string().uuid().safeParse(req.params.id).success) return fail(res, 404, 'not_found'); res.json({ items: (await pool.query('SELECT id,number,revision,status,total_paise,valid_until,created_at,change_note,revision_note,responded_at FROM quotations WHERE rfq_id=$1 ORDER BY revision DESC', [req.params.id])).rows }); }));

  // ---------- Profile ----------
  app.patch(`${V}/me`, auth, ah(async (req, res) => {
    const b = parse(z.object({ full_name: z.string().trim().max(120).optional(), organisation: z.string().trim().min(1).max(200).optional(), phone: z.string().trim().max(20).optional(), gstin: gstinZ.optional(), billing_address: z.string().trim().max(500).optional(), billing_state: z.string().regex(/^\d{2}$/).optional(), billing_pincode: z.string().regex(/^\d{6}$/).optional() }).strict(), req.body, res); if (!b) return;
    await tx(async c => { await c.query('UPDATE users SET full_name=COALESCE($1,full_name),organisation=COALESCE($2,organisation),phone=COALESCE($3,phone),gstin=COALESCE($4,gstin),billing_address=COALESCE($5,billing_address),billing_state=COALESCE($6,billing_state),billing_pincode=COALESCE($7,billing_pincode) WHERE id=$8', [b.full_name ?? null, b.organisation ?? null, b.phone ?? null, b.gstin ?? null, b.billing_address ?? null, b.billing_state ?? null, b.billing_pincode ?? null, req.user.id]); await audit(c, req.user.id, 'profile.update', 'user', req.user.id); });
    res.json({ ok: true });
  }));

  // ---------- Documents: quotation PDF, tax invoice ----------
  // The PDF response overrides the API-wide default-src CSP, which would stop browsers rendering it inline.
  const sendPdf = (res, buf, purpose, reference) => { res.set({ 'Content-Type': 'application/pdf', 'Content-Disposition': `inline; filename="${downloadFilename(purpose, [reference], 'pdf')}"`, 'Cache-Control': 'private, no-store', 'Content-Security-Policy': "frame-ancestors 'none'" }); res.send(buf); };
  const isId = id => z.string().uuid().safeParse(id).success;
  app.get(`${V}/quotations/:id/pdf`, auth, ah(async (req, res) => {
    if (!isId(req.params.id)) return fail(res, 404, 'not_found');
    const q = await quoteFull(req.params.id, can(req.user.role, 'quotation:read') ? null : await scoped(req, 'quotation:read')); if (!q) return fail(res, 404, 'not_found');
    const kinds = new Map((await pool.query('SELECT sku,kind FROM products WHERE sku=ANY($1)', [q.lines.map(l => l.sku).filter(Boolean)])).rows.map(r => [r.sku, r.kind]));
    q.lines = q.lines.map(l => ({ ...l, kind: l.sku ? kinds.get(l.sku) : 'service' }));
    const x = (await pool.query('SELECT r.number ref,r.gstin,r.delivery_location,u.organisation,u.full_name,u.email,u.phone,u.billing_address,c.full_name prep FROM rfqs r JOIN users u ON u.id=r.user_id LEFT JOIN users c ON c.id=$2 WHERE r.id=$1', [q.rfq_id, q.created_by])).rows[0];
    sendPdf(res, await quotationPdf({ q, client: { name: x.organisation || x.email, attention: q.attention || x.full_name, address: x.billing_address || x.delivery_location, phone: x.phone, email: x.email, gstin: x.gstin }, preparedBy: x.prep || QUOTE_ISSUER.preparedBy, ref: x.ref, site: x.delivery_location }), 'Quotation', q.number);
  }));
  const invZ = z.object({ po_no: z.string().max(60).optional(), po_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), transport_mode: z.string().max(60).optional(), despatch_note: z.string().max(300).optional() }).strict();
  app.post(`${V}/admin/orders/:id/invoice`, need('invoice:write'), ah(async (req, res) => {
    const b = parse(invZ, req.body, res); if (!b) return; if (!isId(req.params.id)) return fail(res, 404, 'not_found');
    const r = await tx(c => issueInvoice(c, req.params.id, req.user.id, b));
    r.code === 201 ? res.status(201).json(r.body) : fail(res, r.code, r.error ?? 'not_found');
  }));
  const invFull = async (id, userId) => { const i = (await pool.query(`SELECT * FROM invoices WHERE id=$1 ${userId ? 'AND user_id = ANY($2::uuid[]) AND org_row_visible(user_id, created_at, $2::uuid[])' : ''}`, userId ? [id, userId] : [id])).rows[0]; if (i) i.lines = (await pool.query('SELECT * FROM invoice_lines WHERE invoice_id=$1 ORDER BY line_no', [id])).rows; return i; };
  app.get(`${V}/invoices`, auth, ah(async (req, res) => { const page = listPage(req.query.page, req.query.page_size); if (page === false) return fail(res, 400, 'invalid_page'); res.json(await readList(pool, 'SELECT id,number,issued_on,total_paise FROM invoices WHERE user_id = ANY($1::uuid[]) AND org_row_visible(user_id, created_at, $1::uuid[]) ORDER BY created_at DESC, id DESC', [await scoped(req, 'invoice:read', false)], page, 100)); }));
  app.get(`${V}/invoices/:id`, auth, ah(async (req, res) => { if (!isId(req.params.id)) return fail(res, 404, 'not_found'); const i = await invFull(req.params.id, can(req.user.role, 'invoice:read') ? null : await scoped(req, 'invoice:read', false)); i ? res.json(i) : fail(res, 404, 'not_found'); }));
  app.get(`${V}/invoices/:id/pdf`, auth, ah(async (req, res) => { if (!isId(req.params.id)) return fail(res, 404, 'not_found'); const i = await invFull(req.params.id, can(req.user.role, 'invoice:read') ? null : await scoped(req, 'invoice:read', false)); if (!i) return fail(res, 404, 'not_found'); sendPdf(res, await invoicePdf({ inv: i, lines: i.lines }), 'Tax-Invoice', i.number); }));

  mountSolutionRoutes(app, { auth, need, fail, ah, z, V, pool, tx, audit, cy, rfqReceived, can, rawUpload, ingest });
  mountOrgRoutes(app, { auth, fail, parse, ah, z, V, pool, tx, config, sha256, randomToken, hashPassword, passwordProblem, signupLimit, audit, email });
  mountEmailPrefRoutes(app, { auth, fail, parse, ah, z, V, pool, audit });
  mountInboxRoutes(app, { auth, fail, parse, ah, z, V, pool });
  mountPriceHistoryRoutes(app, { need, fail, parse, ah, z, V, pool });
  mountAssetRoutes(app, { need, fail, parse, ah, z, V, pool, rateLimit, audit, can });
  mountManualPaymentRoutes(app, { auth, need, fail, parse, ah, z, V, pool, tx, audit, can, stepUp, mayDo, scoped, isId, markPaid, issueInvoice, syncRefundStatus, alertOp, ymd });
  mountReceiptRoutes(app, { need, fail, parse, ah, z, V, pool, tx, audit, nextNo, ymd });
  mountReportScheduleRoutes(app, { need, fail, parse, ah, z, V, pool, tx, audit, ymd, config, buildReport });
  app.locals.runReportSchedules = (now = new Date()) => runDueSchedules({ pool, tx, build: buildReport, config, now }); // called by src/server.js on a timer, and by the tests
  mountAssessmentRoutes(app, { auth, fail, parse, ah, z, V, pool, tx, audit, nextNo, cy, config, need, scoped });
  mountSelfServiceRoutes(app, { auth, need, fail, parse, ah, z, V, pool, tx, audit, nextNo, cy, config, ymd });
  mountEnquiryRoutes(app, { fail, parse, ah, z, V, pool, config, rateLimit });
  mountWebsiteEnquiryRoutes(app, { fail, parse, ah, z, pool, rateLimit });
  mountIntegrationRoutes(app, { ia, express, auth, need, fail, parse, ah, z, V, pool, config, sha256, randomToken, STAFF, SID, rateLimit, can, audit, tx });

  app.use((_q, res) => fail(res, 404, 'not_found'));
  app.use((err, req, res, _next) => { // safe errors: log server-side without secrets, never leak internals
    if (err.type === 'entity.parse.failed' || err.type === 'entity.too.large') return fail(res, err.status || 400, err.type === 'entity.too.large' ? 'too_large' : 'invalid_request');
    ia.logger.error('unhandled_error', { path: req.path, error: err.message, request_id: req.ctx?.requestId }); ia.audit.safeRecord({ category: 'application', eventType: 'error.unhandled', severity: 'error', outcome: 'error', errorCode: 'server_error', actorId: req.user?.id ?? null, detail: { path: req.path } }); fail(res, 500, 'server_error');
  });
  return app;
}
