import test from 'node:test'; import assert from 'node:assert/strict';
import { renderEmail, mailKind, safeLink } from '../src/mailTemplate.js';

test('every email carries the logo inline (cid) and the issuer details used on invoices and quotations', () => {
  const r = renderEmail({ subject: 'Verify your Sri Ranga Tech Emarket account', body: 'Your verification code: abc123', link: 'https://emarket.example.test/account/#verify=abc123' });
  assert.equal(r.attachments.length, 2, 'logo and the products banner'); for (const a of r.attachments) { assert.equal(a.contentDisposition, 'inline'); assert.equal(a.contentType, 'image/png'); assert.ok(a.content.subarray(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47])), 'a real PNG'); assert.ok(r.html.includes(`src="cid:${a.cid}"`), a.cid); assert.ok(a.content.length < 100_000, 'small enough for every message'); }
  for (const t of ['Your Network, Always ON. Always Secure.', 'PRODUCTS &amp; SOLUTIONS', 'tel:+918147719129', 'Nithin P', 'Innovative &middot; Secure &middot; Reliable', 'Book a free network audit', 'sri-ranga.com/#free-audit', 'mailto:nithin@sri-ranga.com', 'www.sri-ranga.com']) assert.ok(r.html.includes(t), t);
  for (const t of ['SRI RANGA TECH SOLUTIONS', 'NETWORKING &amp; SECURITY SOLUTIONS', 'GSTIN:', 'Sahakaranagar', 'ACCOUNT VERIFICATION']) assert.ok(r.html.includes(t), t);
  assert.ok(r.text.includes('GSTIN:') && r.text.includes('abc123'));
});
test('the subject names the kind of message', () => {
  const k = s => mailKind(s);
  assert.equal(k('Verify your Sri Ranga Tech Emarket account'), 'ACCOUNT VERIFICATION'); assert.equal(k('Reset your password'), 'PASSWORD RESET');
  assert.equal(k('New support ticket SRTS-T-1'), 'SUPPORT TICKET'); assert.equal(k('Update on SRTS-T-1'), 'SUPPORT TICKET');
  assert.equal(k('Quotation SRTS-Q-1'), 'QUOTATION'); assert.equal(k('Security alert: staff account locked'), 'SECURITY ALERT'); assert.equal(k('Hello'), 'NOTIFICATION');
});
test('"Label: value" lines become detail rows; a URL is never split into a row', () => {
  const r = renderEmail({ subject: 'New support ticket T-1', body: 'Switch down\nFrom: someone@example.test\nSee https://x.test/a' });
  assert.ok(r.html.includes('>Details<') && r.html.includes('>From<') && r.html.includes('someone@example.test'));
  assert.ok(r.html.includes('See https://x.test/a') && !r.html.includes('>See https<'));
});
test('everything user-supplied is escaped, and only http(s) links become a button', () => {
  const r = renderEmail({ subject: 'Hi <img src=x onerror=alert(1)>', body: '<script>alert(1)</script>\nFrom: <b>x</b>', link: 'javascript:alert(1)' });
  assert.ok(!r.html.includes('<script>') && !r.html.includes('<img src=x') && !r.html.includes('<b>x'));
  assert.ok(!r.html.includes('javascript:') && !r.html.includes('Open my account'));
  assert.equal(safeLink('https://a.test/x?y=1&z=2'), 'https://a.test/x?y=1&z=2'); assert.equal(safeLink('ftp://a.test'), null); assert.equal(safeLink('https://a.test/"onclick=1'), null); assert.equal(safeLink(null), null);
  const q = renderEmail({ subject: 'Verify <b>', body: 'Line one', link: 'https://x.in/a?b=1&c=2' }); // same checks the portal test makes
  assert.ok(q.html.includes('SRI RANGA TECH SOLUTIONS') && q.html.includes('&lt;b&gt;') && q.html.includes('b=1&amp;c=2') && !q.html.includes('<b>'));
});
test('the admin link gets its own button label', () => {
  assert.ok(renderEmail({ subject: 'New support ticket T-1', body: 'x', link: 'https://e.test/admin/' }).html.includes('Open the admin console'));
});

