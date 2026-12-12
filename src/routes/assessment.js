// Customer network assessments: save the answers and the preliminary summary built from them (src/assessment.js). Other customers' records answer 404.
// Organisation members who can read requests (rfq:read) can also READ each other's assessments, like requests and quotations; only the person who made one can edit or delete it,
// and what a member kept private when joining stays private (org_row_visible, migration 041).
import { buildSummary, planText } from '../assessment.js';
export function mountAssessmentRoutes(app, { auth, fail, parse, ah, z, V, pool, tx, audit, nextNo, cy, config, need, scoped }) {
  const customer = (req, res, next) => req.user.role === 'customer' ? next() : fail(res, 403, 'forbidden');
  const t = (max, min = 0) => z.string().trim().min(min).max(max).optional();
  const body = z.object({
    org_name: z.string().trim().min(1).max(200), users_count: z.number().int().min(1).max(100000), locations: z.number().int().min(1).max(1000), floors: z.number().int().min(1).max(200),
    internet: t(500), router_firewall: t(300), switches: t(300), wifi_problems: t(1000), outages: t(1000), security_concerns: t(1000), cctv_cameras: z.number().int().min(0).max(5000).default(0), cctv_notes: t(500), server_needs: t(1000),
    budget_range: z.enum(['under_1l', '1l_5l', '5l_15l', '15l_50l', 'above_50l', 'not_sure']), preferred_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(s => !Number.isNaN(Date.parse(s + 'T00:00:00Z')), 'date').optional(),
  }).strict();
  const COLS = 'internet,router_firewall,switches,wifi_problems,outages,security_concerns,cctv_notes,server_needs';
  app.post(`${V}/me/assessments`, auth, customer, ah(async (req, res) => {
    const b = parse(body, req.body, res); if (!b) return;
    const summary = buildSummary(b);
    const r = await tx(async c => {
      const number = `SRTS-NA-${cy()}-${await nextNo(c, 'na-cy-' + cy(), 5)}`;
      const row = (await c.query(`INSERT INTO network_assessments(number,user_id,org_name,users_count,locations,floors,${COLS},cctv_cameras,budget_range,preferred_date,summary) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18) RETURNING id`,
        [number, req.user.id, b.org_name, b.users_count, b.locations, b.floors, ...COLS.split(',').map(k => b[k] || null), b.cctv_cameras, b.budget_range, b.preferred_date ?? null, summary])).rows[0].id;
      await audit(c, req.user.id, 'assessment.create', 'network_assessment', row, { number });
      if (config.supportEmail) { // tell the business mailbox (SUPPORT_EMAIL), once per assessment; Reply-To is the customer
        const one = v => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, 400), lines = [`Reference: ${number}`, `Customer: ${req.user.email}`, ...summary.provided.map(p => `${p.label}: ${one(p.value)}`), ...summary.equipment.map((e, i) => `Estimate ${i + 1}: ${one(e.item)}: ${one(e.quantity)}`)];
        await c.query('INSERT INTO outbox(to_email,subject,body,link,reply_to,dedupe_key) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT (dedupe_key) WHERE dedupe_key IS NOT NULL DO NOTHING',
          [config.supportEmail, `New network assessment ${number} from ${one(req.user.email).slice(0, 80)}`, `A customer has completed a network assessment. The estimates below are planning figures, not survey results.\n${lines.join('\n')}`, `${config.publicUrl}/admin/`, req.user.email, `assessment-staff:${row}`]);
      }
      return { id: row, number };
    });
    res.status(201).json({ ...r, summary, plan_text: planText(r.number, summary) });
  }));
  app.get(`${V}/me/assessments`, auth, customer, ah(async (req, res) => {
    const ids = await scoped(req, 'rfq:read');
    res.json({ items: (await pool.query(`SELECT a.id,a.number,a.org_name,a.users_count,a.locations,a.budget_range,a.created_at,(a.user_id=$2) AS mine,CASE WHEN a.user_id=$2 THEN NULL ELSE coalesce(nullif(u.full_name,''),u.email) END AS by FROM network_assessments a JOIN users u ON u.id=a.user_id WHERE a.user_id = ANY($1::uuid[]) AND org_row_visible(a.user_id, a.created_at, $1::uuid[]) ORDER BY a.created_at DESC LIMIT 100`, [ids, req.user.id])).rows });
  }));
  app.get(`${V}/me/assessments/:id`, auth, customer, ah(async (req, res) => {
    const id = req.params.id; if (!/^[0-9a-f-]{36}$/i.test(id)) return fail(res, 404, 'not_found');
    const ids = await scoped(req, 'rfq:read'), a = (await pool.query(`SELECT id,(user_id=$3) AS mine,number,org_name,users_count,locations,floors,internet,router_firewall,switches,wifi_problems,outages,security_concerns,cctv_cameras,cctv_notes,server_needs,budget_range,preferred_date::text AS preferred_date,created_at,summary FROM network_assessments WHERE id=$1 AND user_id = ANY($2::uuid[]) AND org_row_visible(user_id, created_at, $2::uuid[])`, [id, ids, req.user.id])).rows[0];
    a ? res.json({ ...a, plan_text: planText(a.number, a.summary) }) : fail(res, 404, 'not_found');
  }));
  const idOk = id => /^[0-9a-f-]{36}$/i.test(id);
  // Edit: same validation as create; the summary is rebuilt from the new answers; the number stays. The business is not emailed again (it already has the first notice).
  app.put(`${V}/me/assessments/:id`, auth, customer, ah(async (req, res) => {
    const id = req.params.id; if (!idOk(id)) return fail(res, 404, 'not_found');
    const b = parse(body, req.body, res); if (!b) return;
    const summary = buildSummary(b);
    const r = await tx(async c => {
      const cur = (await c.query('SELECT number FROM network_assessments WHERE id=$1 AND user_id=$2 FOR UPDATE', [id, req.user.id])).rows[0]; if (!cur) return null;
      await c.query(`UPDATE network_assessments SET org_name=$3,users_count=$4,locations=$5,floors=$6,${COLS.split(',').map((k, i) => `${k}=$${7 + i}`).join(',')},cctv_cameras=$15,budget_range=$16,preferred_date=$17,summary=$18 WHERE id=$1 AND user_id=$2`,
        [id, req.user.id, b.org_name, b.users_count, b.locations, b.floors, ...COLS.split(',').map(k => b[k] || null), b.cctv_cameras, b.budget_range, b.preferred_date ?? null, summary]);
      await audit(c, req.user.id, 'assessment.update', 'network_assessment', id, { number: cur.number }); return cur;
    });
    r ? res.json({ id, number: r.number, summary, plan_text: planText(r.number, summary) }) : fail(res, 404, 'not_found');
  }));
  // Delete: the customer removes their own record. (An email the business already received stays in the mailbox.)
  app.delete(`${V}/me/assessments/:id`, auth, customer, ah(async (req, res) => {
    const id = req.params.id; if (!idOk(id)) return fail(res, 404, 'not_found');
    const n = await tx(async c => { const d = await c.query('DELETE FROM network_assessments WHERE id=$1 AND user_id=$2 RETURNING number', [id, req.user.id]); if (d.rowCount) await audit(c, req.user.id, 'assessment.delete', 'network_assessment', id, { number: d.rows[0].number }); return d.rowCount; });
    n ? res.status(204).end() : fail(res, 404, 'not_found');
  }));
  // Staff view (read-only): newest first, with the customer's email and the saved summary. Same permission as the customer and organisation lists.
  app.get(`${V}/admin/assessments`, need('customer:read'), ah(async (req, res) => {
    res.json({ items: (await pool.query(`SELECT a.id,a.number,a.org_name,a.users_count,a.locations,a.floors,a.budget_range,a.preferred_date::text AS preferred_date,a.created_at,a.summary,u.email AS customer_email FROM network_assessments a JOIN users u ON u.id=a.user_id ORDER BY a.created_at DESC LIMIT 100`)).rows });
  }));
}
