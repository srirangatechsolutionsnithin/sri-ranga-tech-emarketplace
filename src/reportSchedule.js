import { rupees, csv, reportRows } from './csv.js';
import { can } from './security.js';
import { downloadFilename } from './documents/filename.js';

// Scheduled report emails. A schedule sends the previous COMPLETE calendar period (India time) on the first run boundary after it ends:
//   weekly: Monday 08:00 for the previous Monday-Sunday;  monthly: the 1st for the previous month;  quarterly: 1 Jan/Apr/Jul/Oct;
//   every six months: 1 Jan/1 Jul;  yearly: 1 Jan for the previous calendar year.
// Pure date maths lives here so it can be tested without a database or a clock.
export const FREQ = ['weekly', 'monthly', 'quarterly', 'half_yearly', 'yearly'];
// The standard names an automatic report email can carry (chosen from a list, never typed), so every email keeps the Sri Ranga Tech eMarket brand naming.
export const STANDARD_NAMES = ['Sri Ranga Tech eMarket Management Report', 'Sri Ranga Tech eMarket Sales Report', 'Sri Ranga Tech eMarket Accounts Report', 'Sri Ranga Tech eMarket Operations Report'];
export const FREQ_LABEL = { weekly: 'Weekly', monthly: 'Monthly', quarterly: 'Quarterly', half_yearly: 'Every six months', yearly: 'Yearly' };
const IST_MS = 330 * 60000, SEND_HOUR = 8;
const parts = now => { const t = new Date(now.getTime() + IST_MS); return { y: t.getUTCFullYear(), m: t.getUTCMonth(), d: t.getUTCDate() }; };
const ymd = (y, m, d) => new Date(Date.UTC(y, m, d)).toISOString().slice(0, 10);
const at = (y, m, d) => new Date(Date.UTC(y, m, d, SEND_HOUR) - IST_MS); // 08:00 IST on that India date

// The previous complete calendar period before the India date of `now`.
export function periodFor(freq, now = new Date()) {
  const { y, m, d } = parts(now);
  if (freq === 'weekly') { const dow = (new Date(Date.UTC(y, m, d)).getUTCDay() + 6) % 7; return { from: ymd(y, m, d - dow - 7), to: ymd(y, m, d - dow - 1) }; }
  if (freq === 'monthly') return { from: ymd(y, m - 1, 1), to: ymd(y, m, 0) };
  if (freq === 'quarterly') { const s = Math.floor(m / 3) * 3; return { from: ymd(y, s - 3, 1), to: ymd(y, s, 0) }; }
  if (freq === 'half_yearly') { const s = Math.floor(m / 6) * 6; return { from: ymd(y, s - 6, 1), to: ymd(y, s, 0) }; }
  if (freq === 'yearly') return { from: ymd(y - 1, 0, 1), to: ymd(y, 0, 0) };
  throw new Error('bad_frequency');
}

// The first run boundary strictly after `now`.
export function nextRun(freq, now = new Date()) {
  const { y, m, d } = parts(now), after = c => (c.getTime() > now.getTime() ? c : null);
  if (freq === 'weekly') { const dow = (new Date(Date.UTC(y, m, d)).getUTCDay() + 6) % 7; return after(at(y, m, d - dow)) || at(y, m, d - dow + 7); }
  if (freq === 'monthly') return after(at(y, m, 1)) || at(y, m + 1, 1);
  if (freq === 'quarterly') { const s = Math.floor(m / 3) * 3; return after(at(y, s, 1)) || at(y, s + 3, 1); }
  if (freq === 'half_yearly') { const s = Math.floor(m / 6) * 6; return after(at(y, s, 1)) || at(y, s + 6, 1); }
  if (freq === 'yearly') return after(at(y, 0, 1)) || at(y + 1, 0, 1);
  throw new Error('bad_frequency');
}

