// Isolated tests for the fixed-recipient route, CORS and the actual eMarket email renderer.
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import express from 'express';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { websiteEnquiryCors, mountWebsiteEnquiryRoutes } from '../src/routes/websiteEnquiry.js';
import { renderEmail } from '../src/mailTemplate.js';

const PATH = '/api/v1/public/website-enquiry';
async function fixture() {
  const app = express(), rows = new Map();
  app.use(websiteEnquiryCors); app.use(express.json());
  const fail = (res, code, error) => res.status(code).json({ error });
  const parse = (schema, body, res) => { const r = schema.safeParse(body); if (!r.success) { fail(res, 400, 'invalid_request'); return null; } return r.data; };
  const ah = fn => (req,res,next) => Promise.resolve(fn(req,res)).catch(next);
  const pool = { query: async (sql, args) => {
    assert.match(sql, /INSERT INTO outbox/); assert.match(sql, /ON CONFLICT \(dedupe_key\)/);
    if (!rows.has(args[4])) rows.set(args[4], args);
  } };
  mountWebsiteEnquiryRoutes(app, { fail, parse, ah, z, pool, rateLimit });
  const server = await new Promise(resolve => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  const url = `http://127.0.0.1:${server.address().port}${PATH}`;
  const post = (b, origin = 'https://sri-ranga.com') => fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', origin }, body: JSON.stringify(b) });
  return { rows, url, post, close: () => new Promise(resolve => server.close(resolve)) };
}
const request = (extra = {}) => ({ type: 'audit', request_id: randomUUID(), first_name: 'Asha', last_name: 'Rao', phone: '+91 9845012345', business_name: 'Example Clinic', business_type: 'Healthcare / Clinic', users: '25', preferred: 'Monday morning', consent: true, ...extra });
test('both registered website origins get POST-only, credentialless CORS; other origins are denied', async () => {
  const f = await fixture(); try {
    for (const origin of ['https://sri-ranga.com','https://www.sri-ranga.com']) {
      const r = await fetch(f.url, { method: 'OPTIONS', headers: { origin, 'access-control-request-method': 'POST', 'access-control-request-headers': 'content-type' } });
      assert.equal(r.status, 204); assert.equal(r.headers.get('access-control-allow-origin'), origin);
      assert.equal(r.headers.get('access-control-allow-credentials'), null);
      assert.equal(r.headers.get('access-control-allow-methods'), 'POST');
    }
    assert.equal((await f.post(request(), 'https://evil.example')).status, 403); assert.equal(f.rows.size, 0);
    assert.equal((await fetch(f.url, { method: 'OPTIONS', headers: { origin: 'https://sri-ranga.com', 'access-control-request-method': 'GET' } })).status, 403);
    const other = await fetch(f.url.replace(PATH, '/healthz'), { headers: { origin: 'https://sri-ranga.com' } });
    assert.equal(other.headers.get('access-control-allow-origin'), null);
  } finally { await f.close(); }
});
test('audit queues once to Nithin and keeps every useful detail; quote uses Reply-To and the existing template', async () => {
  const f = await fixture(); try {
    const a = request();
    for (let i = 0; i < 2; i++) { const r = await f.post(a); assert.equal(r.status, 202); assert.deepEqual(await r.json(), {ok: true}); }
    assert.equal(f.rows.size, 1);
    const [to, subject, body, replyTo] = [...f.rows.values()][0];
    assert.equal(to, 'nithin@sri-ranga.com'); assert.match(subject, /New website free audit request: Asha Rao/); assert.equal(replyTo, null);
    for (const part of ['Source: Sri Ranga Tech Solutions website','Name: Asha Rao','Phone or WhatsApp: +91 9845012345','Business name: Example Clinic','Business type: Healthcare / Clinic','Users: 25','Preferred day and time: Monday morning']) assert.ok(body.includes(part), part);
    const q = request({ type: 'quote', request_id: randomUUID(), phone: '', email: 'asha@example.test', service: 'Security & Firewall', notes: '<script>alert(1)</script>\nSecond line' });
    assert.equal((await f.post(q, 'https://www.sri-ranga.com')).status, 202);
    const [recipient, qSubject, qBody, qReply] = [...f.rows.values()][1];
    assert.equal(recipient, to); assert.equal(qReply, q.email); assert.match(qBody, /Service required: Security & Firewall/); assert.match(qBody, /Second line/);
    const mail = renderEmail({ subject: qSubject, body: qBody });
    assert.match(mail.html, /WEBSITE ENQUIRY/); assert.match(mail.html, /cid:srts-logo/); assert.match(mail.html, /cid:srts-products/);
    assert.match(mail.html, /&lt;script&gt;/); assert.ok(!mail.html.includes('<script>')); assert.equal(mail.attachments.length, 2);
  } finally { await f.close(); }
});
test('reject malformed requests, recipient injection, missing consent, no contact and wrong media type; honeypot queues nothing', async () => {
  const f = await fixture(); try {
    for (const b of [request({consent:false}),request({phone:'',email:''}),request({phone:'ABC'}),request({email:'not-an-email'}),request({to_email:'attacker@example.test'}),request({notes:'x'.repeat(2001)})])
      assert.equal((await f.post(b)).status, 400);
    const r = await fetch(f.url,{method:'POST',headers:{origin:'https://sri-ranga.com','content-type':'text/plain'},body:'x'}); assert.equal(r.status,415);
    assert.equal((await f.post(request({website:'bot'}))).status,202); assert.equal(f.rows.size,0);
  } finally { await f.close(); }
});
