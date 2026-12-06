// Customer notifications inbox: the business notifications we emailed to this customer (progress, reminders, receipts), newest first.
// Only rows queued by src/notify.js are visible (outbox.inbox); sign-in, verification, reset and invitation mail never is.
export function mountInboxRoutes(app, { auth, fail, parse, ah, z, V, pool }) {
  const customer = (req, res, next) => req.user.role === 'customer' ? next() : fail(res, 403, 'forbidden');
  const mine = `inbox AND lower(to_email)=lower($1)`;
  app.get(`${V}/me/notifications`, auth, customer, ah(async (req, res) => {
    const items = (await pool.query(`SELECT id::text,subject,body,link,created_at,read_at IS NOT NULL AS read FROM outbox WHERE ${mine} ORDER BY id DESC LIMIT 50`, [req.user.email])).rows;
    const unread = (await pool.query(`SELECT count(*)::int n FROM outbox WHERE ${mine} AND read_at IS NULL`, [req.user.email])).rows[0].n;
    res.json({ unread, items });
  }));
  const body = z.object({ ids: z.array(z.string().regex(/^\d{1,18}$/)).max(50).optional(), all: z.literal(true).optional() }).strict().refine(b => b.all || (b.ids && b.ids.length), 'ids or all');
  app.post(`${V}/me/notifications/read`, auth, customer, ah(async (req, res) => {
    const b = parse(body, req.body, res); if (!b) return;
    const r = b.all ? await pool.query(`UPDATE outbox SET read_at=now() WHERE ${mine} AND read_at IS NULL`, [req.user.email])
      : await pool.query(`UPDATE outbox SET read_at=now() WHERE ${mine} AND read_at IS NULL AND id=ANY($2::bigint[])`, [req.user.email, b.ids]);
    res.json({ marked: r.rowCount });
  }));
}
