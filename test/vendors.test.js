import test from 'node:test'; import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createTestDb, psqlAvailable } from './support/psql-db.js';
const skip = !psqlAvailable() && 'no PostgreSQL';

test('vendor permissions: staff read/write split and customers excluded', async t => {
  let can; try { ({ can } = await import('../src/security.js')); } catch { return t.skip('argon2 driver not installed in this environment'); }
  for (const r of ['super_admin', 'product_manager']) { assert.ok(can(r, 'vendor:read')); assert.ok(can(r, 'vendor:write')); }
  for (const r of ['sales_manager', 'auditor']) { assert.ok(can(r, 'vendor:read')); assert.ok(!can(r, 'vendor:write'), r); }
  for (const r of ['customer', 'support_engineer', 'order_manager', 'finance_manager', 'quotation_manager']) { assert.ok(!can(r, 'vendor:read'), r); assert.ok(!can(r, 'vendor:write'), r); }
});

test('migration 013: vendors, unique GSTIN, constraints, cascade, rollback', { skip }, () => {
  const db = createTestDb();
  try {
    db.sql("INSERT INTO products(sku,kind,name,gst_bps) VALUES('SKU-1','product','Switch',1800),('SKU-2','product','Router',1800)");
    const id = db.sql("INSERT INTO vendors(name,kind,gstin) VALUES('Acme Networks','distributor','29AVWPN4693B1ZW') RETURNING id").split('\n')[0];
    assert.equal(db.sql(`SELECT status FROM vendors WHERE id='${id}'`), 'pending');
    assert.throws(() => db.sql("INSERT INTO vendors(name,kind,gstin) VALUES('Dup','vendor','29AVWPN4693B1ZW')"), /unique|duplicate/i);
    db.sql("INSERT INTO vendors(name,kind) VALUES('No GST A','vendor'),('No GST B','vendor')");          // NULL gstin may repeat
    assert.throws(() => db.sql("INSERT INTO vendors(name,kind) VALUES('X','reseller')"), /check/i);
    assert.throws(() => db.sql("INSERT INTO vendors(name,kind,status) VALUES('Okay','vendor','banned')"), /check/i);
    assert.throws(() => db.sql("INSERT INTO vendors(name,kind) VALUES(' ','vendor')"), /check/i);
    db.sql(`INSERT INTO vendor_products(vendor_id,sku,lead_time_days) VALUES('${id}','SKU-1',7)`);
    assert.throws(() => db.sql(`INSERT INTO vendor_products(vendor_id,sku) VALUES('${id}','NOPE')`), /foreign key/i);
    assert.throws(() => db.sql(`INSERT INTO vendor_products(vendor_id,sku,lead_time_days) VALUES('${id}','SKU-2',999)`), /check/i);
    // the upsert used by PUT /admin/vendors/:id/products/:sku
    db.sql(`INSERT INTO vendor_products(vendor_id,sku,lead_time_days,note) VALUES('${id}','SKU-1',3,'n') ON CONFLICT (vendor_id,sku) DO UPDATE SET lead_time_days=EXCLUDED.lead_time_days, note=EXCLUDED.note`);
    assert.equal(db.sql(`SELECT lead_time_days||note FROM vendor_products WHERE vendor_id='${id}' AND sku='SKU-1'`), '3n');
    // the list query used by GET /admin/vendors
    assert.equal(db.sql("SELECT count(*) FROM vendors WHERE (NULL::text IS NULL OR kind=NULL) AND ('active'::text IS NULL OR status='active')"), '0');
    assert.equal(db.sql(`SELECT (SELECT count(*)::int FROM vendor_products vp WHERE vp.vendor_id=vendors.id) FROM vendors WHERE id='${id}'`), '1');
    db.sql("DELETE FROM products WHERE sku='SKU-1'");   // catalogue removal clears the link
    assert.equal(db.sql('SELECT count(*) FROM vendor_products'), '0');
    db.sql("INSERT INTO vendor_products(vendor_id,sku) VALUES('" + id + "','SKU-2')");
    db.sql(`DELETE FROM vendors WHERE id='${id}'`);     // vendor removal clears its links
    assert.equal(db.sql('SELECT count(*) FROM vendor_products'), '0');
    db.sql(fs.readFileSync('migrations/down/013_vendors.down.sql', 'utf8'));
    assert.equal(db.sql("SELECT count(*) FROM information_schema.tables WHERE table_name IN ('vendors','vendor_products')"), '0');
  } finally { db.drop(); }
});
