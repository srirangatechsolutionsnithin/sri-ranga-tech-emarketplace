import fs from 'node:fs'; import path from 'node:path'; import crypto from 'node:crypto';
import { SOURCES, EXTERNAL_SOURCES } from './sources.js';
import { CATEGORIES } from './audit.js';
import { encrypt } from '../crypto.js';
import { DOCUMENT_ISSUER, issuerTaxIds } from '../documents/identity.js';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i, TOKEN = /^[A-Za-z0-9._:-]{1,120}$/;
export function validateScope(s) {
  const from = new Date(s?.from), to = new Date(s?.to);
  if (isNaN(from) || isNaN(to) || from >= to) throw Object.assign(new Error('invalid_time_range'), { code: 'invalid_time_range' });
  const out = { from: from.toISOString(), to: to.toISOString() };
  if (s.categories?.length) { if (!s.categories.every(c => CATEGORIES.includes(c))) throw Object.assign(new Error('invalid_category'), { code: 'invalid_category' }); out.categories = [...new Set(s.categories)]; }
  if (s.userId) { if (!UUID.test(s.userId)) throw Object.assign(new Error('invalid_user'), { code: 'invalid_user' }); out.userId = s.userId; }
  for (const k of ['requestId', 'correlationId', 'provider', 'providerRef']) if (s[k]) { if (!TOKEN.test(s[k])) throw Object.assign(new Error('invalid_' + k), { code: 'invalid_' + k }); out[k] = s[k]; }
  return out;
}
const ist = d => new Date(d.getTime() + 330 * 60000).toISOString().replace('Z', '+05:30');
const csvCell = v => { if (v == null) return ''; let s = typeof v === 'object' ? JSON.stringify(v) : String(v); if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
// Writes a file while hashing it; if a key is given the plaintext never touches the disk (AES-256-GCM, tag patched into the header at close).
class OutFile {
  constructor(dir, name, key, keyId) {
    this.name = name; this.plain = crypto.createHash('sha256'); this.bytes = 0; this.key = key;
    if (key) {
      this.path = path.join(dir, name + '.enc'); this.fd = fs.openSync(this.path, 'w', 0o600); this.enc = crypto.createHash('sha256');
      const iv = crypto.randomBytes(12); this.c = crypto.createCipheriv('aes-256-gcm', key, iv);
      this.head = Buffer.concat([Buffer.from('SRX1'), Buffer.from([keyId & 255]), iv, Buffer.alloc(16)]); this.pos = 0; this.raw(this.head);
    } else { this.path = path.join(dir, name); this.fd = fs.openSync(this.path, 'w', 0o600); }
  }
  raw(b) { fs.writeSync(this.fd, b); if (this.enc) this.enc.update(b); }
  write(s) { const b = Buffer.isBuffer(s) ? s : Buffer.from(s); this.plain.update(b); this.bytes += b.length; if (this.c) { const o = this.c.update(b); if (o.length) this.raw(o); } else fs.writeSync(this.fd, b); }
  close() {
    if (this.c) { const o = this.c.final(); if (o.length) this.raw(o); const tag = this.c.getAuthTag(); fs.writeSync(this.fd, tag, 0, 16, 17); }
    fs.closeSync(this.fd);
    const stored = fs.statSync(this.path);
    return { file: path.basename(this.path), plaintext_name: this.name, plaintext_bytes: this.bytes, plaintext_sha256: this.plain.digest('hex'), stored_bytes: stored.size, encrypted: !!this.key,
      stored_sha256: crypto.createHash('sha256').update(fs.readFileSync(this.path)).digest('hex') };
  }
}
async function* pages(db, sql, params, pageSize) { // keyset paging on audit_events.id
  let last = 0; for (;;) { const r = (await db.query(sql, [...params, last, pageSize])).rows; if (!r.length) return; yield r; last = r[r.length - 1].id; if (r.length < pageSize) return; }
}
export async function runExport({ db, scope: rawScope, outDir, exportId = crypto.randomUUID(), reference = null, authority = null, key = null, keyId = 1, requireEncryption = true, pageSize = 5000, now = () => new Date(), sources = SOURCES, externalSources = EXTERNAL_SOURCES, makePdf = true }) {
  const scope = validateScope(rawScope);
  if (requireEncryption && !key) throw Object.assign(new Error('encryption_key_required'), { code: 'encryption_key_required' });
  const dir = path.join(outDir, exportId); fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const started = now(), files = [], gaps = [], counts = {}, notes = [];
  const cat = {}, sev = {}, out = {}, types = {}; let first = null, last = null, minId = null, maxId = null;

  // 1) audit_events (always included)
  const w = new OutFile(dir, 'audit_events.json', key, keyId), cw = new OutFile(dir, 'audit_events.csv', key, keyId);
  const COLS = ['id', 'event_id', 'at', 'category', 'event_type', 'severity', 'actor_id', 'actor_role', 'session_ref', 'source_ip', 'user_agent', 'request_id', 'correlation_id', 'target_type', 'target_id', 'action', 'outcome', 'provider', 'provider_ref', 'error_code', 'environment', 'component', 'detail', 'prev_hash', 'hash'];
  cw.write(COLS.join(',') + '\n'); w.write('[\n');
  const where = ['at >= $1', 'at < $2'], params = [scope.from, scope.to];
  const add = (cond, v) => { params.push(v); where.push(cond.replaceAll('?', '$' + params.length)); }; // the same placeholder may appear more than once
  if (scope.categories) add('category = ANY(?::text[])', '{' + scope.categories.join(',') + '}');
  if (scope.userId) add("(actor_id::text = ? OR (target_type = 'user' AND target_id = ?))", scope.userId);
  if (scope.requestId) add('request_id = ?', scope.requestId); if (scope.correlationId) add('correlation_id = ?', scope.correlationId);
  if (scope.provider) add('provider = ?', scope.provider); if (scope.providerRef) add('provider_ref = ?', scope.providerRef);
  const n = params.length, sql = `SELECT ${COLS.join(',')} FROM audit_events WHERE ${where.join(' AND ')} AND id > $${n + 1} ORDER BY id LIMIT $${n + 2}`;
  let rows = 0, firstRow = true;
  for await (const page of pages(db, sql, params, pageSize)) for (const r of page) {
    rows++; w.write((firstRow ? '' : ',\n') + JSON.stringify(r)); firstRow = false; cw.write(COLS.map(c => csvCell(r[c])).join(',') + '\n');
    cat[r.category] = (cat[r.category] || 0) + 1; sev[r.severity] = (sev[r.severity] || 0) + 1; out[r.outcome] = (out[r.outcome] || 0) + 1; types[r.event_type] = (types[r.event_type] || 0) + 1;
    first ??= r.at; last = r.at; minId ??= r.id; maxId = r.id;
  }
  w.write('\n]\n'); files.push(w.close(), cw.close()); counts.audit_events = rows;

  // 2) domain sources: never silently skipped
  for (const s of sources) {
    if (scope.categories && !scope.categories.includes(s.category)) { notes.push({ source: s.name, note: 'not included: category filter' }); continue; }
    try {
      const have = (await db.query('SELECT to_regclass($1) AS t', ['public.' + s.table])).rows[0]?.t; if (!have) { gaps.push({ source: s.name, reason: 'table_not_present', detail: 'migration not applied in this environment' }); continue; }
      const p = [scope.from, scope.to], cond = [`${s.time} >= $1`, `${s.time} < $2`], applied = ['time_range'], skippedFilters = [];
      const f = (col, v, label) => { if (!v) return; if (col) { p.push(v); cond.push(`${col} = $${p.length}`); applied.push(label); } else skippedFilters.push(label); };
      f(s.user, scope.userId, 'userId'); f(s.provider, scope.provider, 'provider'); f(s.providerRef, scope.providerRef, 'providerRef'); f(s.correlation, scope.correlationId, 'correlationId'); f(s.request, scope.requestId, 'requestId');
      if (skippedFilters.length) { notes.push({ source: s.name, note: 'filter(s) not applicable to this source, included without them: ' + skippedFilters.join(', ') }); }
      const q = `SELECT ${s.cols.join(', ')} FROM ${s.table} WHERE ${cond.join(' AND ')} ORDER BY ${s.order} LIMIT $${p.length + 1} OFFSET $${p.length + 2}`;
      const sw = new OutFile(dir, s.name + '.json', key, keyId); sw.write('[\n'); let c = 0, off = 0, fr = true;
      for (;;) { const r = (await db.query(q, [...p, pageSize, off])).rows; for (const row of r) { sw.write((fr ? '' : ',\n') + JSON.stringify(row)); fr = false; c++; } if (r.length < pageSize) break; off += pageSize; }
      sw.write('\n]\n'); files.push(sw.close()); counts[s.name] = c;
    } catch (e) { gaps.push({ source: s.name, reason: 'query_failed', detail: String(e.message).slice(0, 200) }); }
  }
  for (const e of externalSources) gaps.push({ source: e.name, reason: 'external_not_collected_by_this_export', detail: e.note });

  // 3) chain verification over the exported id range
  let chain = { checked: 0, first_bad_id: null, from_id: minId, to_id: maxId, status: 'no_events' };
  if (minId != null) { const v = (await db.query('SELECT checked, first_bad_id FROM audit_verify_chain($1,$2)', [minId, maxId])).rows[0]; chain = { ...v, from_id: minId, to_id: maxId, status: v.first_bad_id == null ? 'intact' : 'BROKEN' };
    chain.head_hash = (await db.query('SELECT hash FROM audit_events WHERE id=$1', [maxId])).rows[0]?.hash; }
  if (chain.status === 'BROKEN') gaps.push({ source: 'audit_events', reason: 'chain_broken', detail: 'first bad id ' + chain.first_bad_id });

  // 4) incident summary (text always; PDF when pdfkit is available)
  const gen = now();
  const top = Object.entries(types).sort((a, b) => b[1] - a[1]).slice(0, 15);
  const kv = o => Object.entries(o).map(([k, v]) => `  ${k}: ${v}`).join('\n') || '  (none)';
  const summary = [`INCIDENT / EVIDENCE SUMMARY`, `Export id: ${exportId}`, `Request reference: ${reference ?? '-'}`, `Requesting authority: ${authority ?? '-'}`, '',
    `Period (UTC): ${scope.from} to ${scope.to}`, `Period (IST): ${ist(new Date(scope.from))} to ${ist(new Date(scope.to))}`, `Filters: ${JSON.stringify({ ...scope, from: undefined, to: undefined })}`,
    `Generated: ${gen.toISOString()} (IST ${ist(gen)})`, '', `Audit events included: ${rows}`, `First event: ${first ?? '-'}   Last event: ${last ?? '-'}`, 'By category:', kv(cat), 'By severity:', kv(sev), 'By outcome:', kv(out),
    'Most frequent event types:', top.map(([k, v]) => `  ${k}: ${v}`).join('\n') || '  (none)', '', `Hash chain over exported range: ${chain.status} (checked ${chain.checked})`, '',
    'Rows per source:', kv(counts), '', 'SOURCE GAPS (not silently omitted):', gaps.map(g => `  - ${g.source}: ${g.reason}${g.detail ? ' - ' + g.detail : ''}`).join('\n') || '  none',
    notes.length ? '\nNotes:\n' + notes.map(x => `  - ${x.source}: ${x.note}`).join('\n') : '', '', 'Interpretation: counts are of recorded events only. Absence of an event is not proof it did not occur.'].join('\n');
  const tw = new OutFile(dir, 'INCIDENT_SUMMARY.txt', key, keyId); tw.write(summary + '\n'); files.push(tw.close());
  if (makePdf) {
    try {
      const { default: PDFDocument } = await import('pdfkit'); const chunks = []; const doc = new PDFDocument({ margin: 48, size: 'A4' }); doc.on('data', c => chunks.push(c));
      const done = new Promise(r => doc.on('end', r)); doc.font('Helvetica-Bold').fontSize(14).text('Sri Ranga Tech Solutions - Evidence Summary'); doc.font('Helvetica').fontSize(9).text(DOCUMENT_ISSUER.displayName).text(issuerTaxIds); doc.moveDown().font('Courier').fontSize(8).text(summary); doc.end(); await done;
      const pw = new OutFile(dir, 'INCIDENT_SUMMARY.pdf', key, keyId); pw.write(Buffer.concat(chunks)); files.push(pw.close());
    } catch (e) { gaps.push({ source: 'incident_summary_pdf', reason: 'pdf_not_generated', detail: String(e.code || e.message).slice(0, 120) }); }
  }
  const manifest = { manifest_version: 1, export_id: exportId, reference, authority, generated_at_utc: gen.toISOString(), generated_at_ist: ist(gen), started_at_utc: started.toISOString(), scope, row_counts: counts, files, chain, gaps, notes,
    encrypted: !!key, key_id: key ? keyId : null, csv_note: 'CSV cells that begin with = + - @ are prefixed with an apostrophe to prevent spreadsheet formula injection; the JSON files are authoritative.' };
  const mtext = JSON.stringify(manifest, null, 2), msha = crypto.createHash('sha256').update(mtext).digest('hex');
  if (key) fs.writeFileSync(path.join(dir, 'MANIFEST.json.enc'), encrypt(mtext, key, keyId), { mode: 0o600 }); else fs.writeFileSync(path.join(dir, 'MANIFEST.json'), mtext, { mode: 0o600 });
  fs.writeFileSync(path.join(dir, 'MANIFEST.sha256'), `${msha}  MANIFEST.json (plaintext)\n`, { mode: 0o600 });
  return { exportId, dir, manifest, manifestSha256: msha, gaps };
}
// Re-hash every stored file and compare with the manifest. Used before delivery to prove nothing changed after collection.
export function verifyExportDir(dir, manifest) {
  const bad = [];
  for (const f of manifest.files) { const p = path.join(dir, f.file); if (!fs.existsSync(p)) { bad.push({ file: f.file, problem: 'missing' }); continue; } if (crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex') !== f.stored_sha256) bad.push({ file: f.file, problem: 'hash_mismatch' }); }
  return { ok: bad.length === 0, bad };
}
