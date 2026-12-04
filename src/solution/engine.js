// Solution engineering engine: deterministic, explainable, and free of I/O. Everything it needs (taxonomy,
// keywords, discovery questions, sizing and scoring parameters, rules) is passed in from the versioned
// framework tables; nothing about the framework is hard-coded here. Output is a PROPOSAL for human review.

const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const kwRe = k => new RegExp(`(?<![a-z0-9])${esc(k).replace(/\\-/g, '[- ]?').replace(/ /g, '[\\s-]+')}(?![a-z0-9])`, 'i');
const num = v => { if (v === null || v === undefined || String(v).trim() === '') return null; const n = Number(String(v).replace(/,/g, '')); return Number.isFinite(n) ? n : null; };
const quote = (text, m, w = 40) => text.slice(Math.max(0, m.index - w), Math.min(text.length, m.index + m[0].length + w)).replace(/\s+/g, ' ').trim();

export const SOURCES = ['customer_provided', 'discovery_observation', 'survey_observation', 'verified_fact', 'assumption', 'unverified'];
export const CONFIDENCE_NOTE = 'Confidence describes how well the evidence supports the classification. It is not proof of technical correctness and every classification needs human review.';

export function splitStatements(text) {
  return String(text || '').split(/\n+|(?<=[.!?;])\s+|\s+(?:and also|also|moreover)\s+/i).map(s => s.trim().replace(/^[-*•\d.)\s]+/, '')).filter(s => s.length >= 8).slice(0, 40);
}

// Facts found in the customer's own words. They are customer-provided and unverified until a survey confirms them.
export function extractFacts(text) {
  const t = String(text || ''), out = {};
  const pick = (key, re, f = m => num(m[1])) => { const m = re.exec(t); if (m) { const v = f(m); if (v !== null && v !== '') out[key] = { value: v, quote: quote(t, m), source: 'customer_provided' }; } };
  pick('users_now', /(\d{1,5})\s*\+?\s*(?:users?|staff|employees?|people|persons|seats|members|students|teachers)/i);
  pick('floors', /(\d{1,3})\s*(?:floors?|storeys?|stories|levels?)/i);
  pick('sites', /(\d{1,3})\s*(?:sites?|branches|offices|locations|campuses|buildings)/i);
  pick('camera_count', /(\d{1,4})\s*(?:cctv\s*)?cameras?/i);
  pick('area_sqft', /(\d[\d,]*)\s*(?:sq\.?\s*ft|sqft|square\s*feet)/i);
  pick('isp_count', /(\d)\s*isps?/i);
  pick('budget_ceiling', /(?:budget(?:\s*of)?|up\s*to|within)\s*(?:rs\.?|inr|₹)?\s*([\d,.]+\s*(?:lakhs?|lacs?|crores?|k)?)/i, m => m[1].trim());
  return out;
}

export function discoveryQuestions(refs, codes = []) {
  const dq = refs?.discovery_questions || { general: [], by_class: {} };
  const seen = new Set(), list = [];
  for (const q of [...dq.general, ...codes.flatMap(c => dq.by_class?.[c] || [])]) if (!seen.has(q.key)) { seen.add(q.key); list.push(q); }
  return list;
}
const answered = (a, k) => a && a[k] !== undefined && a[k] !== null && String(a[k]).trim() !== '';
export const missingFor = (code, answers, refs) => (refs?.discovery_questions?.by_class?.[code] || []).filter(q => q.required && !answered(answers, q.key));