test('responsive layout: fluid centred column, phone rules for every class used, Outlook fallback, signature intact', () => {
  const r = renderEmail({ subject: 'New quotation request SRTS-RFQ-1 from a customer', body: 'Please review it.\nReference: SRTS-RFQ-1\nItems: 6 x FortiGate 60F', link: 'https://e.test/admin/' }), h = r.html;
  assert.match(h, /<meta name="viewport" content="width=device-width,initial-scale=1">/); assert.ok(h.includes("@media only screen and (max-width:620px){"), "phone rules apply at every width up to 620px");
  const media = h.slice(h.indexOf('@media'), h.indexOf('</style>')); const used = [...h.matchAll(/class="([^"]+)"/g)].flatMap(m => m[1].split(/\s+/));
  for (const c of new Set(used)) if (c !== 'nw') assert.ok(media.includes('.' + c), `phone rule for .${c}`);
  for (const c of ['hd-logo', 'hd-text', 'kv-k', 'kv-v', 'sg-logo', 'sg-text', 'btn', 'px']) assert.ok(used.includes(c), `markup uses .${c}`);
  assert.ok(h.includes('max-width:680px') && h.includes('<!--[if mso]>') && h.includes('width="680"'), 'centred 680px column with an Outlook ghost table');
  assert.ok(!/width="(?:[7-9]\d\d|\d{4,})"/.test(h.replace(/width="680"/g, '')), 'no fixed layout width wider than the column');
  assert.ok(!/<table(?![^>]*role="presentation")/.test(h), 'layout tables are marked presentational');
  const outer = h.match(/<table[^>]*>/g); assert.ok(outer.every(t => /width="100%"|width="680"/.test(t)), 'every table is fluid or the ghost table');
  assert.ok(/class="sg-text"/.test(h) && h.includes('Nithin P') && h.includes('tel:+918147719129') && h.includes('mailto:nithin@sri-ranga.com') && h.includes('white-space:nowrap'), 'signature keeps its content and keeps each contact on one line');
  assert.ok(h.includes('Warm regards,') && h.indexOf('Warm regards,') > h.indexOf('Next step'), 'signature follows the content');
  for (const img of h.match(/<img[^>]*>/g)) assert.ok(/alt="[^"]+"/.test(img) && /max-width:100%|width="92"|width="104"/.test(img), 'images have alt text and cannot overflow');
  assert.ok(Buffer.byteLength(h) < 60_000, 'well under the size at which Gmail clips a message');
  const plain = renderEmail({ subject: 'Hello', body: 'No details here.' }).html; assert.ok(!plain.includes('class="kv-k"') && !plain.includes('Next step'), 'a plain message has no empty details or button');
});

test('phones keep the desktop look: header, signature and footer scale down but never stack; Google Sans with fallbacks', () => {
  const h = renderEmail({ subject: 'Q', body: 'Reference: SRTS-RFQ-2026-00001\nHello', link: '/admin/' }).html;
  const media = h.slice(h.indexOf('@media only screen and (max-width:620px){'), h.indexOf('</style>'));
  assert.ok(media.length > 100, 'phone rules exist');
  // header, signature and footer keep their side-by-side arrangement: no rule turns their cells into blocks
  for (const c of ['hd-logo', 'hd-text', 'sg-logo', 'sg-text', 'ft-banner']) {
    const rule = (media.match(new RegExp('\\.' + c + '[^{]*\\{([^}]*)\\}')) || [])[1] || '';
    assert.ok(!/display\s*:\s*block/.test(rule), `.${c} must not stack on phones`);
  }
  // they do get smaller type and images on phones
  for (const c of ['hd-name', 'sg-name', 'sg-ct', 'ft-t']) assert.ok(new RegExp('\\.' + c + '\\{[^}]*font-size').test(media), `.${c} shrinks on phones`);
  // Google Sans first, web-safe fallbacks after it, web font requested in the head
  assert.ok(h.includes("font-family:'Google Sans','Product Sans',Arial,Helvetica,sans-serif"), 'Google Sans stack with fallbacks');
  assert.ok(h.includes('fonts.googleapis.com/css2?family=Google+Sans'), 'web font is requested');
  assert.ok(!/font-family:Georgia/.test(h), 'no Georgia left in the markup');
  // the company name in the header stays on one line at every width: no wrapping, and smaller type tiers for narrow phones
  assert.ok(/class="hd-name" style="[^"]*white-space:nowrap/.test(h), 'header name cannot wrap');
  assert.ok(h.includes('@media only screen and (max-width:400px){') && h.includes('@media only screen and (max-width:340px){'), 'narrow-phone font tiers');
});

