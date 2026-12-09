// Customer network assessments: save the answers and the preliminary summary built from them (src/assessment.js). Owner-only; other customers' records answer 404.
import { buildSummary, planText } from '../assessment.js';
export function mountAssessmentRoutes(app, { auth, fail, parse, ah, z, V, pool, tx, audit, nextNo, cy }) {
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
      await audit(c, req.user.id, 'assessment.create', 'network_assessment', row, { number }); return { id: row, number };
    });
    res.status(201).json({ ...r, summary, plan_text: planText(r.number, summary) });
  }));
  app.get(`${V}/me/assessments`, auth, customer, ah(async (req, res) => {
    res.json({ items: (await pool.query('SELECT id,number,org_name,users_count,locations,budget_range,created_at FROM network_assessments WHERE user_id=$1 ORDER BY created_at DESC LIMIT 100', [req.user.id])).rows });
  }));
  app.get(`${V}/me/assessments/:id`, auth, customer, ah(async (req, res) => {
    const id = req.params.id; if (!/^[0-9a-f-]{36}$/i.test(id)) return fail(res, 404, 'not_found');
    const a = (await pool.query('SELECT id,number,org_name,users_count,locations,floors,preferred_date::text AS preferred_date,created_at,summary FROM network_assessments WHERE id=$1 AND user_id=$2', [id, req.user.id])).rows[0];
    a ? res.json({ ...a, plan_text: planText(a.number, a.summary) }) : fail(res, 404, 'not_found');
  }));
}
