// Database access shared by the solution-engineering handlers. `db` is a pool or a transaction client.
import { REQ_FLOW } from './engine.js';

export class HttpError extends Error { constructor(code, error, detail) { super(error); this.code = code; this.error = error; this.detail = detail; } }
export const bad = (error, detail) => new HttpError(400, error, detail);
export const notFound = () => new HttpError(404, 'not_found');
export const conflict = (error, detail) => new HttpError(409, error, detail);
export const forbidden = () => new HttpError(403, 'forbidden');
export const isId = s => typeof s === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);

// The published framework if there is one, otherwise the newest draft. Output always carries the version's status.
export async function activeFramework(db) {
  const r = await db.query(`SELECT * FROM framework_versions WHERE status IN ('published','draft','review','approved') ORDER BY (status='published') DESC, version DESC LIMIT 1`);
  return r.rows[0] || null;
}
export async function loadFramework(db, id) {
  const q = (t, ord = '') => db.query(`SELECT * FROM ${t} WHERE framework_id=$1 ${ord}`, [id]).then(r => r.rows);
  const [classes, resolutions, categories, templates, scenarios, architectures, refsRows] = await Promise.all([q('problem_classes', 'ORDER BY level, code'), q('resolutions', 'ORDER BY code'), q('product_categories', 'ORDER BY code'), q('bom_templates', 'ORDER BY tier, sort'), q('scenarios', 'ORDER BY code'), q('architecture_patterns', 'ORDER BY code'), q('framework_refs')]);
  const components = (await db.query(`SELECT c.* FROM resolution_components c JOIN resolutions r ON r.id=c.resolution_id WHERE r.framework_id=$1 AND c.status<>'deprecated'`, [id])).rows;
  const brands = (await db.query('SELECT * FROM brand_profiles ORDER BY display_name')).rows;
  const fw = (await db.query('SELECT * FROM framework_versions WHERE id=$1', [id])).rows[0];
  return { framework: fw, params: fw.parameters, classes, resolutions, components, categories, templates, scenarios, architectures, refs: Object.fromEntries(refsRows.map(r => [r.kind, r.data])), brands };
}
export const catalogue = async db => (await db.query(`SELECT sku,kind,section,brand,model,name,list_price_paise,availability,warranty,active FROM products WHERE active`)).rows;

export async function nextNo(c, key, prefix, width = 5) {
  const v = (await c.query('INSERT INTO counters(key,val) VALUES($1,1) ON CONFLICT(key) DO UPDATE SET val=counters.val+1 RETURNING val', [key])).rows[0].val;
  return `${prefix}${String(v).padStart(width, '0')}`;
}

// Append-only record of every human decision (and a mirror line in the general audit log).
export async function record(c, audit, { requirement_id = null, entity, entity_id, decision, from = null, to = null, actor, role = null, reason = null, control = null, detail = null }) {
  await c.query('INSERT INTO approval_records(requirement_id,entity,entity_id,decision,from_status,to_status,actor,actor_role,reason,compensating_control,detail) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)',
    [requirement_id, entity, entity_id ? String(entity_id) : null, decision, from, to, actor, role, reason, control, detail ? JSON.stringify(detail) : null]);
  await audit(c, actor, `solution.${entity}.${decision}`, entity, entity_id ? String(entity_id) : null, { requirement_id, from, to });
}
export async function setGate(c, requirement_id, gate, actor, evidence) {
  await c.query(`INSERT INTO requirement_gates(requirement_id,gate,status,passed_at,passed_by,evidence) VALUES($1,$2,'passed',now(),$3,$4) ON CONFLICT (requirement_id,gate) DO UPDATE SET status='passed',passed_at=now(),passed_by=$3,evidence=$4`, [requirement_id, gate, actor, evidence]);
}
export async function reopenGate(c, requirement_id, gate) { await c.query(`UPDATE requirement_gates SET status='open',passed_at=NULL,passed_by=NULL WHERE requirement_id=$1 AND gate=$2`, [requirement_id, gate]); }
export async function gatePassed(c, requirement_id, gate) { return !!(await c.query(`SELECT 1 FROM requirement_gates WHERE requirement_id=$1 AND gate=$2 AND status='passed'`, [requirement_id, gate])).rowCount; }

