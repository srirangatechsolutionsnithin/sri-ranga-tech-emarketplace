// Manual payments: UPI QR and bank transfer instead of a payment gateway.
// Flow: staff (super admin) enter the receiving details once; the customer opens an order, scans the QR (amount pre-filled) or uses the bank details, pays in their own bank app,
// then submits the bank reference (UTR). Finance matches it with the bank statement and approves (the order becomes paid, optionally the invoice is issued) or rejects with a reason.
// Refunds work the other way round: a credit note is issued, finance sends the money from the bank and records the reference here.
// No card or bank login is ever entered on this site. Every state change is audited; approvals and refunds ask for the password again (step-up).
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
import { listPage, readList } from '../listPagination.js';
import { qrSvg } from '../qr.js';
import { manualPaymentSubmitted, manualPaymentRejected, refundRecorded } from '../notify.js';

const UPI = /^[A-Za-z0-9._-]{2,64}@[A-Za-z][A-Za-z0-9.-]{1,31}$/, IFSC = /^[A-Z]{4}0[A-Z0-9]{6}$/, ACC = /^[0-9]{6,20}$/, REF = /^[A-Za-z0-9-]{6,40}$/;
const FIELDS = ['payee_name', 'upi_id', 'account_holder', 'bank_name', 'account_number', 'account_type', 'ifsc', 'branch', 'instructions'];
const QR_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'assets', 'payments'), qrCache = new Map();
// The business's own UPI QR (a PNG in assets/payments/), shown to the customer as a data URI so it needs no public URL. Null if missing.
const qrImage = name => { if (!name || !/^[a-z0-9._-]+\.png$/.test(name)) return null; if (!qrCache.has(name)) { try { qrCache.set(name, 'data:image/png;base64,' + fs.readFileSync(path.join(QR_DIR, name)).toString('base64')); } catch { qrCache.set(name, null); } } return qrCache.get(name); };
export const getSettings = async db => (await db.query('SELECT payee_name,upi_id,account_holder,bank_name,account_number,account_type,ifsc,branch,qr_image,instructions FROM payment_settings WHERE id')).rows[0] || {};
export const manualEnabled = s => !!(s && (s.upi_id || s.qr_image || (s.account_number && s.ifsc)));
export const upiUri = (s, amountPaise, ref) => `upi://pay?pa=${encodeURIComponent(s.upi_id)}&pn=${encodeURIComponent(s.payee_name || s.account_holder || 'Sri Ranga Tech Solutions')}&am=${(amountPaise / 100).toFixed(2)}&cu=INR&tn=${encodeURIComponent(ref)}`;
const istToday = () => new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10);

