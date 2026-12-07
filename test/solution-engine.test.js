// Solution engine: pure logic against the seeded framework data (no database). Covers explainable classification,
// the framework's own sizing reference table, evidence-based BOM generation, catalogue gaps, MECE integrity of the seed.
import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs';
import { evaluate, classify, extractFacts, sizeSite, sizeRequirement, generateBom, deriveSpecs, rank, designBlockers, reviewerCheck, splitStatements, REQ_FLOW, SOLUTION_FLOW } from '../src/solution/engine.js';
const seed = JSON.parse(fs.readFileSync(new URL('../db/framework/seed-v1.json', import.meta.url)));
const cat = JSON.parse(fs.readFileSync(new URL('../db/catalogue.json', import.meta.url)));
const P = seed.framework.parameters, refs = seed.refs;
const classes = seed.classes.map(c => ({ ...c, symptoms: c.symptoms || [], keywords: c.keywords || [] }));
const products = [...cat.P.map(p => ({ sku: p.id, name: p.n, section: p.sec, brand: p.br, list_price_paise: p.p ? Math.round(p.p * 100) : null, availability: p.av, warranty: p.w, active: true })),
  ...cat.S.map(s => ({ sku: s.id, name: s.n, section: s.sec, brand: null, list_price_paise: null, active: true }))];
const brands = Object.fromEntries(seed.brands.map(b => [b.brand, b]));
const ids = Object.fromEntries(seed.resolutions.map((r, i) => [r.code, 'res' + i]));
const resolutions = seed.resolutions.map(r => ({ ...r, id: ids[r.code] }));
const components = seed.components.map(c => ({ ...c, resolution_id: ids[c.resolution], category_code: c.category }));
const categories = seed.product_categories;
const cls = t => classify({ text: t, answers: {}, classes, refs, params: P.classification });

test('seed taxonomy is MECE-shaped: unique codes, one parent each, every resolution maps to a class', () => {
  const codes = seed.classes.map(c => c.code); assert.equal(new Set(codes).size, codes.length);
  const l2 = seed.classes.filter(c => c.level === 2); assert.equal(l2.length, 21);
  for (const c of seed.classes.filter(c => c.level > 1)) assert.ok(codes.includes(c.parent), c.code);
  for (const r of seed.resolutions) assert.ok(l2.some(c => c.code === r.class_code), r.code);
  assert.equal(seed.resolutions.length, 21);
  assert.ok(seed.classes.filter(c => c.level === 2).every(c => c.keywords.length > 3));
  assert.ok(seed.classes.every(c => c.status === 'proposed'), 'nothing in the seed is approved policy');
});

