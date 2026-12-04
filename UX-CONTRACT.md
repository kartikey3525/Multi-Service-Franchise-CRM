# Product interaction contract

## Canonical ownership

| Capability                                                           | Owner                                        | Contract                                                                             |
| -------------------------------------------------------------------- | -------------------------------------------- | ------------------------------------------------------------------------------------ |
| Buttons, fields, cards, status, table, stepper, empty/loading states | `apps/web/src/components/ui.tsx`             | Shared CSS in `ui.css`; route-specific names may wrap these components               |
| Select and date input                                                | Native HTML control                          | Preserve browser keyboard, touch, and locale behavior; visible labels required       |
| Form validation                                                      | Server Zod schema plus inline field feedback | Drafts may be incomplete; submission validation belongs to a later milestone         |
| Toast/live feedback                                                  | Shared `Toast` primitive                     | `role=status` for success/info; `role=alert` for errors                              |
| CRUD destination                                                     | Owning route                                 | Save keeps the user in the draft flow; explicit Back returns to the originating list |
| Scrollbar                                                            | Global `styles.css`                          | Stable geometry, system scrollbar colors, no screen-only scrollbar skin              |

## Partner workspace

- Partner routes keep partner navigation reachable and expose only links supported by the current session permissions.
- The order wizard shows a visible four-step progress indicator: service, customer, details, and review. It loads only active, reviewed services allowed by the partner's active reviewed plan.
- If no eligible service exists, show an intentional empty state explaining that the catalogue is being reviewed. Do not show a workaround, allow arbitrary service IDs, or imply that ordering is available.
- Draft autosave is explicit and idempotent. Show Saving, Saved, or Save failed with a retry action; never claim a save before the API confirms it.
- Required service documents use private uploads and short-lived upload links. Object keys are never returned after the upload response, logged, audited, or put into a notification.
- No submit action, wallet hold, payment, or partner activation is available in M5-06.

## Forms, tables, and feedback

- Every input has a visible label, an inline plain-language error, and `aria-invalid`/`aria-describedby` when invalid.
- Keyboard focus is visible; focus order follows the visual order. Destructive changes require an app-owned confirmation.
- Table headers remain visible within a bounded table region. At narrow widths, represent records as stacked cards rather than forcing horizontal page scroll.
- Loading uses a shared skeleton only when the content shape is stable. Empty, error, and success states explain the next action.
- Layouts use flexible widths and wrapping so English, Hindi, and longer strings can expand without clipping.
- The admin order queue uses status/assignment filters and labelled order cards. Assignment controls are available only when the explicit assignment flag and OA-06 approval are both active; with either gate closed, staff options stay hidden and assignment requests are refused. The queue itself never implies that work has started.
- Order processing API actions remain unavailable unless `ORDER_PROCESSING_ENABLED` and approved OA-03 service, OA-06 staff-assignment, and OA-08 operating-procedure settings are all present. The flag is false by default. The queue must not imply that an order has started, a query was answered, a hold was released, or work completed. Partner/admin detail actions belong with the M5-10 order detail surfaces.
- Catalogue archive and customer deactivation present a reversible inline confirmation before the existing soft-status action. Both retain records and explain what the action changes.
- Public discovery provides a concise next step on the homepage and intentional empty/review states at `/plans` and `/services`; unapproved services and plans never appear as orderable, and missing catalogue data is not styled as a failure.
- Partner/admin order detail pages show a privacy-minimal summary, query history, document metadata, and a chronological timeline. Event detail payloads, actor IDs, personal data, file names, and object keys stay out of the view. Download and upload controls are permission/state/approval-gated; private URLs are short lived, and a completed upload is shown only after the API confirms storage existence.
- The public `/status` page reads the token from the URL fragment once and immediately removes it from browser history; it sends it in POST bodies only. It shows only the safe timeline and output documents selected by the partner. Expired, revoked, invalid, and gate-closed links use the same plain unavailable state. Downloads return short-lived private URLs only after server-side token, order, share selection, approval, and object checks. English and Hindi fit without clipping at all supported widths.
- Partner order details let authorized partner roles choose uploaded outputs, generate a one-time customer link, copy it, rotate it, or revoke it. Explain expiry and that rotation invalidates the earlier URL. Revocation uses an inline confirmation that explains immediate loss of access. Do not reveal the token again after page navigation or reload; closed approvals show a clear gated state and no action controls.
- The admin order detail shows a refund action only to an admin whose session has `orders.refund`, and only for a completed order. Before posting, show an inline confirmation explaining the irreversible credit-note and wallet-reversal effects, with the cancel action first in focus order. After success, keep a persistent recorded state visible next to the updated refunded status. Explain that approved billing, service terms, finance assignment and operating procedures are prerequisites; server gates remain authoritative.
- Partner customer editing includes optional invoice billing address and state so an eligible customer can be invoiced later. Keep those fields visibly optional in draft/customer maintenance; the server refuses order completion when required invoice billing fields are absent rather than fabricating an invoice snapshot.
- Customer detail may show only the partner's own bounded service history, saved notes, and business/GSTIN profiles. CSV import requires preview and explicit apply; row errors show row, field, and reason code without echoing cell values. CSV export is permissioned and never includes PAN.
- The partner lead workspace shows a pipeline board with stage counts, text/stage filters, a labelled manual-create form, and a private activity panel. Owner choices come only from the partner's active staff. Stage, follow-up, and conversion actions are explicit and server-authorized; restricted sessions do not see write controls. Conversion creates or reuses one same-partner customer and has a clear success state. At phone widths lanes stack vertically, cards wrap names/contact safely, and the activity timeline remains in normal document flow. English/Hindi expansion must not clip controls or change logical focus order.
- The partner reminders page provides a labelled customer/date/type/note form and a seven-day calendar strip. Dates use Asia/Kolkata calendar boundaries and the API remains authoritative for customer ownership. Each due item has an explicit completion action and a clear empty state. In-app reminder alerts use generic copy and never show customer or note details; customer email is queued only when the default-off `CRM_CUSTOMER_REMINDER_EMAIL_ENABLED` flag is explicitly enabled. No date is inferred from unapproved service templates. English/Hindi labels wrap naturally, and focus proceeds from customer to type, due date, note, and save.
- The partner CRM overview presents a concise lead-stage funnel and current-week reminder/follow-up totals from `/crm/dashboard`. Counts are scoped to the authenticated partner and the response never includes lead/customer data. Provide loading, retryable error, zero-count states, and clear links to lead/reminder workspaces; retain keyboard order from overview navigation into summary sections and actions.
- Admin recurrence settings are a review-only configuration workspace. Keep the global feature flag visibly closed by default; identify inactive/unreviewed catalogue services and show no configured schedule until an admin explicitly enters one. Preview dates are illustrative and cannot create orders. Confirmation is required before marking settings approved. English/Hindi labels wrap naturally; the service picker precedes cadence fields, handoff mode, lead time, approval, and save.

