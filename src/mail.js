import { config } from './config.js';
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// Branded transactional email (Sri Ranga green, gold and cream). Inline styles are required for email clients.
export function renderEmail({ subject, body, link }) {
  const paras = String(body).split('\n').filter(Boolean).map(p => `<p style="margin:0 0 12px;line-height:1.6">${esc(p)}</p>`).join('');
  const btn = link ? `<p style="margin:22px 0"><a href="${esc(link)}" style="background:#E9B82F;color:#103D27;text-decoration:none;font-weight:700;padding:12px 26px;border-radius:999px;display:inline-block">Open my account</a></p><p style="font-size:12px;color:#6B6B5E;word-break:break-all">If the button does not work, copy this link:<br>${esc(link)}</p>` : '';
  const html = `<!doctype html><html lang="en"><body style="margin:0;background:#FBF3D5;font-family:Calibri,Arial,sans-serif;color:#1F2A22"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:24px 12px"><table role="presentation" width="560" cellpadding="0" cellspacing="0" style="max-width:100%;background:#FFFCF0;border:1px solid #E2D4A0;border-radius:14px;overflow:hidden">
<tr><td style="background:#103D27;padding:18px 24px;border-bottom:3px solid #E9B82F"><div style="font-family:Georgia,serif;font-size:20px;font-weight:700;color:#FBF3D5">SRI RANGA TECH SOLUTIONS</div><div style="font-size:11px;letter-spacing:2px;color:#E9B82F">NETWORKING &amp; SECURITY SOLUTIONS</div></td></tr>
<tr><td style="padding:26px 24px"><h1 style="font-family:Georgia,serif;font-size:20px;color:#6B1409;margin:0 0 14px">${esc(subject)}</h1>${paras}${btn}</td></tr>
<tr><td style="background:#103D27;color:#FBF3D5;padding:14px 24px;font-size:12px">+91 81477 19129 &nbsp;|&nbsp; nithin@sri-ranga.com &nbsp;|&nbsp; www.sri-ranga.com<br>#2470, 3rd Floor, E Block, Sahakaranagar, Bengaluru 560092</td></tr></table></td></tr></table></body></html>`;
  return { html, text: `${subject}\n\n${body}${link ? `\n\n${link}` : ''}\n\nSri Ranga Tech Solutions\n+91 81477 19129 | nithin@sri-ranga.com | www.sri-ranga.com` };
}
export const mailFrom = () => config.mailFrom;