test('scenario 1: "40 users and Wi-Fi is unreliable" -> C1 proposal, not high confidence, asks discovery questions, no product named', () => {
  const r = cls('Our office has 40 users and Wi-Fi is unreliable.');
  assert.equal(r.items.length, 1); const i = r.items[0];
  assert.equal(i.primary.code, 'C1'); assert.notEqual(i.confidence, 'high');
  assert.ok(i.explanation.missing_facts.some(f => f.key === 'area_sqft')); assert.ok(i.clarification_questions.length >= 3);
  assert.match(i.explanation.note, /not proof/);
  assert.ok(i.explanation.matched.length >= 1 && i.explanation.matched[0].quote);
  assert.equal(extractFacts('Our office has 40 users').users_now.value, 40);
});
test('Wi-Fi speed complaint stays C1 and asks for the WAN test (framework section 3 exclusivity rule)', () => {
  const i = cls('Our Wi-Fi is very slow in the afternoon').items[0];
  assert.equal(i.primary.code, 'C1'); assert.ok(i.secondary.some(s => s.code === 'A1'));
  assert.ok(i.explanation.rules_applied.includes('wifi-speed')); assert.ok(i.clarification_questions.some(q => /demarcation/.test(q)));
});
test('multi-domain requirement is split into items, each with one primary; gibberish is unclassified, never forced', () => {
  const r = cls('We need a new firewall because of ransomware fear. The CCTV cameras keep freezing. Wi-Fi has dead zones in the warehouse.\nxyzzy plugh quux frobnicate');
  const p = r.items.map(i => i.primary?.code);
  assert.deepEqual(p.slice(0, 3), ['A2', 'C4', 'C1']); assert.equal(r.items[3].confidence, 'unclassified'); assert.equal(r.items[3].primary, null);
  assert.ok(r.items[1].secondary.some(s => s.code === 'B1'), 'camera freezing keeps B1 as the PoE alternative');
});
test('backup + ransomware is D1 with F1/C2 contributing; lapsed firewall licence is A2 with E4 contributing', () => {
  const a = cls('We have no backup and fear ransomware').items[0]; assert.equal(a.primary.code, 'D1'); assert.ok(['F1', 'C2'].every(c => a.secondary.some(s => s.code === c)));
  const b = cls('Our firewall subscription has expired and needs renewal').items[0]; assert.equal(b.primary.code, 'A2'); assert.ok(b.secondary.some(s => s.code === 'E4'));
});
test('flexible wording: "internet is very slow and the webpages are buffering a lot" is A1 (not unclassified), with labelled evidence', () => {
  const i = cls('The internet is very slow and the webpages are buffering a lot').items[0];
  assert.equal(i.primary.code, 'A1'); assert.notEqual(i.confidence, 'unclassified'); assert.notEqual(i.confidence, 'high');
  assert.ok(i.explanation.matched.length >= 1 && i.explanation.matched.every(m => ['exact', 'near', 'variant', 'weak'].includes(m.match)));
  assert.match(i.explanation.why, /close-together or similar wording/);
  for (const t of ['Internet is really slow for everyone', 'our internet connection keeps slowing down', 'Slow internet all afternoon']) assert.equal(cls(t).items[0].primary?.code, 'A1', t);
});
test('flexible wording: plain-language variants map to the right class; unrelated words never do', () => {
  assert.equal(cls('Users complain about sluggish wifi in the conference room').items[0].primary.code, 'C1');
  assert.equal(cls('We got hacked last month and lost files').items[0].primary.code, 'A2');
  assert.equal(cls('Our network keeps dropping every afternoon').items[0].primary, null, 'one shared word is not enough to propose a class');
  assert.equal(cls('Staff cannot print from the second floor').items[0].primary, null, 'a shared generic word is not evidence');
  assert.equal(cls('xyzzy plugh quux frobnicate').items[0].primary, null);
});
test('unclassified statements still give the reviewer closest-class starting points, never an automatic choice', () => {
  const i = cls('Our network keeps dropping every afternoon').items[0];
  assert.equal(i.confidence, 'unclassified'); assert.equal(i.primary, null); assert.ok(i.explanation.alternatives.some(a => a.code === 'A1' && a.matched.length)); assert.match(i.explanation.why, /starting points only/);
});
test('exact phrases keep their original weight; fuzzy matches never outrank them', () => {
  const exact = cls('The internet slow problem again').items[0], fuzzy = cls('The internet is very slow again').items[0];
  assert.equal(exact.primary.code, 'A1'); assert.ok(exact.explanation.matched.some(m => m.match === 'exact'));
  assert.equal(fuzzy.primary.code, 'A1'); assert.ok(fuzzy.explanation.matched.every(m => m.match !== 'exact'));
});
test('statement splitting keeps meaningful clauses only', () => { assert.deepEqual(splitStatements('ok. Wi-Fi drops often.\n\nShort'), ['Wi-Fi drops often.']); });

