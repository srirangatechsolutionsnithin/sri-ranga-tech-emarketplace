// Quote and free-audit requests from the public storefront. The storefront still posts to Formspree as before; this additionally emails the same request
// to the business mailbox through the configured SMTP (outbox, delivered by scripts/send-mail.js), with the visitor's address as Reply-To.
// Anonymous endpoint, so: strict schema, length limits, a honeypot field, a per-address rate limit, and the message goes only to our own mailbox (never to the address supplied).
export function mountEnquiryRoutes(app, { fail, parse, ah, z, V, pool, config, rateLimit }) {
  const limit = rateLimit({ windowMs: 15 * 60_000, limit: Math.max(config.authRateMax, 10), standardHeaders: true, legacyHeaders: false, message: { error: 'rate_limited' } });
  const t = n => z.string().trim().max(n).optional();
  const schema = z.object({
    type: z.enum(['quote', 'audit']), name: z.string().trim().min(1).max(120), email: z.string().trim().toLowerCase().email().max(200), phone: z.string().trim().min(5).max(30),
    organisation: t(200), business: t(200), gstin: t(15), delivery: t(500), location: t(300), users: t(40), preferred: t(120), place_of_supply: t(80), notes: t(2000), items: t(4000), website: t(200), installation: z.enum(['yes']).optional(),
  }).strict();
  const one = s => String(s ?? '').replace(/[\r\n\t]+/g, ' / ').replace(/\s+/g, ' ').trim().slice(0, 600); // one line per field: the email layout reads "Label: value" lines
  app.post(`${V}/public/enquiry`, limit, ah(async (req, res) => {
    const b = parse(schema, req.body, res); if (!b) return;
    if (b.website) return res.status(202).json({ ok: true }); // honeypot: a person never fills the hidden field; pretend success so bots learn nothing
    const quote = b.type === 'quote', rows = [['Name', b.name], ['Email', b.email], ['Phone', b.phone], [quote ? 'Organisation' : 'Business', quote ? b.organisation : b.business], ['GSTIN', b.gstin], [quote ? 'Delivery' : 'Location', quote ? b.delivery : b.location],
      ['Place of supply', b.place_of_supply], ['Installation requested', b.installation && 'Yes'], ['Users', b.users], ['Preferred time', b.preferred], ['Notes', b.notes]];
    const items = String(b.items || '').split('\n').map(s => s.trim()).filter(Boolean).slice(0, 40).map((s, i) => [`Item ${i + 1}`, s]);
    const lines = [...rows, ...items].filter(([, v]) => v).map(([k, v]) => `${k}: ${one(v)}`);
    const subject = `New website ${quote ? 'quote request' : 'audit request'}: ${one(b.name).slice(0, 80)}`;
    await pool.query('INSERT INTO outbox(to_email,subject,body,reply_to) VALUES($1,$2,$3,$4)', [config.supportEmail, subject, `A visitor sent this from the website. Reply to this email to answer them.\n${lines.join('\n')}`, b.email]);
    res.status(202).json({ ok: true });
  }));
}
