// Customer notifications. Everything here only QUEUES a row in the outbox (scripts/send-mail.js delivers it), inside the caller's transaction,
// so an email exists exactly when the change it reports was committed. Rows with a dedupe_key are queued at most once.
// Wording rules: customer-safe labels only; never staff notes, internal claim notes, supplier names, costs or staff addresses.
import { config } from './config.js';

// `cat` marks optional mail: 'progress' (status updates) or 'reminders' (expiry / renewal). A person who switched that category off in their
// email preferences is skipped; mail without a category (receipts, quotations, security, invitations) is always queued.
export const queueMail = (c, { to, subject, body, link = null, key = null, cat = null }) =>
  c.query(`INSERT INTO outbox(to_email,subject,body,link,dedupe_key,inbox) SELECT $1,$2,$3,$4,$5,true
    WHERE NOT EXISTS (SELECT 1 FROM email_preferences p JOIN users u ON u.id=p.user_id WHERE lower(u.email)=lower($1) AND CASE $6::text WHEN 'progress' THEN NOT p.progress WHEN 'reminders' THEN NOT p.reminders ELSE false END)
    ON CONFLICT (dedupe_key) WHERE dedupe_key IS NOT NULL DO NOTHING`, [to, subject, body, link, key, cat]);

// The owner of the record always gets the email, exactly as before. If the owner belongs to an organisation, the other active
// members whose role may see this kind of record get it too (same wording, one queued row each, deduped per person).
import { roleCan } from './orgs.js';
export async function fanMail(c, ownerId, perm, mail, created) { await queueMail(c, mail); await fanExtras(c, ownerId, perm, mail, created); }
// `created` is when the record was made. If the owner kept their earlier records private when joining (org_members.history_before), colleagues are not told about those.
async function fanExtras(c, ownerId, perm, mail, created) {
  if (created && (await c.query('SELECT 1 FROM org_members WHERE user_id=$1 AND history_before IS NOT NULL AND $2::timestamptz < history_before', [ownerId, created])).rowCount) return;
  const rs = (await c.query(`SELECT u.id,u.email,m.role FROM org_members m JOIN users u ON u.id=m.user_id WHERE m.org_id=(SELECT org_id FROM org_members WHERE user_id=$1) AND m.removed_at IS NULL AND u.is_active AND u.email_verified AND u.id<>$1 ORDER BY u.id`, [ownerId])).rows;
  const seen = new Set([String(mail.to).toLowerCase()]);
  for (const r of rs) {
    const e = r.email.toLowerCase(); if (!roleCan(r.role, perm) || seen.has(e)) continue; seen.add(e);
    await queueMail(c, { ...mail, to: r.email, key: mail.key ? `${mail.key}:u:${r.id}` : null });
  }
}

