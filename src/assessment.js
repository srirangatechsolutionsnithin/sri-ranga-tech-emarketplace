// Preliminary network assessment summary (master prompt section 16). Pure and deterministic: the same answers always give the same text.
// It separates what the customer told us, the assumptions we made, our recommendations, a planning estimate of equipment, the customer's own budget range,
// and everything only a site survey can settle. It never states a survey result and never prices anything (the confirmed price is on the quotation).
export const BUDGETS = { under_1l: 'Under ₹1 lakh', '1l_5l': '₹1 to 5 lakh', '5l_15l': '₹5 to 15 lakh', '15l_50l': '₹15 to 50 lakh', above_50l: 'Above ₹50 lakh', not_sure: 'Not sure yet' };
const up = (n, step) => Math.ceil(n / step) * step;
export function buildSummary(a) {
  const provided = [['Organisation', a.org_name], ['Users', a.users_count], ['Locations', a.locations], ['Floors', a.floors], ['Current internet connection', a.internet], ['Current router / firewall', a.router_firewall], ['Current switches', a.switches],
    ['Wi-Fi problems', a.wifi_problems], ['Network outages', a.outages], ['Security concerns', a.security_concerns], ['CCTV cameras wanted', a.cctv_cameras || null], ['CCTV notes', a.cctv_notes], ['Server requirements', a.server_needs],
    ['Budget range', BUDGETS[a.budget_range]], ['Preferred implementation date', a.preferred_date]].filter(([, v]) => v !== null && v !== undefined && String(v).trim() !== '').map(([label, value]) => ({ label, value: String(value) }));
  const assumptions = ['Every figure under "Equipment" is a planning estimate from the numbers you gave, not a survey result.', 'We assumed about 20 to 30 Wi-Fi users per access point and at least one access point per floor.', 'We assumed up to one wired port per user as an upper estimate, plus ports for access points and cameras, with 20% spare.'];
  const recommendations = [], equipment = [], survey = ['Cable routes, distances and any civil work at each location.', 'Access point positions and a wireless coverage check on each floor.', 'Rack space, power and cooling for the equipment.', 'Internet service provider details, bandwidth and whether a second link is available.', 'Compatibility and age of your existing router, firewall and switches.'];
  const aps = { lo: Math.max(Math.ceil(a.users_count / 30), a.floors), hi: 0 }; aps.hi = Math.max(aps.lo, Math.ceil(a.users_count / 20));
  equipment.push({ item: 'Wi-Fi access points', quantity: aps.lo === aps.hi ? String(aps.lo) : `${aps.lo} to ${aps.hi}`, basis: `${a.users_count} users across ${a.floors} floor${a.floors === 1 ? '' : 's'}` });
  const ports = Math.ceil((a.users_count + aps.hi + (a.cctv_cameras || 0)) * 1.2), sw24 = Math.max(1, Math.ceil(ports / 24));
  equipment.push({ item: 'Managed switches (24-port class)', quantity: String(sw24), basis: `about ${ports} ports including spare; the access points and cameras need PoE ports` });
  const tier = a.users_count <= 25 ? 'entry-level' : a.users_count <= 100 ? 'mid-range' : a.users_count <= 500 ? 'enterprise-class' : 'high-capacity (needs design)';
  equipment.push({ item: `Firewall / UTM, ${tier}`, quantity: '1', basis: `${a.users_count} users` });
  recommendations.push(`A ${tier} firewall / UTM at the internet edge, with the access points and cameras on separate network segments (VLANs).`);
  if (a.locations > 1) { recommendations.push(`Secure connectivity between your ${a.locations} locations (site-to-site VPN or a leased line), decided after the survey.`); equipment.push({ item: 'Firewall / UTM for each additional location', quantity: String(a.locations - 1), basis: `${a.locations} locations` }); }
  if (a.wifi_problems) { recommendations.push('A wireless survey before choosing access point positions, because you reported Wi-Fi problems.'); }
  if (a.outages) { recommendations.push('A second internet link with automatic failover, and a UPS for the network equipment, because you reported outages. The cause of the outages is not known until we inspect the setup.'); }
  if (a.security_concerns) { recommendations.push('A security review covering firewall rules, guest Wi-Fi separation, remote access and backups, starting from the concerns you listed.'); }
  if (a.cctv_cameras > 0) { const ch = [4, 8, 16, 32, 64].find(n => n >= a.cctv_cameras) || up(a.cctv_cameras, 16); equipment.push({ item: 'Network video recorder', quantity: `1 (${ch} channels)`, basis: `${a.cctv_cameras} cameras` }); equipment.push({ item: 'IP cameras', quantity: String(a.cctv_cameras), basis: 'the number you asked for' }); survey.push('Camera positions, lens and resolution choice, and how many days of recording to keep (this sets the storage size).'); }
  if (a.server_needs) { recommendations.push('Server and backup sizing from your list of applications and users, confirmed at the survey.'); survey.push('Server and storage sizing: applications, number of users, data size and backup needs.'); }
  const budget = { stated: BUDGETS[a.budget_range], note: a.budget_range === 'not_sure' ? 'You have not chosen a range yet. We will give a price on the quotation once the equipment is confirmed.' : 'This is the range you gave us. This summary does not price the equipment; the confirmed price is stated on your quotation.' };
  return { version: 1, provided, assumptions, recommendations, equipment, budget, survey };
}
// Short text carried into the quote form's notes when the customer starts a quote from an assessment (kept under the 2000-character notes limit with the prefix the form adds).
export function planText(number, s) {
  const eq = s.equipment.map(e => `${e.item}: ${e.quantity}`).join('; '), t = `Network assessment ${number}. Planning estimate: ${eq}. Budget range: ${s.budget.stated}. To be confirmed at a site survey.`;
  return t.length > 1800 ? t.slice(0, 1797) + '...' : t;
}