export function mountManualPaymentRoutes(app, { auth, need, fail, parse, ah, z, V, pool, tx, audit, can, stepUp, mayDo, scoped, isId, markPaid, issueInvoice, syncRefundStatus, alertOp, ymd }) {
  const ownOrder = async (id, ids) => (await pool.query('SELECT * FROM orders WHERE id=$1 AND user_id = ANY($2::uuid[]) AND org_row_visible(user_id, created_at, $2::uuid[])', [id, ids])).rows[0];
  const ref = o => 'Order ' + o.id.slice(0, 8);

  // ---------- customer ----------
  app.get(`${V}/orders/:id/pay/manual`, auth, ah(async (req, res) => {
    if (!isId(req.params.id)) return fail(res, 404, 'not_found'); if (!(await mayDo(req, 'order:pay'))) return fail(res, 403, 'forbidden');
    const o = await ownOrder(req.params.id, await scoped(req, 'order:read')); if (!o) return fail(res, 404, 'not_found');
    const s = await getSettings(pool); if (!manualEnabled(s)) return fail(res, 503, 'payments_not_configured');
    if (o.payment_status !== 'unpaid' || o.status !== 'pending_payment') return fail(res, 409, 'not_payable');
    const uri = s.upi_id ? upiUri(s, o.total_paise, ref(o)) : null;
    const subs = (await pool.query('SELECT id,method,reference,paid_on::text paid_on,status,review_note,created_at FROM manual_payments WHERE order_id=$1 ORDER BY created_at DESC LIMIT 10', [o.id])).rows;
    res.json({ amount_paise: o.total_paise, order_ref: ref(o), payee_name: s.payee_name || s.account_holder || null, upi_id: s.upi_id || null, upi_uri: uri, qr_image: qrImage(s.qr_image), qr_svg: !qrImage(s.qr_image) && uri ? qrSvg(uri) : null,
      bank: s.account_number ? { account_holder: s.account_holder || s.payee_name || null, account_type: s.account_type || null, bank_name: s.bank_name || null, account_number: s.account_number, ifsc: s.ifsc || null, branch: s.branch || null } : null, instructions: s.instructions || null, submissions: subs });
  }));
  const submitZ = z.object({ method: z.enum(['upi', 'bank_transfer']), reference: z.string().trim().regex(REF, 'letters, digits and dashes only, 6 to 40 characters'), paid_on: ymd, note: z.string().trim().max(300).optional() }).strict();
  app.post(`${V}/orders/:id/pay/manual`, auth, ah(async (req, res) => {
    const b = parse(submitZ, req.body, res); if (!b) return; if (!isId(req.params.id)) return fail(res, 404, 'not_found');
    if (!(await mayDo(req, 'order:pay'))) return fail(res, 403, 'forbidden'); const o = await ownOrder(req.params.id, await scoped(req, 'order:read')); if (!o) return fail(res, 404, 'not_found');
    if (!manualEnabled(await getSettings(pool))) return fail(res, 503, 'payments_not_configured');
    if (b.paid_on > istToday()) return fail(res, 400, 'invalid_request', ['paid_on: cannot be in the future']);
    if (b.paid_on < new Date(o.created_at.getTime() + 330 * 60_000 - 86_400_000).toISOString().slice(0, 10)) return fail(res, 400, 'invalid_request', ['paid_on: is before the order was placed']);
    let r; try {
      r = await tx(async c => {
        const ord = (await c.query('SELECT * FROM orders WHERE id=$1 FOR UPDATE', [o.id])).rows[0];
        if (ord.payment_status !== 'unpaid' || ord.status !== 'pending_payment') return { code: 409, error: 'not_payable' };
        if ((await c.query(`SELECT 1 FROM manual_payments WHERE order_id=$1 AND status='submitted'`, [o.id])).rowCount) return { code: 409, error: 'already_submitted' };
        const id = (await c.query('INSERT INTO manual_payments(order_id,user_id,method,reference,amount_paise,paid_on,payer_note) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING id', [o.id, req.user.id, b.method, b.reference, ord.total_paise, b.paid_on, b.note ?? null])).rows[0].id;
        await audit(c, req.user.id, 'manual_payment.submit', 'order', o.id, { id, method: b.method, amount: ord.total_paise }); await manualPaymentSubmitted(c, id); return { code: 201, id };
      });
    } catch (e) { if (e.code === '23505') return fail(res, 409, 'reference_in_use'); throw e; }
    r.code === 201 ? res.status(201).json({ id: r.id, status: 'submitted' }) : fail(res, r.code, r.error);
  }));

  // ---------- staff: receiving details ----------
  app.get(`${V}/admin/payment-settings`, need('payment:read'), ah(async (_q, res) => res.json({ ...(await getSettings(pool)), qr_image: undefined, has_qr_image: !!qrImage((await getSettings(pool)).qr_image), can_edit: true })));
  const setZ = z.object({ payee_name: z.string().trim().min(2).max(120), upi_id: z.string().trim().regex(UPI, 'a UPI ID such as name@bank').or(z.literal('')), account_holder: z.string().trim().max(120).or(z.literal('')), bank_name: z.string().trim().max(120).or(z.literal('')),
    account_number: z.string().trim().regex(ACC, '6 to 20 digits').or(z.literal('')), account_type: z.string().trim().max(60).or(z.literal('')).optional(), ifsc: z.string().trim().toUpperCase().regex(IFSC, 'an 11-character IFSC such as SBIN0001234').or(z.literal('')), branch: z.string().trim().max(120).or(z.literal('')), instructions: z.string().trim().max(600).or(z.literal('')) }).strict()
    .refine(x => x.upi_id || (x.account_number && x.ifsc), { message: 'enter a UPI ID, or an account number with its IFSC', path: ['upi_id'] });
  app.put(`${V}/admin/payment-settings`, need('payment:settings'), stepUp, ah(async (req, res) => {
    const b = parse(setZ, req.body, res); if (!b) return;
    await tx(async c => { await c.query(`UPDATE payment_settings SET ${FIELDS.map((f, i) => `${f}=NULLIF($${i + 2},'')`).join(',')}, updated_by=$1, updated_at=now() WHERE id`, [req.user.id, ...FIELDS.map(f => b[f] ?? '')]); await audit(c, req.user.id, 'payment_settings.update', 'payment_settings', null, { upi: !!b.upi_id, bank: !!b.account_number }); });
    alertOp('payment_settings_changed', `by user ${req.user.id}`); res.json({ saved: true });
  }));

  // ---------- staff: verify ----------
  const LIST = `SELECT m.id,m.order_id,m.method,m.reference,m.amount_paise,m.paid_on::text paid_on,m.payer_note,m.status,m.review_note,m.reviewed_at,m.created_at,o.total_paise,o.payment_status,q.number quotation_number,u.email,u.organisation,i.id invoice_id,i.number invoice_number,rv.email reviewer
    FROM manual_payments m JOIN orders o ON o.id=m.order_id JOIN quotations q ON q.id=o.quotation_id JOIN users u ON u.id=m.user_id LEFT JOIN invoices i ON i.order_id=o.id LEFT JOIN users rv ON rv.id=m.reviewed_by`;
  app.get(`${V}/admin/payments`, need('payment:read'), ah(async (req, res) => {
    const st = ['submitted', 'approved', 'rejected', 'all'].includes(req.query.status) ? req.query.status : 'submitted';
    const page = listPage(req.query.page, req.query.page_size); if (page === false) return fail(res, 400, 'invalid_page');
    const listing = await readList(pool, `${LIST} WHERE ($1='all' OR m.status=$1) ORDER BY (m.status='submitted') DESC, m.created_at DESC, m.id DESC`, [st], page, 200);
    const open = Number((await pool.query(`SELECT count(*) n FROM manual_payments WHERE status='submitted'`)).rows[0].n);
    res.json({ ...listing, open, configured: manualEnabled(await getSettings(pool)) });
  }));
  const apZ = z.object({ amount_paise: z.number().int().min(1).max(100_000_000_000), issue_invoice: z.boolean().optional(), note: z.string().trim().max(300).optional() }).strict();
  app.post(`${V}/admin/payments/:id/approve`, need('payment:verify'), stepUp, ah(async (req, res) => {
    const b = parse(apZ, req.body, res); if (!b) return; if (!isId(req.params.id)) return fail(res, 404, 'not_found');
    if (b.issue_invoice && !can(req.user.role, 'invoice:write')) return fail(res, 403, 'forbidden');
    const r = await tx(async c => {
      const m = (await c.query('SELECT * FROM manual_payments WHERE id=$1 FOR UPDATE', [req.params.id])).rows[0]; if (!m) return { code: 404 };
      if (m.status !== 'submitted') return { code: 409, error: 'already_reviewed' };
      const o = (await c.query('SELECT * FROM orders WHERE id=$1 FOR UPDATE', [m.order_id])).rows[0];
      if (o.status === 'cancelled') return { code: 409, error: 'order_cancelled' }; if (o.payment_status !== 'unpaid') return { code: 409, error: 'already_paid' };
      if (Number(o.total_paise) !== b.amount_paise) return { code: 409, error: 'amount_mismatch' }; // received amount must equal the order total; otherwise reject and ask the customer
      const out = await markPaid(c, { orderId: o.id, paymentId: 'manual:' + m.reference.toUpperCase(), amount: b.amount_paise, provider: 'upi_bank' }); if (out !== 'paid') return { code: 409, error: 'amount_mismatch' };
      await c.query(`UPDATE manual_payments SET status='approved',reviewed_by=$2,reviewed_at=now(),review_note=$3 WHERE id=$1`, [m.id, req.user.id, b.note ?? null]);
      await audit(c, req.user.id, 'manual_payment.approve', 'order', o.id, { id: m.id, amount: b.amount_paise, reference: m.reference });
      let invoice = null; if (b.issue_invoice) { const inv = await issueInvoice(c, o.id, req.user.id, {}); if (inv.code === 201) invoice = inv.body; else if (inv.error !== 'already_invoiced') return { code: inv.code, error: inv.error }; }
      return { code: 200, body: { approved: true, invoice } };
    });
    r.code === 200 ? res.json(r.body) : fail(res, r.code, r.error ?? 'not_found');
  }));
  const rjZ = z.object({ reason: z.string().trim().min(3).max(300) }).strict();
  app.post(`${V}/admin/payments/:id/reject`, need('payment:verify'), ah(async (req, res) => {
    const b = parse(rjZ, req.body, res); if (!b) return; if (!isId(req.params.id)) return fail(res, 404, 'not_found');
    const r = await tx(async c => {
      const m = (await c.query('SELECT * FROM manual_payments WHERE id=$1 FOR UPDATE', [req.params.id])).rows[0]; if (!m) return { code: 404 }; if (m.status !== 'submitted') return { code: 409, error: 'already_reviewed' };
      await c.query(`UPDATE manual_payments SET status='rejected',reviewed_by=$2,reviewed_at=now(),review_note=$3 WHERE id=$1`, [m.id, req.user.id, b.reason]);
      await audit(c, req.user.id, 'manual_payment.reject', 'order', m.order_id, { id: m.id }); await manualPaymentRejected(c, m.id); return { code: 200 };
    });
    r.code === 200 ? res.json({ rejected: true }) : fail(res, r.code, r.error ?? 'not_found');
  }));

  // ---------- staff: record a refund that was sent from the bank ----------
  const rfZ = z.object({ method: z.enum(['upi', 'bank_transfer']), reference: z.string().trim().regex(REF, 'letters, digits and dashes only, 6 to 40 characters'), paid_on: ymd, note: z.string().trim().max(300).optional() }).strict();
  app.post(`${V}/admin/refunds/:id/complete`, need('refund:write'), stepUp, ah(async (req, res) => {
    const b = parse(rfZ, req.body, res); if (!b) return; if (!isId(req.params.id)) return fail(res, 404, 'not_found'); if (b.paid_on > istToday()) return fail(res, 400, 'invalid_request', ['paid_on: cannot be in the future']);
    let r; try {
      r = await tx(async c => {
        const f = (await c.query('SELECT * FROM refunds WHERE id=$1 FOR UPDATE', [req.params.id])).rows[0]; if (!f) return { code: 404 };
        if (f.provider === 'razorpay') return { code: 409, error: 'gateway_refund' }; if (f.status !== 'pending') return { code: 409, error: 'not_pending' };
        await c.query(`UPDATE refunds SET status='processed',gateway_refund_id=$2,method=$3,reference=$4,paid_on=$5,note=$6,last_error=NULL,updated_at=now() WHERE id=$1`, [f.id, 'manual:' + b.reference.toUpperCase(), b.method, b.reference, b.paid_on, b.note ?? null]);
        await syncRefundStatus(c, f.order_id); await audit(c, req.user.id, 'refund.complete', 'refund', f.id, { amount: f.amount_paise, reference: b.reference }); await refundRecorded(c, f.id); return { code: 200 };
      });
    } catch (e) { if (e.code === '23505') return fail(res, 409, 'reference_in_use'); throw e; }
    r.code === 200 ? res.json({ status: 'processed' }) : fail(res, r.code, r.error ?? 'not_found');
  }));
  app.post(`${V}/admin/refunds/:id/cancel`, need('refund:write'), stepUp, ah(async (req, res) => {
    if (!isId(req.params.id)) return fail(res, 404, 'not_found');
    const r = await tx(async c => {
      const f = (await c.query('SELECT * FROM refunds WHERE id=$1 FOR UPDATE', [req.params.id])).rows[0]; if (!f) return { code: 404 }; if (f.provider === 'razorpay' || f.status !== 'pending') return { code: 409, error: 'not_pending' };
      await c.query(`UPDATE refunds SET status='failed',last_error='cancelled by staff',updated_at=now() WHERE id=$1`, [f.id]); await syncRefundStatus(c, f.order_id); await audit(c, req.user.id, 'refund.cancel', 'refund', f.id, null); return { code: 200 };
    });
    r.code === 200 ? res.json({ status: 'cancelled' }) : fail(res, r.code, r.error ?? 'not_found');
  }));
}
