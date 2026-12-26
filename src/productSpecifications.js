// Public, curated OEM facts are deliberately separate from the commercial catalogue.
// A SKU alone is not sufficient: never attach another model's measurements to a changed listing.
import fs from 'node:fs';

const domains = Object.freeze({
  Cisco: ['cisco.com'],
  Fortinet: ['fortinet.com'],
  Sophos: ['sophos.com'],
  SonicWall: ['sonicwall.com'],
  'HPE Aruba Networking': ['hpe.com'],
  'TP-Link (Omada)': ['omadanetworks.com', 'tp-link.com'],
  Ubiquiti: ['ui.com'],
  'D-Link': ['dlink.com'],
  NETGEAR: ['netgear.com'],
  MikroTik: ['mikrotik.com'],
  Teltonika: ['teltonika-networks.com'],
  Dell: ['dell.com', 'delltechnologies.com'],
  Microsoft: ['microsoft.com'],
});
// These two exact manufacturer-authored PDFs were retrieved as PDF bytes and
// checked for model, revision and Teltonika attribution. The vendor uses Wix
// document hosting; do not trust arbitrary files on a shared CDN.
const teltonikaPdfPaths = new Set([
  '/ugd/9427d6_5d70d3c99ff64a459044c67eeb3c340a.pdf', // RUT906 v1.13
  '/ugd/9427d6_a1d4c6c14e2840cea4ed3c1305baaf53.pdf', // RUTX11 v1.41
]);
const kinds = new Set(['pdf', 'datasheet', 'specifications', 'downloads']);
export const documentLabel = kind => ({ pdf: 'Manufacturer PDF', datasheet: 'Online datasheet', specifications: 'Technical specifications', downloads: 'Document downloads' })[kind] || 'Manufacturer document';
export function isManufacturerDocument(brand, document) {
  if (!document || !kinds.has(document.kind) || typeof document.title !== 'string' || !document.title.trim()) return false;
  try {
    const u = new URL(document.url);
    return u.protocol === 'https:' && !u.username && !u.password && !u.port &&
      ((domains[brand] || []).some(d => u.hostname === d || u.hostname.endsWith('.' + d)) ||
        (brand === 'Teltonika' && document.kind === 'pdf' && u.hostname === 'download-files.wixmp.com' &&
          teltonikaPdfPaths.has(u.pathname) && !u.search && !u.hash));
  } catch { return false; }
}

// The checklist is guidance, not a claim that each product supports these capabilities.
const checklist = Object.freeze({
  'Firewalls & Network Security': ['Firewall, IPS, NGFW, threat protection and TLS throughput under comparable test conditions', 'Concurrent sessions, new sessions and VPN tunnels', 'WAN/LAN ports, transceivers, PoE, HA and power redundancy', 'Security subscription, support term, deployment sizing and firmware compatibility'],
  Switches: ['Access port count and speeds, uplink type and transceiver compatibility', 'Switching capacity, packet forwarding, MAC/VLAN scale and buffer', 'PoE standard, powered-port count and total budget', 'Layer 2/3 features, stacking, redundancy, management licensing and rack/power requirements'],
  'Wireless – Access Points': ['Wi-Fi generation, frequency bands, spatial streams and PHY rates', 'Antenna configuration, regulatory region, channel width and client density', 'Ethernet uplink, PoE requirement, mounting and environmental rating', 'Security, controller compatibility, licensing and site survey'],
  'Routers & Gateways': ['WAN and LAN interfaces, link speed, cellular bands or modem options', 'NAT/routing, VPN performance and concurrent sessions', 'Failover, load balancing, firewall features, VLAN and routing protocols', 'Power, mounting, controller or cloud subscription and ISP compatibility'],
  'Network Controllers': ['Managed devices, AP/switch/gateway limits and compatible firmware', 'Interfaces, power, form factor and management features', 'Cloud access, backup, upgrade and licensing requirements'],
  Servers: ['Configured CPU, memory capacity and technology', 'Drive bays, populated storage, RAID controller and network interfaces', 'PCIe expansion, chassis, power supply and redundancy', 'Operating system, management options and support coverage'],
  'Software & Subscriptions': ['Exact licence edition, seat limits, term and renewal', 'Included applications and services, security features and storage', 'Supported platforms, tenant compatibility and regional entitlements'],
});
export function selectionChecklist(section) { return Object.hasOwn(checklist, section) ? checklist[section] : []; }

// If the optional file is absent/unreadable, the existing storefront remains available.
// The coverage test checks the committed data and catches errors before release.
let catalogue = { products: {} };
try { catalogue = JSON.parse(fs.readFileSync(new URL('../db/product-specifications.json', import.meta.url), 'utf8')); }
catch { /* Fail closed, not with unverified specs. */ }

function specificationGroup(label) {
  if (/throughput|switching capacity|forwarding|latency|sessions|peer|tunnel|firewall policies|virtual domains|buffer|jumbo|mac table|vlan capacity|phy |data rate|client count|maximum clients|concurrent users|simultaneous users|managed devices|capacity|nat |routing fast|ssl inspection|tls inspection|^ips$|^ngfw$|^firewall avc|^ipsec vpn/i.test(label)) return 'Performance & capacity';
  if (/interface|uplink|ports?|transceiver|ethernet|radio bands|radio configuration|wi-fi standard|mimo|spatial streams|antenna|cellular|dual sim|coverage|connectivity|phy class|^wireless$/i.test(label)) return 'Connectivity & radios';
  if (/power|poe|mounting|form factor|weight|dimension|cooling|temperature|humidity|weather|enclosure|redundan/i.test(label)) return 'Power & installation';
  if (/management|security|licen[cs]e|subscription|entitlement|os$|operating system|mesh|support|business email|cloud storage|office apps|teams|^ai$|^stacking$/i.test(label)) return 'Management, software & security';
  return 'Platform & configuration';
}
export function productSpecifications(product) {
  if (!product || product.kind !== 'product' || !Object.hasOwn(catalogue.products || {}, product.sku)) return null;
  const record = catalogue.products[product.sku];
  if (record.brand !== product.brand || record.model !== product.model || record.section !== product.section) return null;
  const specifications = Object.entries(record.specifications || {})
    .filter(([label, value]) => label.trim() && typeof value === 'string' && value.trim())
    .map(([label, value]) => ({ label, value, group: specificationGroup(label) }));
  const documents = (record.documents || []).filter(d => isManufacturerDocument(record.brand, d));
  if (!specifications.length || !documents.length) return null;
  return { reviewedOn: catalogue.reviewedOn, specifications, documents, checklist: selectionChecklist(product.section) };
}

// Stable four-way split: the browser loads only the relevant small public data file.
export const SPECIFICATION_SHARDS = 4;
export function specificationShard(sku) { return [...sku].reduce((sum, c) => sum + c.charCodeAt(0), 0) % SPECIFICATION_SHARDS; }
