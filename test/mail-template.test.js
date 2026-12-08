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