// classes: level-2 problem_classes rows (code,name,layer,keywords,...). params: framework_versions.parameters.classification.
export function classify({ text, answers = {}, classes, refs, params }) {
  const cfg = { high_min_score: 4, low_max_score: 2, dominance_ratio: 1.5, secondary_min_score: 1, phrase_weight: 2, word_weight: 1, rules: [], ...(params || {}) };
  const l2 = classes.filter(c => c.level === 2 && c.status !== 'deprecated');
  const compiled = l2.map(c => ({ c, kws: (c.keywords || []).map(k => ({ k, re: kwRe(k), w: /[\s-]/.test(k) ? cfg.phrase_weight : cfg.word_weight })) }));
  const items = splitStatements(text).map((statement, i) => {
    const scores = compiled.map(({ c, kws }) => {
      const hits = []; let score = 0;
      for (const { k, re, w } of kws) { const m = re.exec(statement); if (m) { hits.push({ keyword: k, quote: quote(statement, m) }); score += w; } }
      return { code: c.code, name: c.name, layer: c.layer, score, hits };
    }).filter(s => s.score > 0).sort((a, b) => b.score - a.score || a.code.localeCompare(b.code));
    const fired = cfg.rules.filter(r => r.if_all.every(p => new RegExp(p, 'i').test(statement)));
    const asks = []; let primary = scores[0] || null; const extraSecondary = [];
    for (const r of fired) {
      const forced = l2.find(c => c.code === r.primary);
      if (forced && (!primary || primary.code !== r.primary)) {
        const cur = scores.find(s => s.code === r.primary); primary = cur || { code: forced.code, name: forced.name, layer: forced.layer, score: cfg.secondary_min_score, hits: [] };
      }
      if (r.alt) extraSecondary.push(r.alt); for (const a of r.also || []) extraSecondary.push(a); if (r.ask) asks.push(r.ask);
    }
    if (!primary) return { item_no: i + 1, statement, primary: null, secondary: [], confidence: 'unclassified', explanation: { why: 'No taxonomy keyword matched this statement. A human must classify it or ask for clarification.', matched: [], alternatives: [], missing_facts: [], assumptions: ['No classification is assumed.'], rules_applied: [], note: CONFIDENCE_NOTE }, clarification_questions: ['Please describe what is not working, where it happens and since when.'] };
    const second = scores.find(s => s.code !== primary.code);
    const secondary = [...new Map([...scores.filter(s => s.code !== primary.code && s.score >= cfg.secondary_min_score).slice(0, 3).map(s => [s.code, { code: s.code, name: s.name, score: s.score }]),
      ...extraSecondary.filter(c => c !== primary.code).map(c => [c, { code: c, name: l2.find(x => x.code === c)?.name || c, score: 0, via_rule: true }])]).values()];
    const missing = missingFor(primary.code, answers, refs);
    const dominant = !second || primary.score >= second.score * cfg.dominance_ratio;
    let confidence = primary.score < cfg.low_max_score ? 'low' : (primary.score >= cfg.high_min_score && dominant && !missing.length && !asks.length ? 'high' : 'medium');
    const why = [`"${primary.code} ${primary.name}" matched ${primary.hits.length} indicator${primary.hits.length === 1 ? '' : 's'} (${primary.hits.map(h => `"${h.keyword}"`).join(', ') || 'by framework rule'}).`];
    if (second) why.push(second.score === primary.score ? `Tie with ${second.code}; a reviewer must decide.` : `Preferred over ${second.code} (score ${primary.score} vs ${second.score}).`);
    if (fired.length) why.push(`Framework rule applied: ${fired.map(r => r.id).join(', ')}.`);
    return { item_no: i + 1, statement, primary: { code: primary.code, name: primary.name, layer: primary.layer }, secondary, confidence,
      explanation: { why: why.join(' '), matched: primary.hits, alternatives: scores.filter(s => s.code !== primary.code).slice(0, 3).map(s => ({ code: s.code, name: s.name, score: s.score, matched: s.hits.map(h => h.keyword) })),
        missing_facts: missing.map(q => ({ key: q.key, label: q.label })), assumptions: ['The customer\'s wording is taken at face value and is not yet verified.', ...(missing.length ? ['Facts listed as missing are unknown, not assumed.'] : [])], rules_applied: fired.map(r => r.id), note: CONFIDENCE_NOTE },
      clarification_questions: [...asks, ...missing.map(q => q.label + '?')] };
  });
  return { items, framework_status_note: 'Machine-generated proposal; it must be reviewed by an authorised SRTS user.' };
}

