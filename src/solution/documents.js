// Pure builders for the structured documents. They assemble records; they never invent facts, prices or approvals.
// A generated document is a draft record, not a signed original. Customer views omit internal analysis and commercial data.
import { createHash } from 'node:crypto';

export const sha256 = v => createHash('sha256').update(typeof v === 'string' ? v : JSON.stringify(v)).digest('hex');
const A = (answers, k) => (answers && answers[k] !== undefined && String(answers[k]).trim() !== '' ? answers[k] : null);
const SRC_LABEL = { customer_provided: 'Customer-provided', discovery_observation: 'Discovery observation', survey_observation: 'Survey observation', verified_fact: 'Verified fact', assumption: 'Assumption', unverified: 'Unverified' };

// Customer Requirement Specification (SRTS-FRM-02 schedule 3 structure).
export function buildCrs({ requirement: r, lead, facts = [], items = [], clarifications = [] }) {
  const a = r.answers || {};
  const real = facts.filter(f => !f.superseded_by);
  const bySource = s => real.filter(f => f.source === s).map(f => ({ key: f.key, value: f.value }));
  return {
    form: 'SRTS-FRM-02 schedule 3 (Customer Requirement Specification), draft',
    status_note: 'This specification is not approved until the customer\'s authorised representative approves it in writing. Work continues only after that approval (STOP/GO gate 1).',
    reference: { requirement: r.number, lead: lead?.number },
    customer: { organisation: lead?.org_name || null, contact: lead?.contact_name || null, email: lead?.email || null, phone: lead?.phone || null, segment: r.segment, industry: r.industry, sites: r.site_count },
    business_goal: r.description,
    users: { now: r.user_count ?? A(a, 'users_now'), in_12_months: A(a, 'users_12m') },
    critical_applications: A(a, 'critical_apps'), downtime_cost_per_hour: A(a, 'downtime_cost_hr'),
    existing_environment: { network: A(a, 'existing_network'), firewall: A(a, 'firewall_model'), switches: A(a, 'switch_models'), wifi: A(a, 'ap_models'), internet: A(a, 'isp_names'), backup: A(a, 'backup_method'), endpoint_protection: A(a, 'endpoint_protection') },
    availability_and_compliance: { compliance_drivers: A(a, 'compliance_drivers'), rpo_rto: A(a, 'rpo_rto') },
    budget_and_timeline: { budget: A(a, 'budget_ceiling'), preference: A(a, 'capex_opex'), timeline: lead?.timeline || null },
    administration_after_handover: A(a, 'admin_today'), support_hours: A(a, 'support_hours'),
    decision_maker_and_approver: { decision_maker: lead?.decision_maker || null, note: 'The authorised approver is named when the customer approves.' },
    requirements: items.map(i => ({ id: `${r.number}-R${String(i.item_no).padStart(2, '0')}`, statement: i.statement, classification: i.final_code || null, review_status: i.status })),
    customer_dependencies_and_assumptions: { assumptions: bySource('assumption'), unverified: bySource('unverified'), customer_provided: bySource('customer_provided') },
    discovery_observations: bySource('discovery_observation'),
    open_questions: clarifications.filter(c => !c.answer).map(c => c.question),
    to_confirm_at_survey: ['Power, UPS and earthing', 'Rack space and cooling', 'Cable routes', 'Building owner restrictions'],
    change_control: 'A later requirement is a change request (SRTS-AGR-22).',
  };
}

