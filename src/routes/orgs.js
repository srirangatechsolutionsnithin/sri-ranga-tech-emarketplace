import { ORG_ROLES, ROLE_LABEL, ORG_PERMS, orgAccess } from '../orgs.js';
// Organisation contacts: create an organisation, invite colleagues by email, change roles, remove people.
// Individual accounts are untouched until their owner chooses to create an organisation. Only an organisation
// administrator can manage the team; every check reads the database, never the session, so a role change applies at once.
const INVITE_DAYS = 7, MAX_TEAM = 25;
export function mountOrgRoutes(app, { auth, fail, parse, ah, z, V, pool, tx, config, sha256, randomToken, hashPassword, passwordProblem, signupLimit, audit, email }) {
  const roleZ = z.enum(ORG_ROLES), isId = s => z.string().uuid().safeParse(s).success;
  const customer = (req, res, next) => req.user.role === 'customer' ? next() : fail(res, 403, 'forbidden');
  const admin = ah(async (req, res, next) => { const a = await orgAccess(pool, req.user); if (!a.orgId || !a.can('org:manage')) return fail(res, 403, 'forbidden'); req.org = a; next(); });
  const adminCount = async (c, orgId) => Number((await c.query(`SELECT count(*) n FROM org_members m JOIN users u ON u.id=m.user_id WHERE m.org_id=$1 AND m.role='org_admin' AND m.removed_at IS NULL AND u.is_active`, [orgId])).rows[0].n);

  app.get(`${V}/orgs/me`, auth, customer, ah(async (req, res) => {
    const a = await orgAccess(pool, req.user);
    if (!a.orgId) return res.json({ organisation: null, roles: ORG_ROLES.map(r => ({ id: r, label: ROLE_LABEL[r] })) });
    const out = { organisation: { id: a.orgId, name: a.orgName }, role: a.role, role_label: ROLE_LABEL[a.role], permissions: ORG_PERMS[a.role], roles: ORG_ROLES.map(r => ({ id: r, label: ROLE_LABEL[r] })) };
    if (a.can('org:manage')) {
      out.members = (await pool.query(`SELECT m.user_id id, u.email, u.full_name, u.phone, m.role, m.joined_via, m.created_at FROM org_members m JOIN users u ON u.id=m.user_id WHERE m.org_id=$1 AND m.removed_at IS NULL ORDER BY m.created_at`, [a.orgId])).rows;
      out.invites = (await pool.query(`SELECT id, email, role, expires_at, created_at FROM org_invites WHERE org_id=$1 AND accepted_at IS NULL AND revoked_at IS NULL ORDER BY created_at DESC`, [a.orgId])).rows.map(i => ({ ...i, expired: new Date(i.expires_at) < new Date() }));
    }
    res.json(out);
  }));

  app.post(`${V}/orgs`, auth, customer, ah(async (req, res) => {
    const b = parse(z.object({ name: z.string().trim().min(1).max(200).optional() }).strict(), req.body, res); if (!b) return;
    const r = await tx(async c => {
      const u = (await c.query('SELECT organisation FROM users WHERE id=$1 FOR UPDATE', [req.user.id])).rows[0];
      if ((await c.query('SELECT 1 FROM org_members WHERE user_id=$1 AND removed_at IS NULL', [req.user.id])).rowCount) return { code: 409, error: 'already_in_organisation' };
      const name = b.name || u.organisation; if (!name) return { code: 400, error: 'name_required' };
      await c.query('DELETE FROM org_members WHERE user_id=$1', [req.user.id]); // a former member who left starts again; their old row only existed to keep history visible to the old organisation
      const id = (await c.query('INSERT INTO organisations(name,created_by) VALUES($1,$2) RETURNING id', [name, req.user.id])).rows[0].id;
      await c.query(`INSERT INTO org_members(user_id,org_id,role,joined_via) VALUES($1,$2,'org_admin','created')`, [req.user.id, id]);
      await audit(c, req.user.id, 'org.create', 'organisation', id, { name }); return { code: 201, body: { id, name } };
    });
    r.code === 201 ? res.status(201).json(r.body) : fail(res, r.code, r.error);
  }));

  app.patch(`${V}/orgs/me`, auth, customer, admin, ah(async (req, res) => {
    const b = parse(z.object({ name: z.string().trim().min(1).max(200) }).strict(), req.body, res); if (!b) return;
    await tx(async c => { await c.query('UPDATE organisations SET name=$1 WHERE id=$2', [b.name, req.org.orgId]); await audit(c, req.user.id, 'org.rename', 'organisation', req.org.orgId, { name: b.name }); });
    res.json({ name: b.name });
  }));

  app.post(`${V}/orgs/invites`, auth, customer, admin, ah(async (req, res) => {
    const b = parse(z.object({ email: z.string().trim().toLowerCase().email().max(200), role: roleZ }).strict(), req.body, res); if (!b) return;
    const token = randomToken();
    const r = await tx(async c => {
      await c.query('SELECT 1 FROM organisations WHERE id=$1 FOR UPDATE', [req.org.orgId]);
      if ((await c.query(`SELECT 1 FROM org_members m JOIN users u ON u.id=m.user_id WHERE m.org_id=$1 AND m.removed_at IS NULL AND lower(u.email)=$2`, [req.org.orgId, b.email])).rowCount) return { code: 409, error: 'already_member' };
      const open = Number((await c.query(`SELECT (SELECT count(*) FROM org_members WHERE org_id=$1 AND removed_at IS NULL) + (SELECT count(*) FROM org_invites WHERE org_id=$1 AND accepted_at IS NULL AND revoked_at IS NULL AND expires_at>now()) n`, [req.org.orgId])).rows[0].n);
      if (open >= MAX_TEAM) return { code: 409, error: 'team_limit' };
      await c.query(`UPDATE org_invites SET revoked_at=now() WHERE org_id=$1 AND lower(email)=$2 AND accepted_at IS NULL AND revoked_at IS NULL`, [req.org.orgId, b.email]); // re-inviting replaces the earlier link
      const id = (await c.query(`INSERT INTO org_invites(org_id,email,role,token_hash,invited_by,expires_at) VALUES($1,$2,$3,$4,$5,now()+($6::int * interval '1 day')) RETURNING id`, [req.org.orgId, b.email, b.role, sha256(token), req.user.id, INVITE_DAYS])).rows[0].id;
      await email(c, b.email, `You have been invited to ${req.org.orgName} on Sri Ranga Tech Emarket`, `${req.org.orgName} has invited you as ${ROLE_LABEL[b.role]}. The link works for ${INVITE_DAYS} days and can be used once. If you were not expecting this, ignore this email.`, `${config.publicUrl}/account/#join=${token}`);
      await audit(c, req.user.id, 'org.invite', 'organisation', req.org.orgId, { invite: id, role: b.role }); return { code: 201, body: { id, email: b.email, role: b.role } };
    });
    r.code === 201 ? res.status(201).json(r.body) : fail(res, r.code, r.error);
  }));

  app.delete(`${V}/orgs/invites/:id`, auth, customer, admin, ah(async (req, res) => {
    if (!isId(req.params.id)) return fail(res, 404, 'not_found');
    const r = await pool.query(`UPDATE org_invites SET revoked_at=now() WHERE id=$1 AND org_id=$2 AND accepted_at IS NULL AND revoked_at IS NULL`, [req.params.id, req.org.orgId]);
    if (!r.rowCount) return fail(res, 404, 'not_found');
    await audit(pool, req.user.id, 'org.invite_revoke', 'organisation', req.org.orgId, { invite: req.params.id }); res.json({ revoked: true });
  }));

  app.patch(`${V}/orgs/members/:id`, auth, customer, admin, ah(async (req, res) => {
    const b = parse(z.object({ role: roleZ }).strict(), req.body, res); if (!b) return; if (!isId(req.params.id)) return fail(res, 404, 'not_found');
    const r = await tx(async c => {
      await c.query('SELECT 1 FROM organisations WHERE id=$1 FOR UPDATE', [req.org.orgId]);
      const m = (await c.query('SELECT role FROM org_members WHERE user_id=$1 AND org_id=$2 AND removed_at IS NULL', [req.params.id, req.org.orgId])).rows[0]; if (!m) return { code: 404, error: 'not_found' };
      await c.query('UPDATE org_members SET role=$1 WHERE user_id=$2', [b.role, req.params.id]);
      if (await adminCount(c, req.org.orgId) < 1) { await c.query('UPDATE org_members SET role=$1 WHERE user_id=$2', [m.role, req.params.id]); return { code: 409, error: 'last_admin' }; }
      await audit(c, req.user.id, 'org.role', 'organisation', req.org.orgId, { member: req.params.id, from: m.role, to: b.role }); return { code: 200 };
    });
    r.code === 200 ? res.json({ role: b.role }) : fail(res, r.code, r.error);
  }));

  app.delete(`${V}/orgs/members/:id`, auth, customer, admin, ah(async (req, res) => {
    if (!isId(req.params.id)) return fail(res, 404, 'not_found'); if (req.params.id === req.user.id) return fail(res, 400, 'cannot_remove_self');
    const r = await tx(async c => {
      await c.query('SELECT 1 FROM organisations WHERE id=$1 FOR UPDATE', [req.org.orgId]);
      const m = (await c.query('SELECT role, joined_via FROM org_members WHERE user_id=$1 AND org_id=$2 AND removed_at IS NULL', [req.params.id, req.org.orgId])).rows[0]; if (!m) return { code: 404, error: 'not_found' };
      await c.query('UPDATE org_members SET removed_at=now() WHERE user_id=$1', [req.params.id]);
      if (await adminCount(c, req.org.orgId) < 1) { await c.query('UPDATE org_members SET removed_at=NULL WHERE user_id=$1', [req.params.id]); return { code: 409, error: 'last_admin' }; }
      await c.query('UPDATE sessions SET revoked=true WHERE user_id=$1', [req.params.id]); // takes effect at once
      if (m.joined_via === 'invite') await c.query('UPDATE users SET is_active=false WHERE id=$1', [req.params.id]); // an account that only exists because of the invitation is switched off; its records stay with the organisation
      await audit(c, req.user.id, 'org.remove_member', 'organisation', req.org.orgId, { member: req.params.id }); return { code: 200 };
    });
    r.code === 200 ? res.json({ removed: true }) : fail(res, r.code, r.error);
  }));

  // ----- public: the invited person -----
  const inviteOf = async (db, token) => (await db.query(`SELECT i.id,i.org_id,i.email,i.role,i.invited_by,o.name,o.created_by FROM org_invites i JOIN organisations o ON o.id=i.org_id WHERE i.token_hash=$1 AND i.accepted_at IS NULL AND i.revoked_at IS NULL AND i.expires_at>now()`, [sha256(token)])).rows[0];
  app.post(`${V}/auth/org-invite`, signupLimit, ah(async (req, res) => {
    const b = parse(z.object({ token: z.string().min(10).max(100) }).strict(), req.body, res); if (!b) return;
    const i = await inviteOf(pool, b.token); if (!i) return fail(res, 400, 'invalid_token');
    const exists = (await pool.query('SELECT 1 FROM users WHERE lower(email)=lower($1)', [i.email])).rowCount > 0; // the person holding the link already knows the address; this only says which screen to show
    res.json({ organisation: i.name, email: i.email, role: i.role, role_label: ROLE_LABEL[i.role], account_exists: exists });
  }));

  // ----- an EXISTING customer account joins through the invitation (signed in as the invited address) -----
  // The customer decides whether their earlier requests, quotations, orders, invoices, tickets and warranties come along:
  //   bring_history true  -> everything is visible to the organisation by role (as for any member);
  //   bring_history false -> only what they create from now on is shared; what they already have stays private to them (org_members.history_before).
  const mine = async (req, res, token) => { // the invitation, if it is for this signed-in account
    const i = await inviteOf(pool, token); if (!i) { fail(res, 400, 'invalid_token'); return null; }
    if (i.email.toLowerCase() !== String(req.user.email).toLowerCase()) { fail(res, 403, 'wrong_account'); return null; }
    return i;
  };
  app.post(`${V}/me/org-invite/preview`, auth, customer, ah(async (req, res) => {
    const b = parse(z.object({ token: z.string().min(10).max(100) }).strict(), req.body, res); if (!b) return;
    const i = await mine(req, res, b.token); if (!i) return;
    const n = (await pool.query(`SELECT (SELECT count(*) FROM rfqs WHERE user_id=$1)::int requests, (SELECT count(*) FROM orders WHERE user_id=$1)::int orders, (SELECT count(*) FROM invoices WHERE user_id=$1)::int invoices, (SELECT count(*) FROM tickets WHERE user_id=$1)::int tickets`, [req.user.id])).rows[0];
    const already = (await pool.query('SELECT 1 FROM org_members WHERE user_id=$1 AND removed_at IS NULL', [req.user.id])).rowCount > 0;
    res.json({ organisation: i.name, role: i.role, role_label: ROLE_LABEL[i.role], existing: n, already_in_organisation: already });
  }));
  app.post(`${V}/me/org-invite/accept`, auth, customer, ah(async (req, res) => {
    const b = parse(z.object({ token: z.string().min(10).max(100), bring_history: z.boolean() }).strict(), req.body, res); if (!b) return;
    const r = await tx(async c => {
      const i = (await c.query(`SELECT i.id,i.org_id,i.email,i.role,i.invited_by,o.name FROM org_invites i JOIN organisations o ON o.id=i.org_id WHERE i.token_hash=$1 AND i.accepted_at IS NULL AND i.revoked_at IS NULL AND i.expires_at>now() FOR UPDATE OF i`, [sha256(b.token)])).rows[0];
      if (!i) return { code: 400, error: 'invalid_token' };
      if (i.email.toLowerCase() !== String(req.user.email).toLowerCase()) return { code: 403, error: 'wrong_account' };
      await c.query('SELECT 1 FROM users WHERE id=$1 FOR UPDATE', [req.user.id]);
      if ((await c.query('SELECT 1 FROM org_members WHERE user_id=$1 AND removed_at IS NULL', [req.user.id])).rowCount) return { code: 409, error: 'already_in_organisation' };
      await c.query('DELETE FROM org_members WHERE user_id=$1', [req.user.id]); // a former member starts again, as when creating an organisation
      await c.query('INSERT INTO org_members(user_id,org_id,role,joined_via,invited_by,history_before) VALUES($1,$2,$3,$4,$5,$6)', [req.user.id, i.org_id, i.role, 'invite', i.invited_by, b.bring_history ? null : new Date()]);
      await c.query('UPDATE org_invites SET accepted_at=now() WHERE id=$1', [i.id]);
      await audit(c, req.user.id, 'org.join', 'organisation', i.org_id, { role: i.role, invite: i.id, existing_account: true, bring_history: b.bring_history }); return { code: 200, body: { joined: true, organisation: i.name, bring_history: b.bring_history } };
    });
    r.code === 200 ? res.json(r.body) : fail(res, r.code, r.error);
  }));
  app.post(`${V}/auth/org-invite/accept`, signupLimit, ah(async (req, res) => {
    const b = parse(z.object({ token: z.string().min(10).max(100), password: z.string().max(128), full_name: z.string().trim().max(120).optional(), phone: z.string().trim().max(20).optional() }).strict(), req.body, res); if (!b) return;
    const peek = await inviteOf(pool, b.token); if (!peek) return fail(res, 400, 'invalid_token');
    const problem = passwordProblem(b.password, peek.email); if (problem) return fail(res, 400, 'weak_password', problem);
    const hash = await hashPassword(b.password);
    const r = await tx(async c => {
      const i = (await c.query(`SELECT i.id,i.org_id,i.email,i.role,i.invited_by,o.name,o.created_by FROM org_invites i JOIN organisations o ON o.id=i.org_id WHERE i.token_hash=$1 AND i.accepted_at IS NULL AND i.revoked_at IS NULL AND i.expires_at>now() FOR UPDATE OF i`, [sha256(b.token)])).rows[0];
      if (!i) return { code: 400, error: 'invalid_token' };
      if ((await c.query('SELECT 1 FROM users WHERE lower(email)=lower($1)', [i.email])).rowCount) return { code: 409, error: 'account_exists' };
      const base = (await c.query('SELECT gstin,billing_address,billing_state,billing_pincode FROM users WHERE id=$1', [i.created_by])).rows[0] ?? {}; // the organisation's billing details, copied once so quotations raised by a colleague carry them
      const u = (await c.query(`INSERT INTO users(email,password_hash,organisation,full_name,phone,gstin,billing_address,billing_state,billing_pincode,email_verified) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,true) RETURNING id`, [i.email, hash, i.name, b.full_name ?? null, b.phone ?? null, base.gstin ?? null, base.billing_address ?? null, base.billing_state ?? null, base.billing_pincode ?? null])).rows[0].id; // opening the emailed link proves the address
      await c.query('INSERT INTO org_members(user_id,org_id,role,joined_via,invited_by) VALUES($1,$2,$3,$4,$5)', [u, i.org_id, i.role, 'invite', i.invited_by]);
      await c.query('UPDATE org_invites SET accepted_at=now() WHERE id=$1', [i.id]);
      await audit(c, u, 'org.join', 'organisation', i.org_id, { role: i.role, invite: i.id }); return { code: 201 };
    });
    r.code === 201 ? res.status(201).json({ joined: true }) : fail(res, r.code, r.error);
  }));
}