// Plain "Label: value" lines (the email template turns them into its details table). Built from the same numbers as the Reports screen,
// for a role with no margin access, so a scheduled email never carries margin or supplier spend whoever receives it.
export function reportMail(r, label, name) {
  const R = p => '₹' + Number(rupees(p)).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const gst = g => Number(g.cgst_paise) + Number(g.sgst_paise) + Number(g.igst_paise);
  const lines = [...(name ? [['Report name', name]] : []), ['Period', `${r.from} to ${r.to}`], ['Orders (not cancelled)', r.sales.orders], ['Order value incl. GST', R(r.sales.total_paise)], ['Paid', R(r.sales.paid_paise)],
    ['RFQs received', r.rfq.received], ['RFQs quoted', r.rfq.quoted], ['RFQs converted to orders', r.rfq.converted],
    ['Unpaid orders (all time)', `${r.outstanding.orders} worth ${R(r.outstanding.total_paise)}`],
    ['Invoices issued', `${r.gst.invoices.documents} (GST ${R(gst(r.gst.invoices))})`], ['Credit notes issued', `${r.gst.credit_notes.documents} (GST ${R(gst(r.gst.credit_notes))})`],
    ...(r.service ? [['AMC renewals due in 60 days', r.service.amc_due_60_days.length]] : []),
    ...r.products.top.slice(0, 3).map((p, i) => [`Top product ${i + 1}`, `${p.name || p.sku} (${p.units} units)`])];
  return `${label} report for the period below. Open the admin console, Reports tab, for the full report and the CSV download.\n` + lines.map(([k, v]) => `${k}: ${v}`).join('\n');
}

const queue = (c, { to, subject, body, link, key, file }) => c.query(`INSERT INTO outbox(to_email,subject,body,link,dedupe_key,attachment_name,attachment_text) VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT (dedupe_key) WHERE dedupe_key IS NOT NULL DO NOTHING`, [to, subject, body, link, key, file?.name ?? null, file?.text ?? null]);

// Queue one report email per recipient. `key` makes a scheduled send idempotent; manual sends pass none and always go out.
export async function sendReport(c, { build, from, to, recipients, label, link, key, attach = false, name = null }) {
  const r = await build(from, to, null); // null role: no margin, no supplier spend
  const subject = `Sri Ranga eMarket ${label.toLowerCase()} report: ${from} to ${to}${name ? ' (' + name + ')' : ''}`, body = reportMail(r, label, name);
  const file = attach ? { name: downloadFilename('Management-Report', [from, 'to', to], 'csv'), text: '\ufeff' + csv(reportRows(r)) } : null; // the same summary rows as the Reports screen's CSV, built for the same no-margin view
  for (const e of recipients) await queue(c, { to: e, subject, body, link, key: key ? `${key}:${e}` : null, file });
  return recipients.length;
}

// Send every schedule that is due. Safe to run from several processes at once (row locks), and each schedule sends at most once per period.
// If the server was down across a boundary, only the most recent complete period is sent, not every one that was missed.
export async function runDueSchedules({ pool, tx, build, config, now = new Date() }) {
  const due = (await pool.query(`SELECT id FROM report_schedules WHERE active AND next_run_at <= $1 ORDER BY next_run_at LIMIT 20`, [now])).rows;
  let sent = 0;
  for (const { id } of due) await tx(async c => {
    const s = (await c.query(`SELECT s.*, u.is_active, u.role FROM report_schedules s JOIN users u ON u.id=s.created_by WHERE s.id=$1 AND s.active AND s.next_run_at <= $2 FOR UPDATE OF s SKIP LOCKED`, [id, now])).rows[0]; if (!s) return;
    const next = nextRun(s.frequency, now);
    if (!s.is_active || !can(s.role, 'report:read')) { await c.query(`UPDATE report_schedules SET active=false, last_status='stopped: the person who created it can no longer see reports' WHERE id=$1`, [id]); return; }
    const { from, to } = periodFor(s.frequency, now);
    try {
      await sendReport(c, { build, from, to, recipients: s.recipients, label: FREQ_LABEL[s.frequency], link: `${config.publicUrl}/admin/`, key: `rpt:${id}:${from}`, attach: s.attach_csv, name: s.name });
      await c.query(`UPDATE report_schedules SET last_run_at=$2, last_period=$3, last_status='sent', next_run_at=$4 WHERE id=$1`, [id, now, `${from} to ${to}`, next]); sent++;
    } catch (e) { await c.query(`UPDATE report_schedules SET last_run_at=$2, last_status=$3, next_run_at=$4 WHERE id=$1`, [id, now, ('failed: ' + (e.message || e)).slice(0, 200), next]); }
  });
  return sent;
}
