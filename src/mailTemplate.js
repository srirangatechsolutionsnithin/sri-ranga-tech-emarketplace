import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
import { INVOICE_ISSUER as I, QUOTE_ISSUER as Q } from './documents/issuer.js';
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// Same look as the quotation and tax invoice: green band with the round logo in a gold ring, gold rule, maroon serif title, "details" rows in cream and white,
// green footer with the issuer's address, GSTIN and contact. Colours are the ones used in src/documents/pdf.js. Inline styles and tables are required for email clients.
const C = { green: '#103D27', gold: '#E9B82F', cream: '#FBF3D5', cream2: '#F5E6A3', maroon: '#6B1409', ink: '#1F2A22', muted: '#6B6B5E', line: '#E2D4A0', paper: '#FFFCF0' };
const LOGO_FILE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'assets', 'logo-email.png');
let logoBuf = null; try { logoBuf = fs.readFileSync(LOGO_FILE); } catch { /* no logo file: the header falls back to the name only */ }
const CID = 'srts-logo@sri-ranga';
// What the message is about, read from its subject, so each kind carries a label like "TAX INVOICE" on the invoice.
export const mailKind = subject => /^we received your request|^your request .* is now:/i.test(subject) ? 'REQUEST UPDATE' : /^(order confirmed|your order has been)/i.test(subject) ? 'ORDER UPDATE' : /^payment received/i.test(subject) ? 'PAYMENT' : /^warranty/i.test(subject) ? 'WARRANTY' : /^amc /i.test(subject) ? 'AMC' : /^your quotation .* (expires soon|has expired)/i.test(subject) ? 'QUOTATION' : /verify/i.test(subject) ? 'ACCOUNT VERIFICATION' : /reset/i.test(subject) ? 'PASSWORD RESET' : /security alert/i.test(subject) ? 'SECURITY ALERT'
  : /ticket|update on|support/i.test(subject) ? 'SUPPORT TICKET' : /quotation/i.test(subject) ? 'QUOTATION' : /invoice|credit note|refund/i.test(subject) ? 'ACCOUNTS' : /erasure|privacy|export/i.test(subject) ? 'PRIVACY REQUEST' : 'NOTIFICATION';
// "Label: value" lines become detail rows (never URLs); every other line is a paragraph.
const KV = /^([A-Za-z][A-Za-z0-9 ]{1,28}):\s+(\S.*)$/;
export const safeLink = l => (typeof l === 'string' && /^https?:\/\/[^\s<>"']+$/.test(l)) ? l : null;
export function renderEmail({ subject, body, link }) {
  const lines = String(body ?? '').split('\n').map(s => s.trim()).filter(Boolean), rows = [], paras = [];
  for (const l of lines) { const m = KV.exec(l); (m && !m[2].startsWith('//')) ? rows.push([m[1], m[2]]) : paras.push(l); }
  const url = safeLink(link), kind = mailKind(String(subject ?? ''));
  const p = paras.map(t => `<p style="margin:0 0 12px;line-height:1.6;font-size:15px">${esc(t)}</p>`).join('');
  const detail = rows.length ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:6px 0 16px;border-collapse:collapse"><tr><td colspan="2" style="background:${C.green};color:${C.cream};font-weight:700;font-size:12px;letter-spacing:1px;padding:6px 10px">DETAILS</td></tr>${rows.map(([k, v], i) => `<tr><td style="width:34%;background:${i % 2 ? '#FFFFFF' : C.cream};border:1px solid ${C.line};color:${C.maroon};font-weight:700;font-size:13px;padding:7px 10px">${esc(k)}</td><td style="background:${i % 2 ? '#FFFFFF' : C.cream};border:1px solid ${C.line};font-size:14px;padding:7px 10px;word-break:break-word">${esc(v)}</td></tr>`).join('')}</table>` : '';
  const btn = url ? `<p style="margin:22px 0 8px"><a href="${esc(url)}" style="background:${C.gold};color:${C.green};text-decoration:none;font-weight:700;padding:12px 26px;border-radius:999px;display:inline-block">${esc(url.includes('/admin/') ? 'Open the admin console' : 'Open my account')}</a></p><p style="font-size:12px;color:${C.muted};word-break:break-all;margin:0">If the button does not work, copy this link:<br>${esc(url)}</p>` : '';
  const logo = logoBuf ? `<td width="64" style="padding:0 12px 0 0"><img src="cid:${CID}" width="52" height="52" alt="Sri Ranga Tech Solutions" style="display:block;width:52px;height:52px;border-radius:50%;border:2px solid ${C.gold};background:${C.cream}"></td>` : '';
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(subject)}</title></head><body style="margin:0;background:${C.cream};font-family:Calibri,Arial,sans-serif;color:${C.ink}">
<div style="display:none;max-height:0;overflow:hidden;opacity:0">${esc(subject)} - ${esc(I.name)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="width:600px;max-width:100%;background:${C.paper};border:1px solid ${C.line};border-radius:14px;overflow:hidden">
<tr><td style="background:${C.green};padding:14px 22px"><table role="presentation" cellpadding="0" cellspacing="0"><tr>${logo}<td><div style="font-family:Georgia,'Times New Roman',serif;font-size:19px;font-weight:700;color:${C.cream}">${esc(I.name)}</div><div style="font-size:10px;letter-spacing:2px;color:${C.gold};margin-top:3px">${esc(Q.sub)}</div></td></tr></table></td></tr>
<tr><td style="background:${C.gold};height:3px;line-height:3px;font-size:0">&nbsp;</td></tr>
<tr><td style="padding:24px 24px 8px"><div style="display:inline-block;background:${C.cream2};color:${C.maroon};font-weight:700;font-size:11px;letter-spacing:1px;padding:4px 10px;border-radius:4px">${esc(kind)}</div>
<h1 style="font-family:Georgia,'Times New Roman',serif;font-size:21px;color:${C.maroon};margin:12px 0 14px">${esc(subject)}</h1>${p}${detail}${btn}</td></tr>
<tr><td style="padding:14px 24px 20px;font-size:12px;color:${C.muted}">This is an automated message from our website. If you did not expect it, you can ignore it, or reply to this email and we will look into it.</td></tr>
<tr><td style="background:${C.gold};height:3px;line-height:3px;font-size:0">&nbsp;</td></tr>
<tr><td style="background:${C.green};color:${C.cream};padding:14px 24px;font-size:12px;line-height:1.7"><span style="font-weight:700">${esc(I.legal)}</span><br>${esc(I.address)}<br>${esc(I.ids)}<br>${esc(I.footer)}</td></tr>
</table></td></tr></table></body></html>`;
  const text = `${I.name}\n${kind}\n\n${subject}\n\n${[...paras, ...rows.map(([k, v]) => `${k}: ${v}`)].join('\n')}${url ? `\n\n${url}` : ''}\n\n--\n${I.legal}\n${I.address}\n${I.ids}\n${I.footer}`;
  return { html, text, attachments: logoBuf ? [{ filename: 'sri-ranga-logo.png', content: logoBuf, cid: CID, contentType: 'image/png', contentDisposition: 'inline' }] : [] };
}