## Locale and route titles

- English is the current default locale. The order wizard includes English and Hindi copy; it must not silently claim that the rest of the application is localized.
- The wizard owns a descriptive document title. Do not place personal data in titles, URLs, or browser history.
- Every navigable route sets a concise document title from the active locale's message catalog. Titles must not contain customer data, order IDs, tokens, or other private values. Loading and error states retain the safe route title.

## Verification

The Playwright suite checks the wizard's no-service state, public order status state, partner link controls, and responsive layout at 375, 768, 1280, and 1728px. Authentication and order data use synthetic local fixtures; no external services or business records are used.

- Order event notifications are created in the same transaction as their append-only event. The private inbox is scoped to the signed-in Actor and contains only order reference, state and generic template copy; it cannot expose customer contact, form answers, file metadata, or event details. Email templates are editable by `settings.manage` admins, but email starts disabled and requires the default-off order-email flag plus OA-03/OA-06/OA-08 approvals. The inbox and template editor support English/Hindi expansion and keep the order route as the primary action.

### Commission setup

The admin commission workspace saves only inactive rule drafts while OA-04 remains open. Preview is sample-only: it shows matching draft candidates by upline level and says “not payable”; it never creates a commission entry or wallet credit. Use integer paise for flat values and integer basis points for percentage values. Do not imply that preview resolves specificity or represents a real partner payment; M8-03 owns rule resolution.

### Partner commission statements

`/partner/commissions` is read-only and requires the `commissions.view` permission. The partner sees their own ledger movements by month and can download the same privacy-minimal statement as a private PDF. Distributor/master-distributor users additionally see descendant level-zero override scope only; retailers never receive the downline route. While OA-04 or `COMMISSIONS_ENABLED` is closed, render the generic unavailable state without financial rows or PDF action. Show month, order reference, level, movement type, posting date, and safe amount only; exclude customer details, bank/PAN/GST identity and internal ledger/rule identifiers. Keep focus order and English/Hindi expansion intact at supported widths.

### Partner payout requests

`/partner/payouts` requires payout view/manage permissions. The default closed screen has a generic approval message and never shows balances or form controls. When enabled, show only the Actor's available commission balance, submitted request amounts/status/date, and a single amount form. The API requires approved OA-04 envelopes, enabled partner TOTP, owner membership, and existing encrypted bank/PAN details; the UI never displays those details and does not imply transfer. Keep the amount control and submit action stacked on mobile, keep the approval/transfer boundary visible, and preserve English/Hindi focus order and text wrapping.
