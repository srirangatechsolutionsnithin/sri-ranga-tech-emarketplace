import { FREQ, FREQ_LABEL, nextRun, periodFor, sendReport } from '../reportSchedule.js';
// Staff-managed report emails. Everything needs report:read (the same permission as the Reports screen). A person manages their own schedules; a super admin manages all.
// Emails carry the summary figures only (never margin or supplier spend) and go out through the normal outbox, so they need the mail sender (`npm run mail`) running.
const MAX_SCHEDULES = 10;
export function mountReportScheduleRoutes(app, { need, fail, parse, ah, z, V, pool, tx, audit, ymd, config, buildReport }) {
  const emails = z.array(z.string().trim().toLowerCase().email().max(254)).min(1).max(5).refine(a => new Set(a).size === a.length, 'duplicate_recipient');
  const nm = z.string().trim().min(1).max(60).refine(v => !/[\u0000-\u001f\u007f]/.test(v), 'bad_name'); // one line, no control characters: it goes into the email body
  const freq = z.enum(FREQ), isId = s => z.string().uuid().safeParse(s).success;
  const link = `${config.publicUrl}/admin/`;
  const mine = (req, id) => pool.query(`SELECT * FROM report_schedules WHERE id=$1 AND ($2 OR created_by=$3)`, [id, req.user.role === 'super_admin', req.user.id]).then(r => r.rows[0]);
  const range = (b, res) => { // same limits as the Reports screen
    const p = b.from && b.to ? { from: b.from, to: b.to } : null; if (!p) return null;
    if (p.from > p.to) { fail(res, 400, 'bad_range'); return false; } if ((Date.parse(p.to) - Date.parse(p.from)) / 86400000 > 366) { fail(res, 400, 'range_too_long'); return false; } return p;
  };

  app.get(`${V}/admin/report-schedules`, need('report:read'), ah(async (req, res) => {
    const rows = (await pool.query(`SELECT s.id, s.frequency, s.recipients, s.active, s.next_run_at, s.last_run_at, s.last_period, s.last_status, s.attach_csv, s.name, u.email created_by_email FROM report_schedules s JOIN users u ON u.id=s.created_by WHERE $1 OR s.created_by=$2 ORDER BY s.created_at`, [req.user.role === 'super_admin', req.user.id])).rows;
    res.json({ items: rows.map(r => ({ ...r, label: FREQ_LABEL[r.frequency] })), frequencies: FREQ.map(f => ({ id: f, label: FREQ_LABEL[f] })), my_email: req.user.email });
  }));

  app.post(`${V}/admin/report-schedules`, need('report:read'), ah(async (req, res) => {
    const b = parse(z.object({ frequency: freq, recipients: emails.optional(), attach_csv: z.boolean().default(true), name: nm.optional() }).strict(), req.body, res); if (!b) return;
    const out = await tx(async c => {
      if (Number((await c.query(`SELECT count(*) n FROM report_schedules WHERE created_by=$1`, [req.user.id])).rows[0].n) >= MAX_SCHEDULES) return { code: 409, error: 'too_many_schedules' };
      const r = (await c.query(`INSERT INTO report_schedules(created_by,frequency,recipients,next_run_at,attach_csv,name) VALUES($1,$2,$3,$4,$5,$6) RETURNING id, next_run_at`, [req.user.id, b.frequency, b.recipients ?? [req.user.email.toLowerCase()], nextRun(b.frequency), b.attach_csv, b.name ?? null])).rows[0];
      await audit(c, req.user.id, 'report.schedule.create', 'report_schedule', r.id, { frequency: b.frequency }); return { code: 201, body: r };
    });
    out.code === 201 ? res.status(201).json(out.body) : fail(res, out.code, out.error);
  }));

  app.patch(`${V}/admin/report-schedules/:id`, need('report:read'), ah(async (req, res) => {
    if (!isId(req.params.id)) return fail(res, 404, 'not_found');
    const b = parse(z.object({ active: z.boolean().optional(), frequency: freq.optional(), recipients: emails.optional(), attach_csv: z.boolean().optional(), name: nm.nullable().optional() }).strict().refine(x => Object.keys(x).length > 0, 'nothing_to_change'), req.body, res); if (!b) return;
    const s = await mine(req, req.params.id); if (!s) return fail(res, 404, 'not_found');
    const f = b.frequency ?? s.frequency, resume = b.active === true && !s.active, retime = b.frequency !== undefined && b.frequency !== s.frequency;
    await pool.query(`UPDATE report_schedules SET active=$2, frequency=$3, recipients=$4, next_run_at=$5, last_status=CASE WHEN $6 THEN NULL ELSE last_status END, attach_csv=$7, name=$8 WHERE id=$1`,
      [s.id, b.active ?? s.active, f, b.recipients ?? s.recipients, resume || retime ? nextRun(f) : s.next_run_at, resume, b.attach_csv ?? s.attach_csv, b.name !== undefined ? b.name : s.name]);
    await audit(pool, req.user.id, 'report.schedule.update', 'report_schedule', s.id, { changed: Object.keys(b) }); res.json({ ok: true });
  }));

  app.delete(`${V}/admin/report-schedules/:id`, need('report:read'), ah(async (req, res) => {
    if (!isId(req.params.id)) return fail(res, 404, 'not_found');
    const s = await mine(req, req.params.id); if (!s) return fail(res, 404, 'not_found');
    await pool.query(`DELETE FROM report_schedules WHERE id=$1`, [s.id]); await audit(pool, req.user.id, 'report.schedule.delete', 'report_schedule', s.id, {}); res.json({ ok: true });
  }));

  // Send now: this schedule's report to its own recipients. Defaults to the last complete period for its frequency; a from/to range can be given instead.
  app.post(`${V}/admin/report-schedules/:id/send`, need('report:read'), ah(async (req, res) => {
    if (!isId(req.params.id)) return fail(res, 404, 'not_found');
    const b = parse(z.object({ from: ymd.optional(), to: ymd.optional() }).strict(), req.body ?? {}, res); if (!b) return;
    const s = await mine(req, req.params.id); if (!s) return fail(res, 404, 'not_found');
    const r = range(b, res); if (r === false) return; const p = r || periodFor(s.frequency);
    const n = await tx(async c => { const k = await sendReport(c, { build: buildReport, ...p, recipients: s.recipients, label: FREQ_LABEL[s.frequency], link, attach: s.attach_csv, name: s.name }); await audit(c, req.user.id, 'report.schedule.send', 'report_schedule', s.id, { ...p, recipients: k }); return k; });
    res.json({ queued: n, from: p.from, to: p.to });
  }));

  // One-off: email the report for a chosen range to chosen people (default: the person asking).
  app.post(`${V}/admin/reports/email`, need('report:read'), ah(async (req, res) => {
    const b = parse(z.object({ from: ymd, to: ymd, recipients: emails.optional(), attach_csv: z.boolean().default(true) }).strict(), req.body, res); if (!b) return;
    const p = range(b, res); if (p === false) return;
    const to = b.recipients ?? [req.user.email.toLowerCase()];
    const n = await tx(async c => { const k = await sendReport(c, { build: buildReport, ...p, recipients: to, label: 'On-demand', link, attach: b.attach_csv }); await audit(c, req.user.id, 'report.email', 'report', null, { ...p, recipients: k, csv: b.attach_csv }); return k; });
    res.json({ queued: n, from: p.from, to: p.to });
  }));
}