const acct = tab => `${config.publicUrl}/account/#${tab}`;
const inr = p => '₹' + (Number(p) / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const day = d => new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' });
const plain = s => String(s).replace(/_/g, ' ');

// RFQ statuses a customer is told about. 'submitted' has its own receipt; 'quoted' is the quotation email; revision/rejected/converted are the customer's own actions.
export const RFQ_NOTICE = {
  under_review: ['Under review', 'Our team has started reviewing your request.'],
  distributor_price_pending: ['Checking supplier prices', 'We are checking prices with our suppliers.'],
  availability_pending: ['Checking availability', 'We are confirming availability with our suppliers.'],
  quotation_preparation: ['Preparing your quotation', 'We are preparing your quotation.'],
  expired: ['Expired', 'The quotation for this request has expired. Reply or sign in to ask for an updated quotation.'],
  closed: ['Closed', 'This request has been closed. You can send a new request any time.'],
};
export async function rfqReceived(c, rfqId) {
  const r = (await c.query('SELECT r.number,r.created_at,u.email,u.id uid FROM rfqs r JOIN users u ON u.id=r.user_id WHERE r.id=$1', [rfqId])).rows[0]; if (!r) return;
  await fanMail(c, r.uid, 'rfq:read', { to: r.email, subject: `We received your request ${r.number}`, body: `Thank you. We have received your request and our team will review it.\nReference: ${r.number}\nWe will email you when there is an update.`, link: acct('rfqs'), key: `rfq-received:${rfqId}` }, r.created_at);
  await rfqStaffNotice(c, rfqId); // the team's own mailbox hears about it too
}
// Staff-side notice for a new request, to the business mailbox (SUPPORT_EMAIL; the same one that gets new-ticket and warranty-claim notices).
// Queued with a dedupe key so it exists once per request, and NOT as a customer inbox item. Customer-supplied text is plain data in the body.
async function rfqStaffNotice(c, rfqId) {
  if (!config.supportEmail) return;
  const q = (await c.query(`SELECT r.number,r.delivery_location,r.gstin,r.place_of_supply,r.installation,r.notes,u.email,u.organisation,u.phone FROM rfqs r JOIN users u ON u.id=r.user_id WHERE r.id=$1`, [rfqId])).rows[0]; if (!q) return;
  const items = (await c.query(`SELECT i.sku,i.qty,p.name FROM rfq_items i LEFT JOIN products p ON p.sku=i.sku WHERE i.rfq_id=$1 ORDER BY i.sku LIMIT 40`, [rfqId])).rows;
  const one = v => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, 500);
  const lines = [['Reference', q.number], ['Customer', q.email], ['Organisation', q.organisation], ['Phone', q.phone], ['GSTIN', q.gstin], ['Place of supply', q.place_of_supply], ['Delivery', q.delivery_location], ['Installation requested', q.installation ? 'Yes' : 'No'], ['Notes', q.notes],
    ...items.map((i, n) => [`Item ${n + 1}`, `${i.qty} x ${i.name || i.sku} (${i.sku})`])].filter(([, v]) => v).map(([k, v]) => `${k}: ${one(v)}`);
  await c.query(`INSERT INTO outbox(to_email,subject,body,link,dedupe_key) VALUES($1,$2,$3,$4,$5) ON CONFLICT (dedupe_key) WHERE dedupe_key IS NOT NULL DO NOTHING`,
    [config.supportEmail, `New quote request ${q.number} from ${one(q.email).slice(0, 80)}`, `A customer has submitted a new request. Open the admin console to review it.\n${lines.join('\n')}`, `${config.publicUrl}/admin/`, `rfq-staff:${rfqId}`]);
}
export async function rfqStatus(c, rfqId, status, historyId) {
  const n = RFQ_NOTICE[status]; if (!n) return;
  const r = (await c.query('SELECT r.number,r.created_at,u.email,u.id uid FROM rfqs r JOIN users u ON u.id=r.user_id WHERE r.id=$1', [rfqId])).rows[0]; if (!r) return;
  await fanMail(c, r.uid, 'rfq:read', { cat: 'progress', to: r.email, subject: `Your request ${r.number} is now: ${n[0]}`, body: `${n[1]}\nReference: ${r.number}\nStatus: ${n[0]}`, link: acct('rfqs'), key: `rfq-status:${historyId}` }, r.created_at);
}
// Acceptance and order confirmation are one email: the order is created in the same step as the acceptance.
export async function orderConfirmed(c, orderId) {
  const o = (await c.query('SELECT q.number,o.total_paise,o.created_at,u.email,u.id uid FROM orders o JOIN quotations q ON q.id=o.quotation_id JOIN users u ON u.id=o.user_id WHERE o.id=$1', [orderId])).rows[0]; if (!o) return;
  await fanMail(c, o.uid, 'order:read', { to: o.email, subject: `Order confirmed: quotation ${o.number} accepted`, body: `Thank you. You accepted quotation ${o.number} and your order has been created.\nQuotation: ${o.number}\nOrder total: ${inr(o.total_paise)}\nYou can pay online from the Orders tab, or upload your purchase order.`, link: acct('orders'), key: `order-confirmed:${orderId}` }, o.created_at);
}
export async function paymentReceived(c, orderId) {
  const o = (await c.query('SELECT q.number,o.total_paise,o.created_at,u.email,u.id uid FROM orders o JOIN quotations q ON q.id=o.quotation_id JOIN users u ON u.id=o.user_id WHERE o.id=$1', [orderId])).rows[0]; if (!o) return;
  await fanMail(c, o.uid, 'invoice:read', { to: o.email, subject: `Payment received for quotation ${o.number}`, body: `We have received your payment.\nQuotation: ${o.number}\nAmount: ${inr(o.total_paise)}\nYour order is confirmed and our team will process it.`, link: acct('orders'), key: `payment:${orderId}` }, o.created_at);
}
const ORDER_NOTICE = { dispatched: 'Your order has been dispatched', delivered: 'Your order has been delivered' };
export async function orderStatus(c, orderId, status) {
  if (!ORDER_NOTICE[status]) return;
  const o = (await c.query('SELECT q.number,o.created_at,o.carrier,o.tracking_number,o.expected_delivery_date::text edd,u.email,u.id uid FROM orders o JOIN quotations q ON q.id=o.quotation_id JOIN users u ON u.id=o.user_id WHERE o.id=$1', [orderId])).rows[0]; if (!o) return;
  const lines = [`${ORDER_NOTICE[status]}.`, `Quotation: ${o.number}`];
  if (status === 'dispatched') { if (o.carrier) lines.push(`Carrier: ${o.carrier}`); if (o.tracking_number) lines.push(`Tracking number: ${o.tracking_number}`); if (o.edd) lines.push(`Expected delivery: ${day(o.edd)}`); }
  await fanMail(c, o.uid, 'order:read', { cat: 'progress', to: o.email, subject: `${ORDER_NOTICE[status]}: quotation ${o.number}`, body: lines.join('\n'), link: acct('orders'), key: `order-${status}:${orderId}` }, o.created_at);
}
export async function ticketStatus(c, ticketId, status, stamp) {
  if (!['resolved', 'closed'].includes(status)) return;
  const t = (await c.query('SELECT t.number,t.created_at,u.email,u.id uid FROM tickets t JOIN users u ON u.id=t.user_id WHERE t.id=$1', [ticketId])).rows[0]; if (!t) return;
  await fanMail(c, t.uid, 'ticket:read', { cat: 'progress', to: t.email, subject: `Your support request ${t.number} is ${status}`, body: `Your support request has been marked ${status}.\nReference: ${t.number}\nIf the problem continues, reply from the Support tab and we will reopen it.`, link: acct('support'), key: `ticket-${status}:${ticketId}:${stamp}` }, t.created_at);
}
const CLAIM_NOTICE = { claimed: 'Claim received', in_progress: 'Claim in progress', approved: 'Claim approved', rejected: 'Claim not accepted', resolved: 'Claim resolved' };
export async function warrantyClaim(c, warrantyId, status, stamp) {
  if (!CLAIM_NOTICE[status]) return;
  const w = (await c.query('SELECT w.product_name,w.created_at,u.email,u.id uid FROM warranty_records w JOIN users u ON u.id=w.user_id WHERE w.id=$1', [warrantyId])).rows[0]; if (!w) return; // the internal claim note is never included
  await fanMail(c, w.uid, 'service:read', { cat: 'progress', to: w.email, subject: `Warranty update: ${w.product_name}`, body: `There is an update on your warranty claim.\nProduct: ${w.product_name}\nStatus: ${CLAIM_NOTICE[status]}`, link: acct('service'), key: `warranty-claim:${warrantyId}:${status}:${stamp}` }, w.created_at);
}

