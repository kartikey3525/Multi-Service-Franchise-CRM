# Product design direction

## Product and audience

This is a working console for Indian franchise partners and the staff who support them. Most work happens in repeat visits: checking balances, maintaining customers, preparing service requests, and reviewing records. The interface should feel calm, accountable, and quick to scan on a phone or laptop.

## Visual direction

Keep the existing deep navy and partner teal as the identity. Use a clean, ledger-like grid with crisp labels, generous page gutters, and a slim saffron marker for review or attention states. The memorable detail is the teal route rail and status marker: it echoes the partner network and makes each work state visible without decorative gradients.

### Palette

| Token     | Value     | Use                               |
| --------- | --------- | --------------------------------- |
| Ink       | `#17324B` | Primary text and admin navigation |
| Teal      | `#17644F` | Partner actions, links, success   |
| Teal dark | `#104C3C` | Hover and pressed actions         |
| Canvas    | `#F4F7F7` | Application background            |
| Surface   | `#FFFFFF` | Cards and panels                  |
| Line      | `#D9E4E3` | Borders and separators            |
| Muted     | `#59716F` | Secondary text                    |
| Saffron   | `#9A5A12` | Review and pending status         |
| Danger    | `#A32F37` | Validation and failure            |

### Type, space, and shape

- Use the local system sans stack; keep body copy at 16px and compact data labels at 13–14px. Money and identifiers use tabular numerals.
- Use a 4px spacing base with common steps of 8, 12, 16, 24, 32, and 48px.
- Use 10px control radius and 16px card radius. Keep shadows subtle and reserve them for elevated menus or dialogs.
- Use sentence case. Pair a compact eyebrow with one clear page title; avoid decorative all-caps prose.

## Runtime ownership

`apps/web/src/styles.css` owns runtime CSS custom properties and global base styles. `apps/web/src/components/ui.tsx` and `ui.css` own shared primitives. `docs/DESIGN_SYSTEM.md` records the component contracts. Do not copy token values into page styles; use the CSS variables.

## Anti-patterns

- No stock gradient hero or dashboard metric cards where there is no useful metric.
- No loud color blocks for ordinary CRUD states.
- No icon-only actions without accessible names.
- Do not style an unavailable service as an error; explain the review gate and show a useful next step.
- Do not imply that a draft is submitted, priced finally, or ready to process.

## Public discovery and order detail

The public homepage pairs a concise platform statement with a small operational sequence and direct paths into review-approved information. The page should feel composed in the first viewport without a billboard-sized headline or a vacant lower fold. `/services` and `/plans` use the same visual tokens and communicate review status when the approved catalogue is empty. Order details reuse the ledger-like grid: compact order facts, clearly separated documents and questions, and an append-only vertical timeline. Private-file controls remain quiet and appear only when the API confirms the actor, order state, and approval gates allow the action.

The `/status` customer view is a calm, read-only surface with a compact reference/status summary, chronological progress list, and separate shared-file panel. A language selector supports English and Hindi without changing the link token or exposing it in browser history. Keep the generic unavailable state visually identical for expired, revoked, invalid, or owner-gated links. Partner link controls live within the relevant order detail panel; sharing choices are explicit and one-time link/revoke states are clearly announced.

Order refund is a compact, permission-gated subsection of admin order detail. Keep the completed order visible behind a plain inline confirmation that explains the credit note and wallet reversal, then keep the recorded result visible alongside the refunded status. Partner customer billing-address and state fields are optional metadata for invoice preparation; never prefill plausible business or tax details.

The order notification inbox presents unread state, short order updates and one clear route back to the authorized order. Keep it private to the signed-in Actor and localize it in English and Hindi. Admin notification templates are edited in a calm stack of per-event cards; delivery gates are stated plainly and the email enable checkbox never bypasses server-side settings or the global default-off flag.

The partner customer workspace uses a responsive editor/list that collapses into one column on phones. Customer detail keeps notes, multiple business/GSTIN profiles, and compact service history together. CSV import uses a preview with row/field errors and an explicit apply action; export remains a secondary action. Never display PAN, and never put customer values in import errors or audit summaries.

## Partner leads

The lead pipeline uses five clear stage lanes with counts, compact prospect cards, and persistent search/stage filters. Creation and ownership/follow-up fields stay grouped in one responsive panel; the activity timeline opens as a focused detail panel. Staff options are restricted to active memberships for the signed-in partner. Managers can convert a prospect into one linked customer; the action confirms success in place and disappears once conversion is complete. English and Hindi labels are switchable for this screen; preserve wrapping and a single-column mobile layout rather than shrinking text or forcing page-level horizontal scroll.

## Partner commissions

The commission workspace is a monthly read-only statement, not a payout action. Group monthly credit/reversal/net totals above per-order ledger movements; make reversal entries visibly negative and retain order references. Distributor and master-distributor users may see a second, clearly labelled read-only panel for descendant override scope. Keep bank/tax identity and internal ledger or rule IDs out of the interface. While OA-04 or the server feature gate is closed, show the accountant-approval empty state with no amount rows or download action. At phone widths, period controls and totals stack; order references wrap safely. English/Hindi labels must wrap without widening the page, and focus follows language, month, view, download, then statement content.

The payout request screen is distinct from commission statements. It opens with a plain approval-required message and hides balances/history when the API is locked. When enabled by reviewed policy it presents available commission funds, a single amount field, and request history; it never exposes bank/PAN details or suggests that funds have been transferred. Keep the principal action clear, place the privacy/transfer explanation directly above it, and stack the form at phone widths.

## Partner reminders

The reminders workspace pairs a short customer/date/note form with a seven-day due list. Use local-date controls in Asia/Kolkata, show completion as text, and keep customer identity in the partner-only calendar. In-app notification copy stays generic and links back to reminders; customer reminder email is a separate default-off capability. Keep the calendar cards stacked at phone widths and allow Hindi text to wrap without hiding the completion action.

## CRM overview and recurrence settings

The partner overview combines a compact five-stage funnel with a current-week due summary and links to the corresponding CRM workspaces. Counts stay visually secondary to next actions and are never represented as real demand when the database is empty. The admin recurrence screen is a configuration/review surface, not a catalogue publisher: show the global closed gate before settings, identify unreviewed services clearly, and keep sample cadence dates labelled as previews. Continue using the shared navy/teal palette, restrained cards and clear keyboard focus; do not imply that a draft is submitted or a real recurrence policy is approved.
