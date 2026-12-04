# UI design system

The product uses a quiet operations-console visual language rooted in the existing navy/teal identity. `DESIGN.md` records the visual rationale; `apps/web/src/styles.css` owns the CSS tokens; `apps/web/src/components/ui.tsx` and `ui.css` are the shared runtime component owners. Pages must consume those tokens rather than defining independent palettes.

## Tokens

| Token     | CSS variable        | Value     | Purpose                |
| --------- | ------------------- | --------- | ---------------------- |
| Ink       | `--crm-ink`         | `#17324B` | Main text              |
| Teal      | `--crm-teal`        | `#17644F` | Primary partner action |
| Teal dark | `--crm-teal-strong` | `#104C3C` | Hover/pressed          |
| Canvas    | `--crm-canvas`      | `#F4F7F7` | App background         |
| Surface   | `--crm-surface`     | `#FFFFFF` | Cards                  |
| Line      | `--crm-line`        | `#D9E4E3` | Borders                |
| Muted     | `--crm-muted`       | `#59716F` | Secondary content      |
| Saffron   | `--crm-review`      | `#9A5A12` | Pending/review         |
| Danger    | `--crm-danger`      | `#A32F37` | Error                  |

Type uses the system sans stack. Spacing uses a 4px base. Controls use 10px corners and cards 16px. Focus indicators use a 3px high-contrast outline. Reduced motion is respected.

## Shared components

`components/ui.tsx` owns `Button`, `Input`, `Select`, `Card`, `Table`, `Badge`, `Modal`, `Tabs`, `Stepper`, `Toast`, `EmptyState`, `Skeleton`, and `FormField`. Keep controls semantic and forward native attributes. Use `FormField` to associate labels, errors, and help text. `Modal` must use a labelled dialog and restore focus; `Tabs` must use tab roles and keyboard navigation. Page-specific components may compose these primitives but should not restyle them locally.

## Usage