// ---------- Sizing (framework section 7). Inputs and assumptions are always returned with the result. ----------
export function sizeSite(p, inp) {
  const a = [], users = num(inp.users);
  if (!users) return { error: 'users required' };
  const cam = num(inp.cameras) ?? 0, ph = num(inp.phones) ?? 0;
  let wired = num(inp.wired_devices);
  if (wired === null) { wired = Math.ceil(users * 0.8); a.push(`Non-PoE wired devices not given: assumed ${wired} (0.8 per user). Confirm at survey.`); }
  const area = num(inp.area_sqft);
  const dev = Math.ceil(users * p.devices_per_user);
  const apsCapacity = Math.ceil(dev / p.ap_capacity_devices);
  const apsCoverage = area ? Math.ceil(area / p.ap_coverage_sqft) : null;
  if (apsCoverage === null) a.push('Floor area not given: AP coverage cannot be calculated; a Wi-Fi survey is required.');
  const apsMin = Math.max(apsCapacity, apsCoverage ?? 0);
  const aps = num(inp.aps) ?? apsMin;
  const poePortsNeeded = aps + cam + ph;
  const poeDraw = aps * p.ap_watts + cam * p.camera_watts + ph * p.phone_watts;
  const devicePorts = wired + poePortsNeeded;
  const ports = Math.ceil(devicePorts * (1 + p.port_spare));
  const videoParts = Math.round(users * p.video_participant_ratio);
  const demand = users * p.mbps_per_user * p.concurrency + videoParts * p.mbps_per_video;
  const demandHeadroom = demand * (1 + p.wan_headroom);
  const wan = p.wan_plans.find(x => x >= demandHeadroom) ?? null;
  const camMbps = cam * p.camera_mbps;
  const storageTb = camMbps / 8 * 86400 * p.camera_retention_days / 1e6;
  const load = num(inp.connected_load_w);
  if (load === null) a.push('Connected load not given: UPS rating cannot be calculated.');
  const r1 = x => Number(x.toFixed(1));
  return {
    inputs: { users, cameras: cam, phones: ph, wired_devices: wired, area_sqft: area, connected_load_w: load },
    assumptions: [...a, `Devices per user ${p.devices_per_user}, concurrency ${p.concurrency}, ${p.mbps_per_user} Mbps per user, ${p.mbps_per_video} Mbps per video participant; ${p.ap_watts} W per AP, ${p.camera_watts} W per camera, ${p.phone_watts} W per phone; ${p.camera_mbps} Mbps per camera. Replace with survey data.`],
    wired_and_poe_devices: devicePorts, switch_ports_with_spare: ports, poe_ports: poePortsNeeded, poe_draw_w: poeDraw, poe_budget_w: Math.ceil(poeDraw * (1 + p.poe_margin)),
    aps_coverage: apsCoverage, aps_capacity: apsCapacity, aps_min: apsMin, concurrent_demand_mbps: r1(demand), demand_with_headroom_mbps: r1(demandHeadroom), wan_plan_mbps: wan,
    camera_bitrate_mbps: camMbps, cctv_storage_tb: r1(storageTb), ups_va: load === null ? null : Math.ceil(load / p.ups_pf * (1 + p.ups_headroom)),
    final_procurement_quantity: false, validation_required: 'Estimated quantities are not procurement quantities; confirm against the site survey.',
  };
}
export function sizeRequirement(p, sites) { const per = sites.map((s, i) => ({ name: s.name || `Site ${i + 1}`, ...sizeSite(p, s) })); return { sites: per, total_aps_min: per.reduce((n, s) => n + (s.aps_min || 0), 0), error: per.find(s => s.error)?.error }; }