// Time-based notices. Safe to run as often as you like: each window is queued once per record (dedupe_key).
export async function queueDueNotices(c) {
  const made = { quotation_expiring: 0, quotation_expired: 0, amc: 0, warranty: 0 };
  const add = async ({ uid, perm, ...m }, k) => { const r = await queueMail(c, m); made[k] += r.rowCount; if (r.rowCount) await fanExtras(c, uid, perm, m); }; // only when the owner's row was newly queued, so a re-run never mails colleagues twice
  for (const q of (await c.query(`SELECT q.id,q.number,q.valid_until::text vu,(q.valid_until - (now() AT TIME ZONE 'Asia/Kolkata')::date) days,u.email,u.id uid FROM quotations q JOIN rfqs r ON r.id=q.rfq_id JOIN users u ON u.id=r.user_id WHERE q.status='sent' AND q.valid_until <= (now() AT TIME ZONE 'Asia/Kolkata')::date + 3`)).rows) {
    if (q.days < 0) await add({ cat: 'reminders', uid: q.uid, perm: 'quotation:read', to: q.email, subject: `Your quotation ${q.number} has expired`, body: `Your quotation expired on ${day(q.vu)}, so it can no longer be accepted.\nQuotation: ${q.number}\nTell us if you would like an updated quotation.`, link: acct('quotes'), key: `quote-expired:${q.id}` }, 'quotation_expired');
    else await add({ cat: 'reminders', uid: q.uid, perm: 'quotation:read', to: q.email, subject: `Your quotation ${q.number} expires soon`, body: `Your quotation is valid until ${day(q.vu)}. Please accept it before then, or ask us for changes.\nQuotation: ${q.number}\nValid until: ${day(q.vu)}`, link: acct('quotes'), key: `quote-expiring:${q.id}` }, 'quotation_expiring');
  }
  for (const a of (await c.query(`SELECT a.id,a.number,a.plan,a.end_date::text ed,(a.end_date - (now() AT TIME ZONE 'Asia/Kolkata')::date) days,u.email,u.id uid FROM amc_contracts a JOIN users u ON u.id=a.user_id WHERE a.renewal_status IN ('active','renewal_due') AND a.end_date >= (now() AT TIME ZONE 'Asia/Kolkata')::date AND a.end_date <= (now() AT TIME ZONE 'Asia/Kolkata')::date + 60`)).rows) {
    const win = a.days <= 30 ? 30 : 60; // one reminder per window; a contract recorded with less than 30 days left only gets the 30-day one
    await add({ cat: 'reminders', uid: a.uid, perm: 'service:read', to: a.email, subject: `AMC ${a.number} ends on ${day(a.ed)}`, body: `Your ${a.plan === 'free_first_year' ? 'free first-year ' : ''}AMC ends on ${day(a.ed)}.\nContract: ${a.number}\nEnds: ${day(a.ed)}\nContact us if you would like to continue cover after that date.`, link: acct('service'), key: `amc-${win}:${a.id}` }, 'amc');
  }
  for (const w of (await c.query(`SELECT w.id,w.product_name,w.warranty_end::text we,u.email,u.id uid FROM warranty_records w JOIN users u ON u.id=w.user_id WHERE w.warranty_end >= (now() AT TIME ZONE 'Asia/Kolkata')::date AND w.warranty_end <= (now() AT TIME ZONE 'Asia/Kolkata')::date + 30`)).rows)
    await add({ cat: 'reminders', uid: w.uid, perm: 'service:read', to: w.email, subject: `Warranty ends soon: ${w.product_name}`, body: `The warranty on this product ends on ${day(w.we)}.\nProduct: ${w.product_name}\nWarranty ends: ${day(w.we)}\nRaise any issue before then so it can be recorded.`, link: acct('service'), key: `warranty-30:${w.id}` }, 'warranty');
  return made;
}

