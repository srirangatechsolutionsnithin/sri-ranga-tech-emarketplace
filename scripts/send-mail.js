// Sends queued emails from the outbox. Usage: SMTP_URL=smtps://user:pass@smtp.example.com npm run mail            (loops)
//                                              SMTP_URL=... npm run mail -- --once                                 (single pass)
import { fileURLToPath } from 'node:url';
import nodemailer from 'nodemailer';
import { pool, tx } from '../src/db.js';
import { config } from '../src/config.js';
import { renderEmail } from '../src/mail.js';
import { queueDueNotices } from '../src/notify.js';
const log = o => console.log(JSON.stringify({ level: 'warn', ...o })); // never includes the recipient, the body or any SMTP setting

export async function sendPending(transport, { limit = 20 } = {}) {
  return tx(async c => {
    const { rows } = await c.query('SELECT * FROM outbox WHERE sent_at IS NULL AND attempts < 5 ORDER BY id LIMIT $1 FOR UPDATE SKIP LOCKED', [limit]);
    let sent = 0;
    for (const m of rows) {
      try {
        const { html, text, attachments: inline } = renderEmail(m);
        const attachments = m.attachment_text ? [...(inline || []), { filename: m.attachment_name || 'report.csv', content: Buffer.from(m.attachment_text, 'utf8'), contentType: 'text/csv; charset=utf-8' }] : inline;
        await transport.sendMail({ from: config.mailFrom, to: m.to_email, subject: m.subject, text, html, attachments, ...(m.reply_to ? { replyTo: m.reply_to } : {}) });
        await c.query('UPDATE outbox SET sent_at=now(), attempts=attempts+1 WHERE id=$1', [m.id]); sent++;
      } catch (e) {
        await c.query('UPDATE outbox SET attempts=attempts+1, last_error=$2 WHERE id=$1', [m.id, String(e.message).slice(0, 300)]);
        log({ msg: m.attempts + 1 >= 5 ? 'mail_gave_up' : 'mail_failed', id: String(m.id), attempts: m.attempts + 1, error: String(e.message).slice(0, 120) }); // after 5 attempts it stays in the outbox for staff (Overview shows the count)
      }
    }
    return { sent, failed: rows.length - sent };
  });
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (!process.env.SMTP_URL) { console.error('SMTP_URL is not set, so nothing was sent. Emails stay queued in the outbox table.'); await pool.end(); process.exit(1); }
  const transport = nodemailer.createTransport(process.env.SMTP_URL), once = process.argv.includes('--once');
  do { try { const d = await tx(c => queueDueNotices(c)); if (Object.values(d).some(Boolean)) console.log(JSON.stringify({ level: 'info', msg: 'notices_queued', ...d })); } catch (e) { log({ msg: 'notices_failed', error: String(e.message).slice(0, 120) }); }
    const r = await sendPending(transport); if (r.sent || r.failed) console.log(JSON.stringify({ level: 'info', msg: 'mail', ...r })); if (once) break; await new Promise(r => setTimeout(r, 10_000)); } while (true);
  await pool.end();
}