// ---------- Product matching. Specs are never invented: anything read from a product name is flagged as such. ----------
export function deriveSpecs(prod) {
  const n = prod.name || '', s = {}, flags = [];
  let m;
  if ((m = /\b(?:Switch(?: Pro| Lite| Enterprise| Flex)?|C9200L?)[\s-]*(\d{1,2})\b/i.exec(n)) || (m = /-(\d{2})(?:T|P|PL|PB|PXG)\b/.exec(n)) || (m = /\b(8|16|24|48)\s*PoE/i.exec(n))) s.ports = Number(m[1]);
  s.poe = /PoE/i.test(n) || /-\d{2}P/.test(n);
  if ((m = /\((\d{2,4})\s*W\)/.exec(n))) s.poe_budget_w = Number(m[1]);
  if (prod.section === 'Wireless – Access Points') s.wifi6 = /U6|EAP6\d\d|Wi-Fi 6/i.test(n);
  if (Object.keys(s).length) flags.push('specs_derived_from_name');
  return { ...s, flags };
}
export const reMatch = (cat, prod) => {
  if (cat.catalogue_section && prod.section !== cat.catalogue_section) return false;
  if (!cat.match_include) return false;
  if (!new RegExp(cat.match_include, 'i').test(prod.name)) return false;
  return !(cat.match_exclude && new RegExp(cat.match_exclude, 'i').test(prod.name));
};
const DIMS = ['technical_suitability', 'functional_coverage', 'compatibility', 'performance', 'scalability', 'manageability', 'security', 'lifecycle', 'warranty', 'licensing', 'availability', 'commercial', 'supportability'];
// Returns {rejected, reasons[], score, breakdown, unknown[]}. Hard constraints reject regardless of score.
export function evaluate(cat, prod, ctx) {
  const sp = deriveSpecs(prod), reasons = [], flags = [...sp.flags], b = {}, unknown = [];
  const need = ctx.need || {};
  if (cat.code === 'poe_switch') {
    if (!sp.poe) reasons.push('not a PoE switch by its catalogue name');
    if (need.poe_ports && sp.ports && sp.ports < need.poe_ports) reasons.push(`${sp.ports} ports is fewer than the ${need.poe_ports} PoE ports needed`);
    if (need.poe_budget_w && sp.poe_budget_w && sp.poe_budget_w < need.poe_budget_w) reasons.push(`${sp.poe_budget_w} W PoE budget is below the ${need.poe_budget_w} W needed`);
    if (need.poe_budget_w && !sp.poe_budget_w) flags.push('poe_budget_unverified');
  }
  if (cat.code === 'l2_switch' && need.ports && sp.ports && sp.ports < need.ports) reasons.push(`${sp.ports} ports is fewer than the ${need.ports} needed`);
  if (cat.code === 'wifi6_ap' && sp.wifi6 === false) reasons.push('not identified as Wi-Fi 6 by its catalogue name');
  if (prod.active === false) reasons.push('product is inactive in the catalogue');
  if (!prod.warranty || /not stated/i.test(prod.warranty)) { unknown.push('warranty'); flags.push('warranty_unverified'); } else b.warranty = 1;
  if (!prod.availability) unknown.push('availability'); else b.availability = /no restock|out of stock|discontinued/i.test(prod.availability) ? 0.2 : 1;
  const rel = ctx.brands?.[prod.brand]?.relationship; b.supportability = rel === 'sourced_via_distributor' ? 0.7 : rel ? 0.5 : (unknown.push('supportability'), undefined);
  if (b.supportability === undefined) delete b.supportability;
  b.commercial = prod.list_price_paise ? 0.6 : (unknown.push('commercial'), undefined); if (b.commercial === undefined) delete b.commercial;
  if (!prod.list_price_paise) flags.push('price_on_quotation'); else flags.push('list_price_indicative');
  for (const d of DIMS) if (!(d in b) && !unknown.includes(d)) unknown.push(d);
  flags.push('specs_unverified');
  const w = ctx.weights || {}; let tw = 0, ts = 0;
  for (const [d, v] of Object.entries(b)) { const wt = w[d] ?? 0; tw += wt; ts += wt * v; }
  return { rejected: reasons.length > 0, reasons, score: tw ? Math.round(ts / tw * 100) : null, breakdown: b, unknown, flags: [...new Set(flags)], specs: sp };
}
export function rank(cat, products, mappings, ctx) {
  const rejectedMap = new Set(mappings.filter(m => m.category_code === cat.code && m.approval_status === 'rejected').map(m => m.sku));
  const approved = new Map(mappings.filter(m => m.category_code === cat.code && m.approval_status === 'approved').map(m => [m.sku, m]));
  const pool = products.filter(p => !rejectedMap.has(p.sku) && (approved.has(p.sku) || reMatch(cat, p)));
  const rows = pool.map(p => { const ev = evaluate(cat, p, ctx), m = approved.get(p.sku); return { sku: p.sku, name: p.name, brand: p.brand, list_price_paise: p.list_price_paise, basis: m ? 'approved_mapping' : 'auto_match', specs_verified: !!m?.specs_verified, ...ev, flags: m?.specs_verified ? ev.flags.filter(f => f !== 'specs_unverified') : ev.flags }; });
  rows.sort((a, b) => Number(a.rejected) - Number(b.rejected) || (b.basis === 'approved_mapping') - (a.basis === 'approved_mapping') || (b.score ?? 0) - (a.score ?? 0) || (a.list_price_paise ?? Infinity) - (b.list_price_paise ?? Infinity) || a.sku.localeCompare(b.sku));
  return { chosen: rows.find(r => !r.rejected) || null, alternatives: rows.filter(r => !r.rejected).slice(1, 4), rejected: rows.filter(r => r.rejected).slice(0, 5) };
}

