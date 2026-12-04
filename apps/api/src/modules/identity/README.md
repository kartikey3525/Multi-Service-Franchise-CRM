# Identity module

Users, roles, sessions, authentication, TOTP, and audit integration (M1). Admin and partner auth remain separate. Passwords use Argon2, cookies are HTTP-only, state changes require CSRF, and admins require TOTP.

Admin TOTP secrets are encrypted with AES-256-GCM using `FIELD_ENCRYPTION_KEY`; ten recovery codes are generated at enrollment and stored as Argon2 hashes. The raw recovery codes are returned only once. Admin access remains limited to enrollment until TOTP verification completes.

`roles` store permission keys from `@crm/shared`, and `user_roles` assigns one or more roles to a user. `make seed` upserts the eleven defined admin and partner roles and their permission sets. Register API routes with explicit `public`, `session`, or `permission` access metadata; permission routes use `registerPermissionRoute`, which binds `RequirePermission` to the route. The route inventory test traverses mounted Express routers and fails when a route has no access metadata or an admin business route lacks a permission. Admin login and TOTP setup/verification remain session/public auth flows.

Authenticated request actors contain user ID, kind, assigned role IDs, and (for partner users) a single partner membership. Actor resolution fails closed when a partner user has zero or multiple memberships. `scopeToActor` leaves admin filters intact and intersects partner filters with that partner's ID; missing identity or partner scope fails closed. The partner tree endpoint derives its root from this Actor and uses the materialized hierarchy path.

Partner session data carries the user's `authVersion`. Actor resolution compares the session value with the current user record; the admin partner 2FA reset increments that version to invalidate existing partner sessions, including sessions created before the version field was introduced (treated as version zero).

Admin identity APIs expose paginated user listing (`users.view`), role catalog (`users.view`), user profile/status edits (`users.manage`), and role assignment (`roles.manage`). Assignment validates that every role exists and matches the user's admin/partner kind. Self-deactivation is refused. Profile and role changes append redacted audit records. `GET /auth/me` returns the current session identity and CSRF token for browser reload recovery.

Partner self-service routes resolve the user from the session Actor only. Partners can view/update their own contact profile and change their password after confirming the current password; sensitive values are never included in audit snapshots. Optional partner TOTP uses the same encrypted-secret and one-time hashed-recovery-code storage as admin TOTP. `/auth/me` also returns the assigned role permission keys so the partner shell can show only role-appropriate navigation links.

`MongooseActorScopedRepository` applies `scopeToActor` to every read filter, including `$or` and caller-supplied partner IDs; missing Actor or partner scope throws before querying. The M1 integration test exercises the repository against MongoDB with records for two synthetic partners. API startup requires bootstrap credentials from environment and calls the idempotent identity seeder before listening; the bootstrap user is inserted once, linked to `super_admin`, and remains TOTP-setup gated.

Identity models live in `models.ts`. Audit events use a dedicated `franchise_crm_audit` database and a separate `AUDIT_DATABASE_URL`; its `auditAppender` MongoDB role has only `find` and `insert` privileges on `audit_log`. The app user has no privilege in that database. Indexes and collections are created by the migration-only root connection, not by the audit writer. The long-running API does not receive migration credentials. This database-level separation is the MongoDB equivalent of the annex's append-only SQL trigger requirement. Tests use a disposable database and verify MongoDB rejects audit update and delete commands.

M2-08 reuses the AES-256-GCM field helper for PAN and bank account values. The partner repository is the only path that selects/decrypts those fields and returns masked output; models default them out of query projections.
