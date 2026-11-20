import test from 'node:test'; import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createTestDb, psqlAvailable } from './support/psql-db.js';
const skip = !psqlAvailable() && 'no PostgreSQL';

test('migration 012: ticket category defaults to general, rejects unknown values, rolls back cleanly', { skip }, () => {
  const db = createTestDb({ upTo: '011_hardening.sql' });
  try {
    db.sql("INSERT INTO users(id,email,password_hash,organisation) VALUES('00000000-0000-0000-0000-000000000001','a@b.test','x','Org')");
    db.sql("INSERT INTO tickets(number,user_id,subject) VALUES('T-OLD','00000000-0000-0000-0000-000000000001','pre-existing')");
    db.sql(fs.readFileSync('migrations/012_ticket_category.sql', 'utf8'));
    assert.equal(db.sql("SELECT category FROM tickets WHERE number='T-OLD'"), 'general');
    for (const c of ['installation', 'amc', 'warranty', 'general']) db.sql(`INSERT INTO tickets(number,user_id,subject,category) VALUES('T-${c}','00000000-0000-0000-0000-000000000001','s','${c}')`);
    assert.throws(() => db.sql("INSERT INTO tickets(number,user_id,subject,category) VALUES('T-BAD','00000000-0000-0000-0000-000000000001','s','bogus')"), /check/i);
    db.sql(fs.readFileSync('migrations/down/012_ticket_category.down.sql', 'utf8'));
    assert.equal(db.sql("SELECT count(*) FROM information_schema.columns WHERE table_name='tickets' AND column_name='category'"), '0');
    assert.equal(db.sql('SELECT count(*) FROM tickets'), '5');   // data preserved
  } finally { db.drop(); }
});
test('full migration chain applies, including 012', { skip }, () => {
  const db = createTestDb();
  try { assert.equal(db.sql("SELECT count(*) FROM information_schema.columns WHERE table_name='tickets' AND column_name='category'"), '1'); } finally { db.drop(); }
});