// ---------- BOM generation ----------
export function qtyFor(method, sizing, req) {
  const [kind, arg] = String(method || 'fixed:1').split(':'), sites = Math.max(1, req.site_count || 1);
  if (kind === 'fixed') return { qty: Number(arg) || 1, note: `fixed ${arg}` };
  if (kind === 'users') return { qty: req.user_count || null, note: 'one per user' };
  if (kind === 'sites') return { qty: sites, note: 'one per site' };
  if (kind === 'aps') return sizing.total_aps_min ? { qty: sizing.total_aps_min, note: 'max(coverage, capacity) APs; estimate until a Wi-Fi survey confirms' } : { qty: null, note: 'needs floor area or survey' };
  if (kind === 'ports') { const n = (sizing.sites || []).reduce((s, x) => s + (x.wired_and_poe_devices || 0), 0); return n ? { qty: n, note: 'one per wired/PoE device point (estimate)' } : { qty: null, note: 'needs a point count from survey' }; }
  if (kind === 'ups_count') return { qty: sites, note: 'one per site; rating from calculated load' };
  return { qty: null, note: 'unknown quantity method' };
}
// confirmed: set of class codes with a confirmed root cause. hardware stays 'optional' until the diagnostic proves it.
export function generateBom({ mode = 'evidence', tier = 'professional', classCodes = [], confirmed = new Set(), resolutions, components, templates, categories, products, mappings, brands, sizing, req, params, serviceNames = {} }) {
  const lines = [], gaps = [], catByCode = Object.fromEntries(categories.map(c => [c.code, c]));
  const siteMult = Math.max(1, req.site_count || 1);
  const seenKey = new Set();
  const push = l => { const key = `${l.category_code || ''}|${l.sku || ''}|${l.description}`; if (seenKey.has(key)) return; seenKey.add(key); lines.push(l); };
  const need = { poe_ports: Math.max(0, ...(sizing.sites || []).map(s => s.poe_ports || 0)) || undefined, poe_budget_w: Math.max(0, ...(sizing.sites || []).map(s => s.poe_budget_w || 0)) || undefined, ports: Math.max(0, ...(sizing.sites || []).map(s => s.switch_ports_with_spare || 0)) || undefined };
  const ctx = { need, weights: params?.scoring?.weights, brands };
  const addCategory = (code, role, qm, why, source, evidenceNote) => {
    const cat = catByCode[code]; if (!cat) return;
    const q = qtyFor(qm, sizing, req); const mult = ['hardware', 'accessory'].includes(cat.kind) && String(qm).startsWith('fixed') ? siteMult : 1;
    const qty = q.qty ? q.qty * mult : null;
    const r = rank(cat, products, mappings, ctx);
    const base = { category_code: code, role, technical_justification: why, calc: { source, quantity_method: qm, quantity_note: q.note + (mult > 1 ? ` x ${mult} sites` : ''), sizing_inputs: sizing.sites?.map(s => s.inputs) || [], evidence: evidenceNote || null, estimate_not_procurement_quantity: true }, assumptions: q.qty ? null : 'Quantity needs survey data; set by the reviewer.' };
    if (!r.chosen) { gaps.push({ category_code: code, name: cat.name, reason: 'No catalogue product satisfies this category. Add a product or source via distributor quotation.' }); push({ ...base, sku: null, description: `${cat.name} (catalogue gap)`, qty: qty || 1, mapping_basis: 'catalogue_gap', pricing_status: 'quote_required', flags: ['catalogue_gap'], calc: { ...base.calc, band_low_paise: cat.band_low_paise, band_high_paise: cat.band_high_paise, band_note: cat.band_note, nearby_unmapped: r.rejected.map(x => ({ sku: x.sku, why: x.reasons })) } }); return; }
    const c = r.chosen;
    push({ ...base, sku: c.sku, description: c.name, qty: qty || 1, mapping_basis: c.basis, pricing_status: c.list_price_paise ? 'list_price_indicative' : 'quote_required', flags: c.flags, calc: { ...base.calc, score: c.score, score_breakdown: c.breakdown, unknown_dimensions: c.unknown, alternatives: r.alternatives.map(x => ({ sku: x.sku, name: x.name, score: x.score })), rejected: r.rejected.map(x => ({ sku: x.sku, reasons: x.reasons })) } });
  };
  const addService = (sku, role, qm, why, source) => {
    const q = qtyFor(qm, sizing, req); push({ category_code: null, sku, description: serviceNames[sku] || sku, qty: q.qty || 1, role, technical_justification: why, mapping_basis: 'approved_mapping', pricing_status: 'quote_required', flags: [], calc: { source, quantity_method: qm, quantity_note: q.note }, assumptions: null });
  };
  if (mode === 'tier_reference') {
    for (const t of templates.filter(t => t.tier === tier).sort((a, b) => a.sort - b.sort)) addCategory(t.category_code, 'mandatory', t.qty_method, `Part of the ${tier} reference configuration (framework section 8); validate against the survey.`, `tier:${tier}`);
  }
  for (const code of classCodes) {
    const res = resolutions.find(r => r.class_code === code); if (!res) continue;
    for (const c of components.filter(c => c.resolution_id === res.id)) {
      if (c.service_sku) { if (['mandatory', 'supporting'].includes(c.role)) addService(c.service_sku, c.role === 'mandatory' ? 'mandatory' : 'optional', c.qty_method, c.justification, res.code); continue; }
      if (mode === 'tier_reference' && ['hardware', 'accessory'].includes(catByCode[c.category_code]?.kind)) continue;
      const proven = confirmed.has(code);
      const role = c.role === 'mandatory' && proven ? 'mandatory' : (c.role === 'alternative' ? 'alternative' : 'optional');
      addCategory(c.category_code, role, c.qty_method, `${c.condition || res.approach}${proven ? '' : ' (not yet proven by diagnostics, so optional)'}`, res.code, proven ? 'confirmed root cause' : 'suspected cause only');
    }
  }
  const amc = params?.amc_by_tier?.[tier]; if (amc) push({ category_code: null, sku: amc, description: serviceNames[amc] || amc, qty: 1, role: 'mandatory', technical_justification: 'Year-1 AMC is included with every installation from Acceptance at the plan level stated on the quote.', mapping_basis: 'approved_mapping', pricing_status: 'included_year1', flags: [], calc: { source: 'framework section 10' }, assumptions: null });
  return { lines: lines.map((l, i) => ({ line_no: i + 1, unit: 'each', ...l })), gaps };
}

