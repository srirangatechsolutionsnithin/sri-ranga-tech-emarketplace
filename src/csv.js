import { issuerRows } from './documents/identity.js';
// CSV output for reports. Cells that a spreadsheet could read as a formula are prefixed with a quote (CSV injection).
const cell = v => { let s = v == null ? '' : String(v); if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
export const csv = rows => rows.map(r => r.map(cell).join(',')).join('\r\n') + '\r\n';
export const rupees = p => p == null ? '' : (Number(p) / 100).toFixed(2);

// Flatten the /admin/reports payload (already limited to what this role may see) into labelled sections.
export function reportRows(r) {
  const R = rupees, rows = [];
  const sec = (title, head, body) => { if (rows.length) rows.push([]); rows.push([title]); rows.push(head); rows.push(...body); };
  rows.push(['Sri Ranga eMarket report'], ...issuerRows(), ['Period', r.from, r.to]);
  sec('Summary', ['Measure', 'Value'], [['Orders (not cancelled)', r.sales.orders], ['Order value incl. GST (INR)', R(r.sales.total_paise)], ['Paid (INR)', R(r.sales.paid_paise)], ['RFQs received', r.rfq.received], ['RFQs quoted', r.rfq.quoted], ['RFQs converted to orders', r.rfq.converted], ['RFQ to order (%)', r.rfq.conversion_bps == null ? '' : (r.rfq.conversion_bps / 100).toFixed(2)], ['Unpaid orders (all dates)', r.outstanding.orders], ['Outstanding payments (INR)', R(r.outstanding.total_paise)]]);
  sec('Orders by status', ['Status', 'Orders'], r.orders_by_status.map(x => [x.status, x.n]));
  sec('GST on issued documents (not a GST return)', ['Document', 'Count', 'Taxable (INR)', 'CGST (INR)', 'SGST (INR)', 'IGST (INR)', 'Total (INR)'], [['Invoices', r.gst.invoices], ['Credit notes', r.gst.credit_notes]].map(([n, g]) => [n, g.documents, R(g.taxable_paise), R(g.cgst_paise), R(g.sgst_paise), R(g.igst_paise), R(g.total_paise)]));
  sec('Product performance (top 10, sales excl. GST)', ['SKU', 'Product', 'Orders', 'Units', 'Sales excl. GST (INR)'], r.products.top.map(x => [x.sku, x.name, x.orders, x.units, R(x.revenue_ex_gst_paise)]));
  const sp = r.suppliers.items.some(x => x.purchase_total_paise !== undefined);
  sec('Supplier performance', ['Supplier', 'Items', 'Open', 'Received', 'Cancelled', 'Avg days to confirm', 'Dispatches with both dates', 'Dispatched on time', 'Avg days late (late ones)', ...(sp ? ['Purchase total (INR)'] : [])], r.suppliers.items.map(x => [x.supplier, x.items, x.open, x.received, x.cancelled, x.avg_days_to_confirm, x.dispatch_dated ?? '', x.dispatched_on_time ?? '', x.avg_days_late ?? '', ...(sp ? [R(x.purchase_total_paise)] : [])]));
  if (r.margin) sec('Gross margin (internal)', ['Measure', 'Value'], [['Orders counted', r.margin.orders_counted], ['Sales excl. GST (INR)', R(r.margin.revenue_ex_gst_paise)], ['Purchase cost (INR)', R(r.margin.cost_paise)], ['Gross profit (INR)', R(r.margin.gross_profit_paise)], ['Margin (%)', r.margin.margin_bps == null ? '' : (r.margin.margin_bps / 100).toFixed(2)]]);
  return rows;
}