test('sizing reproduces the framework section 7 reference table (except the document\'s unexplained "APs recommended")', () => {
  for (const a of seed.architectures) a.inputs.sites.forEach((inp, i) => {
    const ref = a.reference_values.sites[i], s = sizeSite(P.sizing, { ...inp, aps: Number(ref['APs recommended']) }), n = k => Number(String(ref[k]).replace(/[^\d.]/g, ''));
    assert.equal(s.wired_and_poe_devices, n('Wired + PoE devices (ports)'), a.code + ' ports');
    assert.equal(s.switch_ports_with_spare, n('Switch ports incl. 25% spare'), a.code + ' spare');
    assert.equal(s.poe_ports, n('PoE ports needed'), a.code + ' poe ports');
    assert.equal(`${s.poe_draw_w} / ${s.poe_budget_w}`, ref['PoE draw / budget with margin (W)'], a.code + ' poe w');
    assert.equal(s.aps_capacity, Number(ref['APs: coverage / capacity'].split('/')[1]), a.code + ' ap capacity');
    assert.equal(s.concurrent_demand_mbps, n('Concurrent demand (Mbps)')); assert.equal(s.demand_with_headroom_mbps, n('Demand +30% (Mbps)'));
    assert.equal(s.wan_plan_mbps, n('WAN plan (Mbps)')); assert.equal(s.camera_bitrate_mbps, n('Camera bitrate (Mbps)'));
    assert.equal(s.cctv_storage_tb, n('30-day CCTV storage (TB)')); assert.equal(s.ups_va, n('UPS rating (VA)'));
  });
});
test('sizing without survey facts states what is missing instead of guessing', () => {
  const s = sizeSite(P.sizing, { users: 30 }); assert.equal(s.aps_coverage, null); assert.equal(s.ups_va, null);
  assert.ok(s.assumptions.some(a => /survey is required/.test(a))); assert.ok(s.assumptions.some(a => /UPS rating cannot/.test(a))); assert.equal(s.final_procurement_quantity, false);
});

test('product specs read from names are flagged derived, never claimed verified', () => {
  const sw = products.find(p => p.sku === 'SRTS-SW-UBI-002'); const s = deriveSpecs(sw);
  assert.equal(s.ports, 24); assert.equal(s.poe, true); assert.equal(s.poe_budget_w, 400); assert.ok(s.flags.includes('specs_derived_from_name'));
});
test('PoE hard constraint rejects a switch with too few ports regardless of score', () => {
  const poe = categories.find(c => c.code === 'poe_switch'), ctx = { need: { poe_ports: 30 }, weights: P.scoring.weights, brands };
  const small = evaluate(poe, products.find(p => p.sku === 'SRTS-SW-UBI-005'), ctx); assert.equal(small.rejected, true); assert.match(small.reasons.join(), /fewer than/);
  const nonPoe = evaluate(poe, products.find(p => p.sku === 'SRTS-SW-UBI-014'), ctx); assert.equal(nonPoe.rejected, true);
  const r = rank(poe, products, [], ctx); assert.ok(r.chosen); assert.ok(r.chosen.flags.includes('specs_unverified')); assert.ok(r.chosen.specs.ports >= 30 || !r.chosen.specs.ports);
});

test('evidence-based BOM for Wi-Fi: APs optional until diagnostics prove it, survey service mandatory, gaps flagged, no invented SKUs', () => {
  const sizing = sizeRequirement(P.sizing, [{ users: 40, area_sqft: 5000 }]);
  const b = generateBom({ classCodes: ['C1'], confirmed: new Set(), resolutions, components, templates: seed.bom_templates.map(t => ({ ...t, category_code: t.category })), categories, products, mappings: [], brands, sizing, req: { site_count: 1, user_count: 40 }, params: P });
  const ap = b.lines.find(l => l.category_code === 'wifi6_ap'); assert.ok(ap && ap.role === 'optional' && ap.sku); assert.equal(ap.qty, 3);
  assert.ok(b.lines.some(l => l.sku === 'SV-WLS-001' && l.role === 'mandatory'));
  assert.ok(b.lines.some(l => l.category_code === 'wlan_controller' && l.mapping_basis === 'catalogue_gap'));
  assert.ok(b.gaps.length >= 1); for (const l of b.lines) if (l.sku) assert.ok(products.some(p => p.sku === l.sku), l.sku);
  assert.ok(b.lines.some(l => l.pricing_status === 'included_year1'), 'year-1 AMC line');
  const confirmed = generateBom({ classCodes: ['C1'], confirmed: new Set(['C1']), resolutions, components, templates: [], categories, products, mappings: [], brands, sizing, req: { site_count: 1, user_count: 40 }, params: P });
  assert.equal(confirmed.lines.find(l => l.category_code === 'wifi6_ap').role, 'mandatory');
});
test('catalogue gap is reported for firewall (no UTM in catalogue), not fabricated', () => {
  const sizing = sizeRequirement(P.sizing, [{ users: 40 }]);
  const b = generateBom({ classCodes: ['A2'], confirmed: new Set(['A2']), resolutions, components, templates: [], categories, products, mappings: [], brands, sizing, req: { site_count: 1, user_count: 40 }, params: P });
  assert.ok(b.gaps.some(g => g.category_code === 'utm_entry')); assert.ok(b.lines.filter(l => l.mapping_basis === 'catalogue_gap').every(l => l.sku === null));
});
test('tier reference mode builds the document\'s professional configuration', () => {
  const sizing = sizeRequirement(P.sizing, [{ users: 35, area_sqft: 4000, cameras: 8, phones: 5, wired_devices: 28, connected_load_w: 356 }]);
  const b = generateBom({ mode: 'tier_reference', tier: 'professional', classCodes: [], resolutions, components, templates: seed.bom_templates.map(t => ({ ...t, category_code: t.category })), categories, products, mappings: [], brands, sizing, req: { site_count: 1, user_count: 35 }, params: P });
  assert.ok(b.lines.filter(l => l.category_code).length >= 12); assert.ok(b.gaps.length >= 8);
});