export async function moveRequirement(c, req, to, { force = false } = {}) {
  if (req.status === to) return;
  if (!force && !(REQ_FLOW[req.status] || []).includes(to)) throw conflict('invalid_transition', `${req.status} -> ${to}`);
  await c.query('UPDATE requirements SET status=$2,updated_at=now() WHERE id=$1', [req.id, to]); req.status = to;
}

export async function finishGate2(c, r, actor, evidence) { await setGate(c, r.id, 2, actor, evidence); await moveRequirement(c, r, 'design_approved'); }

export async function getRequirement(db, id, { lock = false } = {}) {
  if (!isId(id)) return null;
  return (await db.query(`SELECT r.*, l.number lead_number FROM requirements r JOIN leads l ON l.id=r.lead_id WHERE r.id=$1${lock ? ' FOR UPDATE OF r' : ''}`, [id])).rows[0] || null;
}
// Everything about a requirement for the internal workspace.
export async function bundle(db, id) {
  const req = await getRequirement(db, id); if (!req) return null;
  const q = (sql, p = [id]) => db.query(sql, p).then(r => r.rows);
  const [lead, facts, files, clar, crs, survey, cls, rca, sols, reports, gates, approvals] = await Promise.all([
    q('SELECT * FROM leads WHERE id=$1', [req.lead_id]).then(r => r[0]),
    q('SELECT f.*, u.email recorded_by_email FROM requirement_facts f LEFT JOIN users u ON u.id=f.recorded_by WHERE requirement_id=$1 ORDER BY created_at'),
    q('SELECT rf.file_id,rf.label,rf.created_at,f.name,f.mime,f.size_bytes,f.scan FROM requirement_files rf JOIN files f ON f.id=rf.file_id WHERE rf.requirement_id=$1 ORDER BY rf.created_at'),
    q('SELECT * FROM clarifications WHERE requirement_id=$1 ORDER BY asked_at'),
    q('SELECT id,version,status,content,content_sha256,created_at,sent_at,decided_at,approver_name,approver_role,decision_note FROM crs_versions WHERE requirement_id=$1 ORDER BY version'),
    q('SELECT * FROM survey_records WHERE requirement_id=$1').then(r => r[0] || null),
    q('SELECT * FROM classifications WHERE requirement_id=$1 ORDER BY item_no'),
    q('SELECT * FROM rca_records WHERE requirement_id=$1 ORDER BY created_at'),
    q('SELECT id,version,status,tier,architecture_code,framework_id,content,sizing,customer_visible,created_by,created_at,submitted_by,submitted_at,reviewed_by,reviewed_at,review_note,compensating_control,customer_decision,customer_decided_at,customer_approver_name,customer_approver_role,customer_decision_note,rfq_id FROM solutions WHERE requirement_id=$1 ORDER BY version'),
    q('SELECT id,version,solution_id,framework_id,created_at,content_sha256 FROM recommendation_reports WHERE requirement_id=$1 ORDER BY version'),
    q('SELECT gate,status,passed_at,evidence FROM requirement_gates WHERE requirement_id=$1 ORDER BY gate'),
    q('SELECT a.id,a.at,a.entity,a.decision,a.from_status,a.to_status,a.actor_role,a.reason,a.compensating_control,u.email actor_email FROM approval_records a LEFT JOIN users u ON u.id=a.actor WHERE a.requirement_id=$1 ORDER BY a.id'),
  ]);
  return { requirement: req, lead, facts, files, clarifications: clar, crs, survey, classifications: cls, rca, solutions: sols, reports, gates, approvals };
}
export const solutionLines = async (db, sid) => (await db.query('SELECT * FROM solution_bom_lines WHERE solution_id=$1 ORDER BY line_no', [sid])).rows;
export const solutionWithLines = async (db, sid) => { const s = (await db.query('SELECT * FROM solutions WHERE id=$1', [sid])).rows[0]; return s ? { ...s, lines: await solutionLines(db, s.id) } : null; };
