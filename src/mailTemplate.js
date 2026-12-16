import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
import { INVOICE_ISSUER as I, QUOTE_ISSUER as Q } from './documents/issuer.js';
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// Look and feel follow the owner's email template (full-width green header with the logo, tagline and gold rule, maroon Georgia section headings with a gold underline,
// cream/white "details" table, "next step" box, green footer with the product banner, address and contact). Inline styles and tables are required for email clients.
// Images go as inline (cid) attachments because Gmail and Outlook drop data: URIs.
const C = { green: '#103B26', gold: '#F0B429', cream: '#FBF3D5', label: '#FAF1D6', edge: '#E8C84A', box: '#F7E6A2', maroon: '#6B1A0A', ink: '#2B2B2B', muted: '#6B6B5E' };
// Google Sans (open source, on Google Fonts) loads in mail apps that allow web fonts (Apple Mail, iOS Mail, Samsung Mail, Thunderbird); Gmail and Outlook ignore web fonts and use the next font in the list.
const F = "'Google Sans','Product Sans',Arial,Helvetica,sans-serif", FONT_URL = 'https://fonts.googleapis.com/css2?family=Google+Sans:ital,wght@0,400;0,500;0,700;1,400&display=swap';
const ASSETS = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'assets');
const load = f => { try { return fs.readFileSync(path.join(ASSETS, f)); } catch { return null; } }; // a missing image only drops that picture; the email still goes out
const logoBuf = load('email-logo.png'), bannerBuf = load('email-products.png');
const CID = 'srts-logo@sri-ranga', BANNER_CID = 'srts-products@sri-ranga';
const PHONE = '+91 81477 19129', PHONE_HREF = 'tel:+918147719129', SITE = 'https://www.sri-ranga.com', MAIL = 'nithin@sri-ranga.com';
// What the message is about, read from its subject, so each kind carries a label like "TAX INVOICE" on the invoice.
export const mailKind = subject => /^new website /i.test(subject) ? 'WEBSITE ENQUIRY' : /^we received your request|^your request .* is now:/i.test(subject) ? 'REQUEST UPDATE' : /^(order confirmed|your order has been)/i.test(subject) ? 'ORDER UPDATE' : /^payment received/i.test(subject) ? 'PAYMENT' : /^warranty/i.test(subject) ? 'WARRANTY' : /^amc /i.test(subject) ? 'AMC' : /^your quotation .* (expires soon|has expired)/i.test(subject) ? 'QUOTATION' : /verify/i.test(subject) ? 'ACCOUNT VERIFICATION' : /reset/i.test(subject) ? 'PASSWORD RESET' : /security alert/i.test(subject) ? 'SECURITY ALERT'
  : /ticket|update on|support/i.test(subject) ? 'SUPPORT TICKET' : /quotation/i.test(subject) ? 'QUOTATION' : /invoice|credit note|refund/i.test(subject) ? 'ACCOUNTS' : /erasure|privacy|export/i.test(subject) ? 'PRIVACY REQUEST' : 'NOTIFICATION';