// ---------- Gates and flows ----------
export const REQ_FLOW = {
  draft: ['submitted', 'cancelled'], submitted: ['needs_clarification', 'discovery', 'cancelled'], needs_clarification: ['submitted', 'discovery', 'cancelled'],
  discovery: ['needs_clarification', 'spec_pending_approval', 'cancelled'], spec_pending_approval: ['discovery', 'spec_approved', 'cancelled'],
  spec_approved: ['design', 'cancelled'], design: ['in_review', 'discovery', 'cancelled'], in_review: ['design', 'design_approved', 'cancelled'],
  design_approved: ['rfq_created', 'design', 'cancelled'], rfq_created: ['closed'], closed: [], cancelled: [],
};
export const SOLUTION_FLOW = { draft: ['in_review'], in_review: ['draft', 'approved', 'rejected'], approved: ['superseded'], rejected: ['superseded'], superseded: [] };

// phase 'submit': ready to go to technical review. phase 'approve': the reviewer has also verified every BOM line.
export function designBlockers({ req, survey, classifications, lines, phase = 'approve' }) {
  const b = [];
  const want = phase === 'submit' ? 'design' : 'in_review';
  if (req.status !== want) b.push(`requirement is ${req.status}; design ${phase === 'submit' ? 'review' : 'approval'} needs the approved specification (gate 1) and the design in ${want}`);
  const open = classifications.filter(c => ['proposed', 'needs_info'].includes(c.status)); if (open.length) b.push(`${open.length} classification(s) are not yet reviewed by a human`);
  if (!classifications.length) b.push('no classification has been recorded');
  if (survey?.mandatory && survey.status !== 'customer_confirmed') b.push(`site survey is mandatory (${survey.mandatory_reason || 'see manual 9.1'}) and the customer has not confirmed its facts`);
  if (!lines.length) b.push('the BOM has no lines');
  const unverified = phase === 'approve' ? lines.filter(l => l.mapping_basis !== 'catalogue_gap' && !l.verified) : []; if (unverified.length) b.push(`${unverified.length} BOM line(s) are not verified against a datasheet`);
  const gapsNoNote = lines.filter(l => l.mapping_basis === 'catalogue_gap' && !String(l.assumptions || '').trim()); if (gapsNoNote.length) b.push(`${gapsNoNote.length} catalogue-gap line(s) need an explanation of how they will be sourced`);
  return b;
}
export function reviewerCheck({ solution, reviewer, now = Date.now(), delayHours = 24, control }) {
  if (solution.created_by !== reviewer && solution.submitted_by !== reviewer) return { ok: true };
  if (!String(control || '').trim()) return { ok: false, error: 'compensating_control_required', detail: 'You prepared this design: record the compensating control used (outside peer, checklist) as manual section 5.2 requires.' };
  const since = solution.submitted_at ? now - new Date(solution.submitted_at).getTime() : 0;
  if (since < delayHours * 3600e3) return { ok: false, error: 'self_review_delay', detail: `Self-review needs at least ${delayHours} hours between submission and approval.` };
  return { ok: true, self: true };
}
