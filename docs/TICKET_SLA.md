# Support ticket first-reply targets (December 2026)

Owner decision (2026-12-08): the first staff reply is due within **8 hours for high-priority tickets and 48 hours for normal tickets**, counted in calendar hours from when the ticket was raised. The constants are `SLA_HOURS` in `src/app.js`.

- **Derived, not stored.** Due time = created time + target. A ticket's first staff message is its first reply. Priority changes recompute the target from the original creation time. No migration.
- **States** (`sla` on `GET /api/v1/admin/tickets`, permission `ticket:read`): `due` (not yet replied, within target), `overdue`, `met`, `late` (replied, but after the target), `na` (resolved or closed without a staff reply).
- **Admin screens:** a "First reply" column on the Support tickets list; an Overview tile "Tickets past first-reply target" (only when above zero, only for roles with `ticket:read`, from `tickets_overdue` in `/admin/stats`).
- **Staff only.** Customers never receive the timer, due time or state. Customer messages do not count as a reply.
- Not done: resolution-time targets, business-hours counting, escalation emails. Test: `test/ticket-sla.test.js`.