- Use primary buttons for one main action per section and quiet buttons for navigation or secondary actions.
- Keep money in integer paise in code and format only at display time with `Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' })`.
- Use status badges with text and color, never color alone.
- Use `EmptyState` for intentional absence and include a next step. Use `Skeleton` only where content shape is known.
- Native `<select>` remains the canonical select; do not replace it with an inaccessible custom popup.
- Tables scroll inside a bounded container, have sticky headers, and switch to labelled cards on small screens.
- Admin queue rows use compact, labelled cards at all widths; status is conveyed by text and color. Assignment controls remain visible and keyboard operable. Query-paused SLA timing has a text label. Customer deactivation and catalogue archive require an inline confirmation step.
- Partner navigation marks the current route with `aria-current="page"`, keeps each link a visible keyboard target, and wraps within the content grid at mobile/tablet widths without horizontal scrolling.
- Customer detail keeps notes, multiple business/GSTIN records, and a bounded service-history list in one labelled panel. CSV preview uses a quiet bordered surface with row/field/error-code labels and an explicit import action; keep the file picker keyboard accessible and export visually secondary.
- Public discovery uses a bounded editorial grid with one clear primary action and intentional review-state empty panels; never fill unavailable plan/service space with invented records.
- Order detail uses a two-column panel grid that collapses on narrow screens, a stable vertical timeline, and metadata-only document rows. Use shared buttons/empty states; omit event detail payloads, actor IDs, file names, and object keys. Offer file controls only when the API reports an approved action.
- Order queue status filters map to the API's canonical `submitted`, `assigned`, `in_process`, `query`, `completed`, `rejected`, and `cancelled` states; keep the user labels plain and distinct from internal enum spelling. Processing, uploads and signed downloads remain behind explicit OA-03/OA-06/OA-08 gates.
- Catalogue release apply stays disabled until the administrator reviews and acknowledges the preview. Bind that confirmation to the displayed release/base hashes; if the catalogue head or files have changed, show the safe 409 response and require a fresh preview before enabling apply again.
- Catalogue owner-review reporting uses the same service cards and review badges as draft management. Show the missing approved value categories without exposing money or personal information; a missing deliverables checklist has a visible review message. At mobile widths, review rows stack status and reasons beneath the service identity, with the count announced as output text.
- Customer status links reuse the two-column panel grid and shared button/focus tokens. The public read-only view uses a safe reference/status pair, vertical timeline, and separate opt-in shared-output list; collapse to one column at tablet/mobile widths. Keep token-bearing URL fragments out of visible page copy after capture and preserve generic unavailable state behavior. English/Hindi strings wrap naturally.
- Completed-order refund controls stay inside the existing order-detail panel grid. Use the shared danger button and an inline confirmation group with plain language, no modal or hidden destructive menu. Let the actions wrap or stack at narrow widths, keep cancel before confirm in focus order, and retain a success message after the order transitions to refunded. Optional invoice address/state fields reuse the customer form's normal label and width tokens; their longer labels must wrap without widening the page.
- Notification inbox items use the standard card and status treatments, with a restrained unread rail and a visible read action. Template editing groups each order event into a labelled card with bounded fields, clear save feedback, and a separate email enable control. Both surfaces collapse to one column on narrow screens; translated text wraps without overflow.
- Form-builder field cards use a visible focus-within ring; adjacent add-field/section actions wrap alongside their heading instead of crowding it. Keep the live preview sticky only when there is room, then return it to normal flow below 760px.
- Application detail groups personal facts, private document controls, and review actions into separate cards. Document rows keep status text and action separated with wrapping labels; headings are divided from the details without relying on color alone.
- Partner navigation uses the active route indicator as well as link text, with a high-contrast focus ring and pill targets that wrap at small widths. Keep permission filtering intact when adding navigation items.
- Admin order cards gain subtle hover and focus-within emphasis while preserving status text, compact facts, and the assignment gate. Responsive tests cover queue empty and populated states at all four supported viewport widths.
- Partner leads reuse the shared ink/teal palette, control height, focus ring, quiet/primary button tones, and card border/radius. The pipeline uses five stage lanes on wide screens and stacked lanes on small screens; filters stay above the board, count badges are text-backed, and the activity panel remains in reading order. Avoid separate card/button styling that weakens the shared primitive contracts.
- Partner reminders use the shared card, input, primary/secondary button, and focus tokens. The seven-day date strip wraps, marks its selected day with `aria-pressed`, and never relies on color alone. Due cards stack customer, note, status and completion action at narrow widths; generic notification copy excludes customer/reminder details.
- The partner CRM overview reuses shared metric, card, status, and focus treatments. Keep funnel and due-this-week values compact, text-backed, and partner-scoped; include retry and empty states without substituting synthetic production values.
- Admin recurrence settings reuse the catalogue service/review card language, shared field spacing, and checkbox treatment. Place the default-closed gate notice before the form and keep cadence previews secondary. Require confirmation before marking settings approved; show that real services remain unavailable until OA-03 decisions are recorded and the runtime flag remains off. Both screens must wrap English/Hindi copy without horizontal overflow at supported widths.
- Admin commission drafts reuse the shared two-column card grid, warm review banner, inactive status badge, and focus ring. Keep the sample preview visibly non-payable and separate from saved drafts; stack the form and preview at tablet widths, and collapse saved-rule metadata into a single column on phones. English/Hindi labels must wrap without widening the page.
- Partner commission statements reuse the shared period control, three-column total cards, ledger row dividers, tabular currency figures, and visible focus ring. Stack period controls, totals, and row metadata on phones; keep descendant overrides in a separate read-only card for distributor tiers. OA-04 closed state hides amounts and PDF action; English/Hindi copy must wrap within the shared page gutter.
- Partner payout requests reuse the shared summary/card/form/toast patterns. Keep the OA-04 locked state before any financial summary. When permitted, show available balance, one amount control and request history; never render PAN/bank details or a transfer action. Stack controls and metadata at phone widths; preserve visible focus and English/Hindi wrapping.

Support tickets use the shared card, field and button primitives. The queue and conversation stack on smaller screens, while approval-closed screens use the shared empty state. A status filter and labeled message and attachment fields keep navigation and reply actions distinct.