test('brand claims: distributor-sourced is never an authorised partnership in the seed', () => {
  assert.ok(seed.brands.every(b => !['authorised_partner', 'certified_partner'].includes(b.relationship)));
  assert.match(brands.Cisco.notes, /do not claim partner status/i);
});

test('design blockers: survey, unreviewed classification, unverified BOM all block approval (scenario 9)', () => {
  const base = { req: { status: 'in_review' }, phase: 'approve', survey: { mandatory: true, status: 'done', mandatory_reason: 'Wi-Fi' }, classifications: [{ status: 'accepted' }], lines: [{ mapping_basis: 'auto_match', verified: true }], rca: [] };
  assert.ok(designBlockers(base).some(b => /survey/.test(b)));
  assert.ok(designBlockers({ ...base, survey: { ...base.survey, status: 'customer_confirmed' }, classifications: [{ status: 'proposed' }] }).some(b => /not yet reviewed/.test(b)));
  assert.ok(designBlockers({ ...base, survey: { mandatory: false }, lines: [{ mapping_basis: 'auto_match', verified: false }] }).some(b => /not verified/.test(b)));
  assert.ok(designBlockers({ ...base, req: { status: 'spec_pending_approval' } }).some(b => /gate 1/.test(b)));
  assert.deepEqual(designBlockers({ ...base, survey: { mandatory: false } }), []);
  assert.deepEqual(designBlockers({ ...base, req: { status: 'design' }, phase: 'submit', survey: { mandatory: false }, lines: [{ mapping_basis: 'auto_match', verified: false }] }), [], 'verification is the reviewer step, not a submit blocker');
});
test('self-review needs a compensating control and a delay; a different reviewer needs neither', () => {
  const sol = { created_by: 'u1', submitted_by: 'u1', submitted_at: new Date(Date.now() - 3600e3).toISOString() };
  assert.equal(reviewerCheck({ solution: sol, reviewer: 'u2' }).ok, true);
  assert.equal(reviewerCheck({ solution: sol, reviewer: 'u1' }).error, 'compensating_control_required');
  assert.equal(reviewerCheck({ solution: sol, reviewer: 'u1', control: 'peer checklist' }).error, 'self_review_delay');
  assert.equal(reviewerCheck({ solution: { ...sol, submitted_at: new Date(Date.now() - 30 * 3600e3).toISOString() }, reviewer: 'u1', control: 'peer checklist' }).ok, true);
});
test('flows: no skipping gate 1 or design review', () => {
  assert.ok(!REQ_FLOW.discovery.includes('spec_approved')); assert.ok(!REQ_FLOW.spec_approved.includes('rfq_created')); assert.ok(!REQ_FLOW.design.includes('design_approved'));
  assert.deepEqual(SOLUTION_FLOW.approved, ['superseded']);
});
