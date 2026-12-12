// Organisation access: who may see and do what for a customer account.
//
// A customer with no active org_members row is an individual and keeps full access to their own records, exactly
// as before. A member sees records created by any member of the same organisation, limited by role; they always
// still see what they created themselves. Roles are looked up from the database on every request, so a role change
// or removal takes effect at once. Staff never use this: they have their own permission model in security.js.
export const ORG_ROLES = ['org_admin', 'purchaser', 'technical', 'accounts'];
export const ROLE_LABEL = { org_admin: 'Organisation administrator', purchaser: 'Purchaser', technical: 'Technical contact', accounts: 'Accounts contact' };
// Areas (read) and actions (write). Every member may raise and answer support tickets of their own.
export const ORG_PERMS = {
  org_admin: ['org:manage', 'rfq:read', 'rfq:write', 'quotation:read', 'quotation:write', 'order:read', 'order:write', 'order:pay', 'invoice:read', 'ticket:read', 'ticket:write', 'service:read', 'service:write'],
  purchaser: ['rfq:read', 'rfq:write', 'quotation:read', 'quotation:write', 'order:read', 'order:write', 'ticket:write'],
  technical: ['order:read', 'ticket:read', 'ticket:write', 'service:read', 'service:write'],
  accounts: ['quotation:read', 'order:read', 'order:write', 'order:pay', 'invoice:read', 'ticket:write']
};
export const roleCan = (role, perm) => !!ORG_PERMS[role]?.includes(perm);

// -> { userId, orgId|null, role|null, memberIds: uuid[], can(perm), ids(perm) }
export async function orgAccess(db, user) {
  const m = (await db.query(`SELECT m.org_id, m.role, o.name FROM org_members m JOIN organisations o ON o.id=m.org_id WHERE m.user_id=$1 AND m.removed_at IS NULL`, [user.id])).rows[0];
  if (!m) return { userId: user.id, orgId: null, orgName: null, role: null, memberIds: [user.id], can: () => true, ids: () => [user.id] };
  // The person asking goes first: org_row_visible() (migration 041) treats ids[1] as the viewer, so a member who kept earlier records private still sees their own.
  const memberIds = [user.id, ...(await db.query('SELECT user_id FROM org_members WHERE org_id=$1 AND user_id<>$2', [m.org_id, user.id])).rows.map(r => r.user_id)];
  const can = perm => roleCan(m.role, perm);
  // own=false: documents the staff issue to the organisation (invoices, warranty, AMC) are role-only for members, even if the member's account is the one on the order
  return { userId: user.id, orgId: m.org_id, orgName: m.name, role: m.role, memberIds, can, ids: (perm, own = true) => can(perm) ? memberIds : own ? [user.id] : [] };
}
