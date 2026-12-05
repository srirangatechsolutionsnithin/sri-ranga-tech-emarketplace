// Customer email preferences: switch optional categories (progress updates, reminders) on or off.
// Receipts, quotations, security and account emails are not optional. No row means everything on.
export function mountEmailPrefRoutes(app, { auth, fail, parse, ah, z, V, pool, audit }) {
  const customer = (req, res, next) => req.user.role === 'customer' ? next() : fail(res, 403, 'forbidden');
  const schema = z.object({ progress: z.boolean(), reminders: z.boolean() }).strict();
  const read = async id => { const r = (await pool.query('SELECT progress,reminders FROM email_preferences WHERE user_id=$1', [id])).rows[0]; return r || { progress: true, reminders: true }; };
  app.get(`${V}/me/email-preferences`, auth, customer, ah(async (req, res) => { res.json(await read(req.user.id)); }));
  app.put(`${V}/me/email-preferences`, auth, customer, ah(async (req, res) => {
    const b = parse(schema, req.body, res); if (!b) return;
    await pool.query(`INSERT INTO email_preferences(user_id,progress,reminders) VALUES($1,$2,$3) ON CONFLICT (user_id) DO UPDATE SET progress=$2,reminders=$3,updated_at=now()`, [req.user.id, b.progress, b.reminders]);
    await audit(pool, req.user.id, 'email_prefs.update', 'user', req.user.id, b);
    res.json(b);
  }));
}
