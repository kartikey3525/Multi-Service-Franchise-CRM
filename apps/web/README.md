# Web portal

Responsive React/Vite application with public, partner, and admin route areas. All user-facing strings live in `src/messages/en.json`; API calls go through the typed client. No direct database access.

# Web application

The admin portal provides admin sign-in, required first-use TOTP enrollment with
one-time recovery-code display, a user list with profile/status and role editing,
and a filtered audit log. It uses the cookie-backed API session and the session
CSRF token for state-changing requests. User and audit data come from the local
API; no real business values are required for UI development.

The partner portal provides sign-in, generic forgot/reset password screens,
session-protected self-profile and password changes, optional authenticator setup
with one-time recovery codes, and navigation links filtered by the current
session's permission keys. Partner pages consume the existing auth/outbox flows;
the reset email targets `/partner/reset`.
