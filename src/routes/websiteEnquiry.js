// Anonymous requests from the two forms on sri-ranga.com. The existing eMarket
// enquiry endpoint is intentionally unchanged. Only the business mailbox is a recipient.
const PATH = '/api/v1/public/website-enquiry';
const ORIGINS = new Set(['https://sri-ranga.com', 'https://www.sri-ranga.com']);
const RECIPIENT = 'nithin@sri-ranga.com';
const one = value => String(value ?? '').replace(/[\r\n\t]+/g, ' / ').replace(/\s+/g, ' ').trim();

// This runs BEFORE the general CORS middleware so only this endpoint gets the
// website allowlist; it never grants credentialed access to account/admin routes.
export function websiteEnquiryCors(req, res, next) {
  if (req.path.toLowerCase().replace(/\/$/, '') !== PATH) return next();
  res.vary('Origin');
  res.set('Cache-Control', 'no-store');
  const origin = req.get('origin');
  if (!ORIGINS.has(origin)) return res.status(403).json({ error: 'origin_not_allowed' });
  res.set('Access-Control-Allow-Origin', origin);
  if (req.method === 'OPTIONS') {
    res.vary('Access-Control-Request-Method');
    res.vary('Access-Control-Request-Headers');
    const headers = String(req.get('access-control-request-headers') || '').toLowerCase().split(',').map(h => h.trim()).filter(Boolean);
    if (req.get('access-control-request-method') !== 'POST' || headers.some(h => h !== 'content-type')) return res.sendStatus(403);
    res.set({ 'Access-Control-Allow-Methods': 'POST', 'Access-Control-Allow-Headers': 'content-type', 'Access-Control-Max-Age': '600' });
    return res.sendStatus(204);
  }
  if (req.method !== 'POST') return res.sendStatus(405);
  return next();
}

export function formatWebsiteEnquiry(b) {
  const audit = b.type === 'audit';
  const name = one([b.first_name, b.last_name].filter(Boolean).join(' '));
  const rows = [
    ['Reference', b.request_id], ['Source', 'Sri Ranga Tech Solutions website'],
    ['Request type', audit ? 'Free network audit' : 'Quote / service enquiry'],
    ['Name', name], ['Phone or WhatsApp', b.phone], ['Email', b.email],
    ['Business name', b.business_name],
    ...(audit ? [['Business type', b.business_type], ['Users', b.users], ['Preferred day and time', b.preferred]]
      : [['Service required', b.service], ['Notes', b.notes]]),
    ['Privacy consent', 'Accepted'],
  ];
  // The existing template recognises alphanumeric labels; keep values on one
  // line, and avoid treating user text as a new header, label or HTML.
  const lines = rows.filter(([, value]) => one(value)).map(([label, value]) => `${label}: ${one(value)}`);
  return {
    toEmail: RECIPIENT,
    subject: `New website ${audit ? 'free audit request' : 'quote request'}: ${name.slice(0, 80)}`,
    body: `A visitor submitted the ${audit ? 'free network audit' : 'request a quote'} form on sri-ranga.com. ${b.email ? 'Reply to this email to contact the visitor.' : 'Use the phone number provided to contact the visitor.'}\n${lines.join('\n')}`,
    replyTo: b.email || null,
    dedupeKey: `main-website-enquiry:${b.request_id}`,
  };
}

export function mountWebsiteEnquiryRoutes(app, { fail, parse, ah, z, pool, rateLimit }) {
  const limit = rateLimit({ windowMs: 15 * 60_000, limit: 10, standardHeaders: true, legacyHeaders: false, message: { error: 'rate_limited' } });
  const t = n => z.string().trim().max(n).optional();
  const email = z.union([z.string().trim().toLowerCase().email().max(200), z.literal('')]).optional();
  const schema = z.object({
    request_id: z.string().uuid(), type: z.enum(['audit', 'quote']),
    first_name: z.string().trim().min(1).max(80), last_name: t(80),
    phone: t(30), email, business_name: t(200), business_type: t(120),
    users: t(120), preferred: t(200), service: t(120), notes: t(2000),
    consent: z.literal(true), website: t(200),
  }).strict().refine(b => Boolean(b.email || b.phone), { message: 'Provide a phone number or email address', path: ['phone'] })
    .refine(b => !b.phone || b.phone.replace(/\D/g, '').length >= 5, { message: 'Enter a valid phone number', path: ['phone'] });
  app.post(PATH, limit, ah(async (req, res) => {
    // Enforce the same allowlist even if the middleware is used independently.
    if (!ORIGINS.has(req.get('origin'))) return fail(res, 403, 'origin_not_allowed');
    if (!req.is('application/json')) return fail(res, 415, 'unsupported_media_type');
    const b = parse(schema, req.body, res); if (!b) return;
    if (b.website) return res.status(202).json({ ok: true });
    const m = formatWebsiteEnquiry(b);
    await pool.query('INSERT INTO outbox(to_email,subject,body,reply_to,dedupe_key) VALUES($1,$2,$3,$4,$5) ON CONFLICT (dedupe_key) WHERE dedupe_key IS NOT NULL DO NOTHING',
      [m.toEmail, m.subject, m.body, m.replyTo, m.dedupeKey]);
    return res.status(202).json({ ok: true });
  }));
}