const sec = (n, title, body) => ({ section: n, title, ...body });
// 23-section recommendation report (master prompt section 13). Internal view; see customerProposal for the customer's subset.
export function buildReport({ requirement: r, lead, framework, items, rcas, solution, lines, gaps = [], survey, approvals = [], resolutions = [], classes = [], scenarios = [], vendorNotes = [], scenarioMatches = [] }) {
  const classOf = c => classes.find(x => x.code === c);
  const cls = items.map(i => ({ item: `${r.number}-R${String(i.item_no).padStart(2, '0')}`, statement: i.statement, machine_primary: i.machine?.primary?.code || null, machine_confidence: i.machine?.confidence, decision: i.status, final_primary: i.final_code, secondary: i.secondary_codes, reason: i.reason, why: i.machine?.explanation?.why }));
  const finalCodes = [...new Set(items.filter(i => i.final_code).map(i => i.final_code))];
  const res = finalCodes.map(c => resolutions.find(x => x.class_code === c)).filter(Boolean);
  const confirmed = rcas.filter(x => x.cause_status === 'confirmed'), suspected = rcas.filter(x => x.cause_status !== 'confirmed');
  const sz = solution?.sizing || {};
  return {
    generated_note: 'Generated record, versioned and traceable. It is not a quotation, a purchase order, an approved design (unless the solution is marked approved) or permission to access any customer system.',
    framework: { version: framework.version, label: framework.label, status: framework.status, note: framework.status === 'published' ? null : 'This framework version is not published; the recommendation uses proposed, unapproved framework content.' },
    sections: [
      sec(1, 'Customer overview', { customer: lead?.org_name, contact: lead?.contact_name, lead_id: lead?.number, requirement_id: r.number, industry: r.industry, segment: r.segment, sites: r.site_count, date: new Date().toISOString().slice(0, 10) }),
      sec(2, 'Executive summary', { text: `${lead?.org_name || 'The customer'} asked for: ${r.description.slice(0, 400)}${r.description.length > 400 ? '...' : ''}`, classification_summary: finalCodes.map(c => `${c} ${classOf(c)?.name || ''}`) }),
      sec(3, 'Customer problem statement (customer\'s words)', { text: r.description }),
      sec(4, 'Requirement breakdown', { items: cls.map(c => ({ id: c.item, statement: c.statement })) }),
      sec(5, 'MECE classification', { items: cls }),
      sec(6, 'Current-state assessment', { answers: r.answers, note: 'Customer-provided answers are unverified until a survey or discovery observation confirms them.' }),
      sec(7, 'Root cause analysis', { confirmed: confirmed.map(x => ({ cause: x.cause, evidence: x.evidence })), suspected: suspected.map(x => ({ cause: x.cause })) }),
      sec(8, 'Gap analysis', { gaps: rcas.map(x => ({ current: x.current_state, desired: x.desired_state, gap: x.gap, impact: x.impact })) }),
      sec(9, 'Problem-resolution matrix', { mapped: res.map(x => ({ resolution: x.code, class: x.class_code, approach: x.approach, validation: x.validation_criteria, diagnostics: x.diagnostic_questions, service: x.srts_service })) }),
      sec(10, 'Recommended solution', { tier: solution?.tier, architecture: solution?.architecture_code, summary: solution?.content?.summary || null }),
      sec(11, 'Architecture', { sizing: sz, vlan_plan: solution?.content?.vlan_plan || null }),
      sec(12, 'Vendor recommendations', { vendors: vendorNotes }),
      sec(13, 'Product recommendations', { products: lines.filter(l => l.sku && !l.sku.startsWith('SV-')).map(l => ({ sku: l.sku, description: l.description, basis: l.mapping_basis, flags: l.flags, verified: l.verified })), catalogue_gaps: gaps }),
      sec(14, 'Bill of materials', { lines: lines.map(l => ({ line: l.line_no, sku: l.sku, description: l.description, qty: l.qty, role: l.role, basis: l.mapping_basis, pricing: l.pricing_status, verified: l.verified, justification: l.technical_justification })) }),
      sec(15, 'Services', { services: lines.filter(l => l.sku?.startsWith('SV-')).map(l => ({ sku: l.sku, description: l.description, role: l.role })) }),
      sec(16, 'Alternatives', { per_line: lines.filter(l => l.calc?.alternatives?.length).map(l => ({ line: l.line_no, alternatives: l.calc.alternatives })), scenarios: scenarioMatches }),
      sec(17, 'Assumptions and dependencies', { solution: solution?.content?.assumptions || [], sizing: sz.sites?.flatMap(s => s.assumptions) || [], unverified_facts: (r.unverified || []) }),
      sec(18, 'Risk assessment', { risks: solution?.content?.risks || [], standing: ['No professional indemnity or cyber insurance is currently held (framework recommendation 15).', 'Prices are indicative; distributor quotation required.'] }),
      sec(19, 'Validation plan', { survey: survey ? { status: survey.status, mandatory: survey.mandatory, reason: survey.mandatory_reason } : null, validation: res.map(x => x.validation_criteria) }),
      sec(20, 'Acceptance criteria', { criteria: res.map(x => x.acceptance_criteria), note: 'Tests passed and UAT signed (STOP/GO gate 6).' }),
      sec(21, 'Implementation roadmap', { phases: ['Audit', 'Design', 'Procure', 'Build', 'Install', 'Test', 'Handover'], note: 'Phases from framework section 13; seven STOP/GO gates apply unchanged.' }),
      sec(22, 'Approval requirements', { approvals_recorded: approvals.map(a => ({ at: a.at, entity: a.entity, decision: a.decision, role: a.actor_role, control: a.compensating_control })), outstanding: ['Customer approval of the requirement specification (gate 1)', 'Technical review and customer approval of the design (gate 2)', 'Quotation acceptance, PO and cleared advance (gate 3)'] }),
      sec(23, 'Supporting evidence', { records: [`Requirement ${r.number}`, `Lead ${lead?.number}`, `Framework ${framework.label}`], approvals: approvals.length }),
    ],
  };
}

// What the customer may see. No internal analysis, scores, flags, margins, price bands or procurement notes.
export function customerProposal({ requirement: r, lead, solution, lines, crsApproved }) {
  const c = solution.content || {};
  return {
    reference: { requirement: r.number, version: solution.version },
    objective: r.description, status: 'Technical proposal for your review. It is not a quotation; pricing follows in a quotation issued by Sri Ranga Tech Solutions.',
    summary: c.customer_summary || c.summary || null,
    items: lines.filter(l => l.role !== 'alternative').map(l => ({ description: l.description, qty: l.qty, type: l.sku?.startsWith('SV-') ? 'service' : (l.mapping_basis === 'catalogue_gap' ? 'to be sourced' : 'product'), required: l.role === 'mandatory' })),
    assumptions: c.customer_assumptions || c.assumptions || [], customer_dependencies: c.customer_dependencies || [], exclusions: c.exclusions || [],
    acceptance: c.acceptance || ['Tests passed and customer acceptance signed before handover.'],
    approvals_needed: ['Your written approval of this proposal', 'Quotation acceptance, purchase order and agreement before any purchase', 'Written site and remote-access authority before any work on your systems'],
    specification_approved: !!crsApproved,
  };
}