// "Label: value" lines become detail rows (never URLs); every other line is a paragraph.
const KV = /^([A-Za-z][A-Za-z0-9 ]{1,28}):\s+(\S.*)$/;
export const safeLink = l => (typeof l === 'string' && /^https?:\/\/[^\s<>"']+$/.test(l)) ? l : null;
const H = t => `<div style="font-family:${F};font-size:19px;font-weight:bold;color:${C.maroon};border-bottom:2px solid ${C.gold};padding-bottom:6px;margin-bottom:12px">${esc(t)}</div>`;
// Responsive: every layout table is fluid (width:100%, max 680px, centred; Outlook desktop gets a fixed-width ghost table because it ignores max-width), and the @media rules below
// stack the header, the details rows and the signature on phones. Inline styles stay as the base, so a mail app that ignores <style> still shows a sensible (side-by-side) layout.
const STYLE = `<style>
body{margin:0;padding:0;-webkit-text-size-adjust:100%;-ms-text-size-adjust:100%}
img{border:0;outline:none;text-decoration:none;-ms-interpolation-mode:bicubic}
a{word-break:break-word}
@media only screen and (max-width:620px){
  .px{padding-left:18px!important;padding-right:18px!important}
  .hd-logo{width:70px!important}
  .hd-logo img{width:58px!important;height:58px!important}
  .hd-text{padding-left:10px!important}
  .hd-name{font-size:16px!important;line-height:20px!important;letter-spacing:0.2px!important;white-space:nowrap!important}
  .hd-sub{font-size:8px!important;line-height:12px!important;letter-spacing:1.2px!important;margin-top:4px!important}
  .hd-tag{font-size:11.5px!important;margin-top:6px!important}
  .ttl{font-size:19px!important;line-height:26px!important}
  .kv-k,.kv-v{display:block!important;width:100%!important;box-sizing:border-box!important}
  .kv-k{border-bottom:0!important;padding-bottom:3px!important}
  .kv-v{border-top:0!important;padding-top:3px!important}
  .btn{display:block!important;text-align:center!important;padding-left:12px!important;padding-right:12px!important}
  .sg-logo{width:76px!important;padding-right:10px!important}
  .sg-logo img{width:64px!important;height:64px!important}
  .sg-text{padding-left:14px!important}
  .sg-name{font-size:19px!important;line-height:22px!important}
  .sg-co{font-size:11px!important;line-height:17px!important;letter-spacing:0.5px!important}
  .sg-tag{font-size:11px!important;line-height:16px!important;padding-bottom:6px!important}
  .sg-ct{font-size:12px!important;line-height:19px!important}
  .sg-fine{font-size:10px!important;line-height:16px!important;letter-spacing:0.2px!important}
  .sg-addr{font-size:10px!important;line-height:16px!important}
  .ft-h{font-size:11px!important;letter-spacing:1.5px!important}
  .ft-t{font-size:11px!important;line-height:1.6!important}
  .ft-banner{width:100%!important;height:auto!important}
}
@media only screen and (max-width:400px){
  .hd-name{font-size:14px!important;line-height:18px!important;letter-spacing:0!important}
  .hd-sub{font-size:7.5px!important;letter-spacing:1px!important}
  .hd-tag{font-size:11px!important}
}
@media only screen and (max-width:340px){
  .hd-name{font-size:11.5px!important;line-height:16px!important}
  .hd-sub{font-size:7px!important;letter-spacing:0.6px!important}
  .hd-tag{font-size:10px!important}
}
</style>`;
// A centred column: fluid up to 680px, with a fixed-width ghost table for Outlook desktop.
const col = (inner, pad) => `<!--[if mso]><table role="presentation" align="center" width="680" cellpadding="0" cellspacing="0" border="0"><tr><td><![endif]--><table role="presentation" align="center" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:680px;margin:0 auto;border-collapse:collapse"><tr><td class="px" style="padding:${pad}">${inner}</td></tr></table><!--[if mso]></td></tr></table><![endif]-->`;
export function renderEmail({ subject, body, link }) {
  const lines = String(body ?? '').split('\n').map(s => s.trim()).filter(Boolean), rows = [], paras = [];
  for (const l of lines) { const m = KV.exec(l); (m && !m[2].startsWith('//')) ? rows.push([m[1], m[2]]) : paras.push(l); }
  const url = safeLink(link), kind = mailKind(String(subject ?? ''));
  const p = paras.map(t => `<p style="margin:0 0 14px 0;font-size:15px;line-height:1.6;color:${C.ink}">${esc(t)}</p>`).join('');
  const cell = (bg, extra) => `background-color:${bg};border:1px solid ${C.edge};padding:9px 12px;font-size:14px;line-height:1.5;${extra}`;
  const T = (w, extra = '') => `<table role="presentation" width="${w}" cellpadding="0" cellspacing="0" border="0" style="width:${w};border-collapse:collapse;${extra}">`;
  const detail = rows.length ? `<tr><td>${col(`${H('Details')}${T('100%')}${rows.map(([k, v]) => `<tr><td class="kv-k" width="34%" bgcolor="${C.label}" valign="top" style="width:34%;${cell(C.label, `font-weight:bold;color:${C.maroon};`)}">${esc(k)}</td><td class="kv-v" valign="top" style="${cell('#FFFFFF', `color:${C.ink};word-break:break-word;`)}">${esc(v)}</td></tr>`).join('')}</table>`, '18px 36px 4px 36px')}</td></tr>` : '';
  const btn = url ? `<tr><td>${col(`${T('100%')}<tr><td bgcolor="${C.box}" style="background-color:${C.box};border:1px solid ${C.edge};border-left:5px solid ${C.maroon};padding:16px 20px"><div style="font-family:${F};font-size:19px;font-weight:bold;color:${C.maroon};margin-bottom:10px">Next step</div><a class="btn" href="${esc(url)}" style="background-color:${C.green};color:${C.gold};text-decoration:none;font-weight:bold;font-size:15px;padding:11px 26px;border-radius:4px;display:inline-block">${esc(url.includes('/admin/') ? 'Open the admin console' : 'Open my account')}</a><div style="font-size:12px;color:${C.muted};word-break:break-all;margin-top:12px;line-height:1.5">If the button does not work, copy this link:<br>${esc(url)}</div></td></tr></table>`, '22px 36px 4px 36px')}</td></tr>` : '';
  const logo = logoBuf ? `<td class="hd-logo" width="120" valign="middle" style="width:120px"><img src="cid:${CID}" width="104" height="104" alt="Sri Ranga Tech Solutions" style="display:block;width:104px;height:104px;max-width:100%;border:0"></td>` : '';
  const banner = bannerBuf ? `<img class="ft-banner" src="cid:${BANNER_CID}" width="520" alt="Networking, Cybersecurity, Firewall &amp; UTM, Wireless, Surveillance &amp; Security Systems, Server &amp; Storage, AMC &amp; Support" style="display:block;width:520px;max-width:100%;height:auto;margin:0 auto;border:0">` : '';
  const sig = `${T('100%', `font-family:${F};color:#4A3B32;`)}
<tr><td colspan="2" style="padding:0 0 14px 0;font-family:${F};font-size:14px;color:#6F5F55">Warm regards,</td></tr>
<tr>${logoBuf ? `<td class="sg-logo" valign="middle" width="108" style="width:108px;padding:0 16px 0 0"><a href="${SITE}" style="text-decoration:none"><img src="cid:${CID}" width="92" height="92" alt="Sri Ranga Tech Solutions" style="display:block;border:0;width:92px;height:92px"></a></td>` : ''}
<td class="sg-text" valign="middle" style="padding:0 0 0 ${logoBuf ? 22 : 0}px;${logoBuf ? 'border-left:2px solid #E2BE5A;' : ''}"><div class="sg-name" style="font-family:${F};font-size:22px;line-height:26px;font-style:italic;color:#7A1F12">Nithin P</div><div class="sg-co" style="font-size:13px;line-height:20px;font-weight:bold;letter-spacing:1px;color:#3D7A2E;padding-top:2px">SRI RANGA TECH SOLUTIONS</div><div class="sg-tag" style="font-family:${F};font-size:12px;line-height:18px;font-style:italic;color:#9A8A7C;padding-bottom:10px">Innovative &middot; Secure &middot; Reliable</div>
<div class="sg-ct" style="font-size:13px;line-height:22px;color:#4A3B32"><span style="color:#7A1F12;font-weight:bold">M&nbsp;&nbsp;</span><a class="nw" href="${PHONE_HREF}" style="color:#4A3B32;text-decoration:none;white-space:nowrap">${PHONE}</a><br><span style="color:#7A1F12;font-weight:bold">E&nbsp;&nbsp;&nbsp;</span><a class="nw" href="mailto:${MAIL}" style="color:#4A3B32;text-decoration:none;white-space:nowrap">${MAIL}</a><br><span style="color:#7A1F12;font-weight:bold">W&nbsp;&nbsp;</span><a class="nw" href="${SITE}" style="color:#4A3B32;text-decoration:none;white-space:nowrap">www.sri-ranga.com</a></div></td></tr>
<tr><td colspan="2" style="padding:16px 0 0 0"><div class="sg-fine" style="border-top:1px solid #EBDDB0;padding-top:10px;font-size:11px;line-height:18px;letter-spacing:0.4px;color:#8A7B6E">Networking &nbsp;&middot;&nbsp; Cybersecurity &nbsp;&middot;&nbsp; Firewall &amp; UTM &nbsp;&middot;&nbsp; Wireless &nbsp;&middot;&nbsp; Surveillance &nbsp;&middot;&nbsp; Server &amp; Storage &nbsp;&middot;&nbsp; AMC &amp; Support</div><div class="sg-addr" style="font-size:11px;line-height:18px;color:#8A7B6E;padding-top:4px">${esc(I.address)}</div><div style="font-size:12px;line-height:18px;padding-top:8px"><a href="https://sri-ranga.com/#free-audit" style="color:#3D7A2E;text-decoration:none;font-weight:bold">Book a free network audit &rarr;</a></div></td></tr></table>`;
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="x-apple-disable-message-reformatting"><meta name="color-scheme" content="light"><meta name="supported-color-schemes" content="light"><title>${esc(subject)}</title><link href="${FONT_URL}" rel="stylesheet">${STYLE.replace('<style>', `<style>@import url(${FONT_URL});`)}</head><body style="margin:0;padding:0;background-color:#FFFFFF;font-family:${F};color:${C.ink}">
<div style="display:none;max-height:0;overflow:hidden;opacity:0">${esc(subject)} - ${esc(I.name)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;border-collapse:collapse;font-family:${F};color:${C.ink};word-wrap:break-word">
<tr><td bgcolor="${C.green}" style="background-color:${C.green};border-bottom:4px solid ${C.gold}">${col(`${T('100%')}<tr>${logo}<td class="hd-text" valign="middle" style="padding-left:${logo ? 14 : 0}px"><div class="hd-name" style="font-family:${F};font-size:24px;line-height:30px;font-weight:bold;color:${C.cream};letter-spacing:0.5px;white-space:nowrap">${esc(I.name)}</div><div class="hd-sub" style="font-size:11px;line-height:16px;color:${C.gold};letter-spacing:4px;margin-top:6px">${esc(Q.sub)}</div><div class="hd-tag" style="font-family:${F};font-style:italic;font-size:14px;color:${C.cream};margin-top:10px">Your Network, Always ON. Always Secure.</div></td></tr></table>`, '22px 36px 20px 36px')}</td></tr>
<tr><td>${col(`<div style="display:inline-block;background-color:${C.box};color:${C.maroon};font-weight:bold;font-size:11px;letter-spacing:1px;padding:4px 10px;border-radius:3px;margin-bottom:14px">${esc(kind)}</div>
<div class="ttl" style="font-family:${F};font-size:21px;line-height:28px;font-weight:bold;color:${C.maroon};margin:0 0 14px 0">${esc(subject)}</div><div style="font-size:15px;line-height:1.6;color:${C.ink}">${p}</div>`, '28px 36px 8px 36px')}</td></tr>
${detail}${btn}
<tr><td>${col(`${sig}<p style="margin:16px 0 0 0;font-size:12px;line-height:1.5;color:${C.muted}">This is an automated message from our website. If you did not expect it, reply to this email or call ${PHONE}.</p>`, '20px 36px 18px 36px')}</td></tr>
<tr><td bgcolor="${C.green}" style="background-color:${C.green};border-top:4px solid ${C.gold};text-align:center">${col(`<div class="ft-h" style="font-family:${F};font-size:12px;font-weight:bold;color:${C.gold};letter-spacing:2px">PRODUCTS &amp; SOLUTIONS</div><div style="font-size:8px;color:${C.gold};letter-spacing:3px;margin:2px 0 8px 0">&#9472;&#9472;&#9472;&#9472;&#9472; &#9670; &#9472;&#9472;&#9472;&#9472;&#9472;</div>${banner}<div style="border-top:1px solid ${C.gold};margin:12px 0 10px 0;font-size:0;line-height:0">&nbsp;</div>
<div class="ft-t" style="font-size:12px;line-height:1.7;color:${C.cream}"><span style="font-weight:bold">${esc(I.legal)}</span><br>${esc(I.ids)}</div>`, '14px 36px 14px 36px')}</td></tr>
</table></body></html>`;
  const text = `${I.name}\n${kind}\n\n${subject}\n\n${[...paras, ...rows.map(([k, v]) => `${k}: ${v}`)].join('\n')}${url ? `\n\n${url}` : ''}\n\nWarm regards,\nNithin P\nSRI RANGA TECH SOLUTIONS - Innovative · Secure · Reliable\nM ${PHONE}\nE ${MAIL}\nW www.sri-ranga.com\n${I.address}\nBook a free network audit: https://sri-ranga.com/#free-audit\n\n--\n${I.legal}\n${I.ids}\n${I.footer}`;
  const att = [];
  if (logoBuf) att.push({ filename: 'sri-ranga-logo.png', content: logoBuf, cid: CID, contentType: 'image/png', contentDisposition: 'inline' });
  if (bannerBuf) att.push({ filename: 'sri-ranga-products.png', content: bannerBuf, cid: BANNER_CID, contentType: 'image/png', contentDisposition: 'inline' });
  return { html, text, attachments: att };
}