// ---- Manual payments (UPI / bank transfer) and manual refunds ----
const mpRow = async (c, id) => (await c.query('SELECT m.*,o.total_paise,q.number,u.email,u.id uid FROM manual_payments m JOIN orders o ON o.id=m.order_id JOIN quotations q ON q.id=o.quotation_id JOIN users u ON u.id=m.user_id WHERE m.id=$1', [id])).rows[0];
export async function manualPaymentSubmitted(c, id) {
  const m = await mpRow(c, id); if (!m) return;
  await fanMail(c, m.uid, 'invoice:read', { to: m.email, subject: `We received your payment details for quotation ${m.number}`, body: `Thank you. We have your payment details and our team will check them against our bank account.\nQuotation: ${m.number}\nAmount: ${inr(m.amount_paise)}\nReference you gave: ${m.reference}\nWe will email you as soon as the payment is confirmed (usually within one working day).`, link: acct('orders'), key: `manualpay-submitted:${id}` });
  if (config.supportEmail) await c.query('INSERT INTO outbox(to_email,subject,body,link) VALUES($1,$2,$3,$4)', [config.supportEmail, `Payment to verify: ${m.number} ${inr(m.amount_paise)}`, `A customer says they have paid by ${plain(m.method)}.\nQuotation: ${m.number}\nAmount: ${inr(m.amount_paise)}\nReference (UTR): ${m.reference}\nPaid on: ${day(m.paid_on)}\nCheck it against the bank statement, then approve or reject it in the admin console (Payments).`, `${config.publicUrl}/admin/#payments`]);
}
export async function manualPaymentRejected(c, id) {
  const m = await mpRow(c, id); if (!m) return;
  await fanMail(c, m.uid, 'invoice:read', { to: m.email, subject: `We could not confirm your payment for quotation ${m.number}`, body: `We could not match your payment to our bank account.\nQuotation: ${m.number}\nReference you gave: ${m.reference}\nReason: ${m.review_note || 'not given'}\nPlease check the reference and submit it again from the Orders tab, or contact us if you need help. Nothing is lost: your order is still waiting for payment.`, link: acct('orders'), key: `manualpay-rejected:${id}` });
}
export async function refundRecorded(c, refundId) {
  const r = (await c.query('SELECT f.*,q.number,u.email,u.id uid FROM refunds f JOIN orders o ON o.id=f.order_id JOIN quotations q ON q.id=o.quotation_id JOIN users u ON u.id=o.user_id WHERE f.id=$1', [refundId])).rows[0]; if (!r) return;
  await fanMail(c, r.uid, 'invoice:read', { to: r.email, subject: `Refund sent for quotation ${r.number}`, body: `We have sent your refund.\nQuotation: ${r.number}\nAmount: ${inr(r.amount_paise)}\nSent by: ${plain(r.method || 'bank transfer')}${r.paid_on ? ' on ' + day(r.paid_on) : ''}\nBank reference: ${r.reference || '-'}\nIt can take 1 to 3 working days to show in your account.`, link: acct('invoices'), key: `refund-sent:${refundId}` });
}
