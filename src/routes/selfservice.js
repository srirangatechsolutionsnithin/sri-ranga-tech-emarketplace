// Customer self-service for warranty and AMC.
//  - A customer can REGISTER a warranty for equipment they own. It is marked "customer-registered" and stays unverified until staff verify it. They can edit or delete it only while it is
//    unverified and has no claim on it. Staff-created records are untouched.
//  - A customer can REQUEST an AMC. A request is not a contract and never promises a free year: staff review it, and any contract (including the free first year, which needs the
//    end-to-end package) is still created by staff through the existing rules. Staff answer with a status and a message the customer can read.
// Customers only ever see their own requests; internal staff details are never returned.
const MAX_REGISTERED = 50, MAX_OPEN_REQUESTS = 10;
export function mountSelfServiceRoutes(app, { auth, need, fail, parse, ah, z, V, pool, tx, audit, nextNo, cy, config, ymd }) {
  const customer = (req, res, next) => req.user.role === 'customer' ? next() : fail(res, 403, 'forbidden');
  const isId = s => z.string().uuid().safeParse(s).success;
  const txt = n => z.string().trim().min(1).max(n);
  const warranty = z.object({ product_name: txt(200), sku: txt(60).optional(), serial_number: txt(120).optional(), purchase_date: ymd.optional(), warranty_start: ymd, warranty_end: ymd, manufacturer_info: txt(1000).optional() }).strict()
    .refine(v => v.warranty_end >= v.warranty_start, { message: 'bad_dates' }).refine(v => (Date.parse(v.warranty_end) - Date.parse(v.warranty_start)) / 86400000 <= 3660, { message: 'warranty_too_long' });
  const W_COLS = ['product_name', 'sku', 'serial_number', 'purchase_date', 'warranty_start', 'warranty_end', 'manufacturer_info'];
  const ownCustomerRecord = async (c, req, id, lock = false) => (await c.query(`SELECT id, source, verified_at, claim_status FROM warranty_records WHERE id=$1 AND user_id=$2${lock ? ' FOR UPDATE' : ''}`, [id, req.user.id])).rows[0];
  const editable = w => w.source === 'customer' && !w.verified_at && w.claim_status === 'none';

  // ---- customer: register, edit, delete their own warranty ----
  app.post(`${V}/me/warranties`, auth, customer, ah(async (req, res) => {
    const b = parse(warranty, req.body, res); if (!b) return;
    const out = await tx(async c => {
      if (Number((await c.query(`SELECT count(*) n FROM warranty_records WHERE user_id=$1 AND source='customer'`, [req.user.id])).rows[0].n) >= MAX_REGISTERED) return { code: 409, error: 'too_many_records' };
      const cols = W_COLS.filter(k => b[k] !== undefined);
      const id = (await c.query(`INSERT INTO warranty_records(user_id,source,created_by${cols.map(k => ',' + k).join('')}) VALUES($1,'customer',$1${cols.map((_, n) => `,$${n + 2}`).join('')}) RETURNING id`, [req.user.id, ...cols.map(k => b[k])])).rows[0].id;
      await audit(c, req.user.id, 'warranty.register', 'warranty', id); return { code: 201, id };
    });
    out.code === 201 ? res.status(201).json({ id: out.id }) : fail(res, out.code, out.error);
  }));
  app.put(`${V}/me/warranties/:id`, auth, customer, ah(async (req, res) => {
    if (!isId(req.params.id)) return fail(res, 404, 'not_found'); const b = parse(warranty, req.body, res); if (!b) return;
    const out = await tx(async c => {
      const w = await ownCustomerRecord(c, req, req.params.id, true); if (!w || w.source !== 'customer') return { code: 404, error: 'not_found'};
      if (w.verified_at) return { code: 409, error: 'verified_locked' }; if (w.claim_status !== 'none') return { code: 409, error: 'claim_started' };
      await c.query(`UPDATE warranty_records SET product_name=$2, sku=$3, serial_number=$4, purchase_date=$5, warranty_start=$6, warranty_end=$7, manufacturer_info=$8, updated_at=now() WHERE id=$1`,
        [w.id, b.product_name, b.sku ?? null, b.serial_number ?? null, b.purchase_date ?? null, b.warranty_start, b.warranty_end, b.manufacturer_info ?? null]);
      await audit(c, req.user.id, 'warranty.register.update', 'warranty', w.id); return { code: 200 };
    });
    out.code === 200 ? res.json({ ok: true }) : fail(res, out.code, out.error);
  }));
  app.delete(`${V}/me/warranties/:id`, auth, customer, ah(async (req, res) => {
    if (!isId(req.params.id)) return fail(res, 404, 'not_found');
    const out = await tx(async c => {
      const w = await ownCustomerRecord(c, req, req.params.id, true); if (!w || w.source !== 'customer') return { code: 404, error: 'not_found' };
      if (w.verified_at) return { code: 409, error: 'verified_locked' }; if (w.claim_status !== 'none') return { code: 409, error: 'claim_started' };
      await c.query(`DELETE FROM warranty_records WHERE id=$1`, [w.id]); await audit(c, req.user.id, 'warranty.register.delete', 'warranty', w.id); return { code: 204 };
    });
    out.code === 204 ? res.status(204).end() : fail(res, out.code, out.error);
  }));

  // ---- staff: verify a customer-registered warranty ----
  app.post(`${V}/admin/service/warranties/:id/verify`, need('service:write'), ah(async (req, res) => {
    if (!isId(req.params.id)) return fail(res, 404, 'not_found');
    const out = await tx(async c => {
      const w = (await c.query(`SELECT id, source, verified_at FROM warranty_records WHERE id=$1 FOR UPDATE`, [req.params.id])).rows[0]; if (!w) return { code: 404, error: 'not_found' };
      if (w.source !== 'customer') return { code: 409, error: 'not_customer_registered' }; if (w.verified_at) return { code: 409, error: 'already_verified' };
      await c.query(`UPDATE warranty_records SET verified_at=now(), verified_by=$2, updated_at=now() WHERE id=$1`, [w.id, req.user.id]); await audit(c, req.user.id, 'warranty.verify', 'warranty', w.id); return { code: 200 };
    });
    out.code === 200 ? res.json({ ok: true }) : fail(res, out.code, out.error);
  }));

  // ---- customer: AMC requests ----
  const request = z.object({ devices: txt(2000), location: txt(200).optional(), order_id: z.string().uuid().optional(), preferred_start: ymd.optional(), notes: txt(2000).optional() }).strict();
  const R_CUSTOMER = `SELECT r.id, r.number, r.devices, r.location, r.preferred_start::text preferred_start, r.notes, r.status, r.response, r.created_at, r.updated_at, a.number contract_number FROM amc_requests r LEFT JOIN amc_contracts a ON a.id=r.amc_id`;
  app.get(`${V}/me/amc-requests`, auth, ah(async (req, res) => res.json({ items: (await pool.query(`${R_CUSTOMER} WHERE r.user_id=$1 ORDER BY r.created_at DESC LIMIT 100`, [req.user.id])).rows })));
  app.post(`${V}/me/amc-requests`, auth, customer, ah(async (req, res) => {
    const b = parse(request, req.body, res); if (!b) return;
    const out = await tx(async c => {
      if (b.order_id && !(await c.query(`SELECT 1 FROM orders WHERE id=$1 AND user_id=$2`, [b.order_id, req.user.id])).rows[0]) return { code: 400, error: 'order_not_found' };
      if (Number((await c.query(`SELECT count(*) n FROM amc_requests WHERE user_id=$1 AND status IN ('open','in_review')`, [req.user.id])).rows[0].n) >= MAX_OPEN_REQUESTS) return { code: 409, error: 'too_many_open_requests' };
      const number = `SRTS-AMCR-${cy()}-${await nextNo(c, 'amcr-cy-' + cy(), 5)}`;
      const id = (await c.query(`INSERT INTO amc_requests(number,user_id,order_id,devices,location,preferred_start,notes) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING id`, [number, req.user.id, b.order_id ?? null, b.devices, b.location ?? null, b.preferred_start ?? null, b.notes ?? null])).rows[0].id;
      await audit(c, req.user.id, 'amc.request', 'amc_request', id, { number });
      if (config.supportEmail) await c.query('INSERT INTO outbox(to_email,subject,body,link,reply_to,dedupe_key) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT (dedupe_key) WHERE dedupe_key IS NOT NULL DO NOTHING',
        [config.supportEmail, `New AMC request ${number} from ${req.user.email.slice(0, 80)}`, `A customer has asked for an AMC. This is a request, not a contract; free first-year AMC applies only to installations that took the end-to-end package.\nRequest: ${number}\nCustomer: ${req.user.email}\nEquipment: ${b.devices.slice(0, 300)}${b.location ? `\nLocation: ${b.location}` : ''}${b.preferred_start ? `\nPreferred start: ${b.preferred_start}` : ''}`, `${config.publicUrl}/admin/`, req.user.email, `amcreq:${id}`]);
      return { code: 201, id, number };
    });
    out.code === 201 ? res.status(201).json({ id: out.id, number: out.number }) : fail(res, out.code, out.error);
  }));
  app.post(`${V}/me/amc-requests/:id/cancel`, auth, customer, ah(async (req, res) => {
    if (!isId(req.params.id)) return fail(res, 404, 'not_found');
    const out = await tx(async c => {
      const r = (await c.query(`SELECT id, status FROM amc_requests WHERE id=$1 AND user_id=$2 FOR UPDATE`, [req.params.id, req.user.id])).rows[0]; if (!r) return { code: 404, error: 'not_found' };
      if (!['open', 'in_review'].includes(r.status)) return { code: 409, error: 'already_decided' };
      await c.query(`UPDATE amc_requests SET status='cancelled', updated_at=now() WHERE id=$1`, [r.id]); await audit(c, req.user.id, 'amc.request.cancel', 'amc_request', r.id); return { code: 200 };
    });
    out.code === 200 ? res.json({ ok: true }) : fail(res, out.code, out.error);
  }));

  // ---- staff: review AMC requests ----
  app.get(`${V}/admin/service/amc-requests`, need('service:read'), ah(async (req, res) => {
    const q = parse(z.object({ status: z.enum(['open', 'in_review', 'converted', 'declined', 'cancelled']).optional() }).strict(), req.query, res); if (!q) return;
    res.json({ items: (await pool.query(`SELECT r.id, r.number, coalesce(u.organisation,u.email) customer, u.email customer_email, r.order_id, r.devices, r.location, r.preferred_start::text preferred_start, r.notes, r.status, r.response, r.amc_id, a.number contract_number, r.created_at, r.updated_at
      FROM amc_requests r JOIN users u ON u.id=r.user_id LEFT JOIN amc_contracts a ON a.id=r.amc_id WHERE ($1::text IS NULL OR r.status=$1) ORDER BY (r.status IN ('open','in_review')) DESC, r.created_at DESC LIMIT 200`, [q.status ?? null])).rows });
  }));
  app.patch(`${V}/admin/service/amc-requests/:id`, need('service:write'), ah(async (req, res) => {
    if (!isId(req.params.id)) return fail(res, 404, 'not_found');
    const b = parse(z.object({ status: z.enum(['in_review', 'converted', 'declined']), response: txt(1000).optional(), amc_id: z.string().uuid().optional() }).strict(), req.body, res); if (!b) return;
    if (b.status === 'declined' && !b.response) return fail(res, 400, 'response_required'); if (b.status === 'converted' && !b.amc_id) return fail(res, 400, 'contract_required');
    const out = await tx(async c => {
      const r = (await c.query(`SELECT r.id, r.number, r.user_id, r.status, u.email FROM amc_requests r JOIN users u ON u.id=r.user_id WHERE r.id=$1 FOR UPDATE OF r`, [req.params.id])).rows[0]; if (!r) return { code: 404, error: 'not_found' };
      if (!['open', 'in_review'].includes(r.status)) return { code: 409, error: 'already_decided' };
      let num = null; if (b.status === 'converted') { const a = (await c.query(`SELECT number FROM amc_contracts WHERE id=$1 AND user_id=$2`, [b.amc_id, r.user_id])).rows[0]; if (!a) return { code: 400, error: 'contract_not_for_customer' }; num = a.number; }
      await c.query(`UPDATE amc_requests SET status=$2, response=coalesce($3,response), amc_id=$4, handled_by=$5, updated_at=now() WHERE id=$1`, [r.id, b.status, b.response ?? null, b.status === 'converted' ? b.amc_id : null, req.user.id]);
      await audit(c, req.user.id, 'amc.request.' + b.status, 'amc_request', r.id, { number: r.number });
      if (b.status !== 'in_review') await c.query('INSERT INTO outbox(to_email,subject,body,link,dedupe_key) VALUES($1,$2,$3,$4,$5) ON CONFLICT (dedupe_key) WHERE dedupe_key IS NOT NULL DO NOTHING',
        [r.email, `Your AMC request ${r.number} is now: ${b.status === 'converted' ? 'accepted' : 'not taken forward'}`, b.status === 'converted' ? `Your AMC request has been accepted and recorded as contract ${num}. You can see it under Warranty & AMC in your account.${b.response ? `\n\n${b.response}` : ''}` : `We are not able to take this AMC request forward.\n\n${b.response}`, `${config.publicUrl}/account/`, `amcreq-status:${r.id}:${b.status}`]);
      return { code: 200 };
    });
    out.code === 200 ? res.json({ ok: true }) : fail(res, out.code, out.error);
  }));
}
