# Audit module

Append-only records for privileged and money actions. The dedicated audit database
and its `auditAppender` user permit only `find` and `insert` on `audit_log`; schema
hooks are not the security boundary. Integration tests verify MongoDB rejects
updates and deletes.

`runAuditedMutation` is the service boundary for state changes. Callers pass the
authenticated `Actor`, a stable action/entity/entity ID, and a before snapshot;
the operation returns its result and after snapshot. The helper redacts keys that
can contain credentials, secrets, or personal/contact/banking data, then appends
the entry before returning. Keep snapshots to changed, non-sensitive fields. A
separate audit database cannot participate in the business database transaction;
until a transactional outbox is introduced, callers must treat append failure as
an operational error and reconcile the business change. Do not use this helper
for operations where that split-commit behavior is unacceptable.

`GET /api/v1/admin/audit` requires `audit.view`. Filters are `actorUserId`,
`action`, `entity`, `entityId`, `from`, and `to`; pagination is `page` and
`pageSize` (maximum 100). Results use `{items,page,pageSize,total}`.
