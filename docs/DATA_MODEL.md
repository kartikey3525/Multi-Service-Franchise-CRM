# Data model

The collections below follow annex Section 8. Every document carries `_id` (ObjectId), `createdAt`, and `updatedAt`; code uses camelCase. Money fields are integer paise and end in `Paise`. Sensitive `_enc` fields use the field-encryption key. Embedded/unbounded collection guidance, append-only DB roles, transactions, validators, atomic gapless counters, and scoped-query rules are retained. Terminology has been normalized for extraction artifacts; MongoDB/ Mongoose is binding per `docs/ARCHITECTURE.md`.

8. Data model
   Each row below is a Mongoose collection. Every document also has
   _
   id (ObjectId),
   createdAt and updatedAt, left out below . Money fields end in
   _paise and hold integer
   paise. Fields ending in
   _
   enc are encrypted with FIELD
   ENCRYPTION
   KEY. A reference to
   _
   _
   another collection is an ObjectId field;
   "jsonb" in the listings means a nested object.
   Codex writes camelCase field names in code (for example balancePaise ) and turns this
   section into Mongoose models and migrate-mongo scripts in the milestone named in
   each heading.
   Embedded, not separate: invoice
   lines live inside invoices.lines;
   _
   role
   _permissions inside roles.permissions ; user
   _
   roles is users.roleIds;
   service
   _
   documents inside services.documents; payout
   items inside
   _

payout
batches.items; order
_
_queries inside orders.queries. Always separate
because they grow without limit: ledger
_
entries, audit
_
log, order
_
events ,
ticket
_
messages, lead
activities.
_
8.1 Identity and audit (M1)
T able Key columns Rules
users email (unique), password
_
hash,
name, mobile, kind ( admin or
partner), status,
totp_
secret
_
enc, totp_
enabled,
f ailed
_
logins, locked
_
until,
last
_
login
at
_
Lock after repeated f ailures; admin
and partner users are separate
kinds with separate login
endpoints
M2-07 adds `authVersion` (nonnegative integer, default 0); each session captures the version and Actor resolution rejects stale versions so administrative factor resets revoke existing sessions.
roles key , name, kind Seeded: super
admin,
_
kyc
reviewer, finance,
_
processor, support,
content
_
manager, sales,
master
distributor,
_
distributor, retailer,
partner
staff
_
role
_permissions role
_
id, permission
_
key Permission keys come from
packages/shared
user
roles user
_
_
id, role
_
id A user may hold several admin
sub-roles
audit
_
log actor
user
_
_
id, action, entity ,
entity_
id, before (jsonb), after
(jsonb), ip, user
_
agent
Append-only; a database trigger
blocks update and delete
8.2 Partners and KYC (M2)
T able Key columns Rules
applications applicant
_
name, email, mobile,
business
_
name, city , state, pin,
plan
_
id, status ( submitted,
needs
_
info, approved, rejected),
reviewer
_
id, decision
_
reason,
partner
id
_
Email verified before it enters
the queue

T able Key columns Rules
partners code (unique, readable), parent
_
id,
path (materialised path), tier , plan
_
id,
status ( pending_payment, active,
suspended, closed),
business
_
name, legal
_
type, pan
_
enc,
gstin, address, pin, state, territory_
id,
bank
account
_
enc, bank
_
_
ifsc,
activated
at
_
partner
_
users partner
_
id, user
_
id, role ( owner or
staff), staff
_permissions (jsonb)
kyc
documents owner
_
_
type, owner
_
id, doc
_
file
_
key , status, verified
_
by ,
verified
_
at, expires
at
_
type,
territories name, state, pin
_prefixes (array),
exclusive (bool)
partner
_
seats plan
owner
_
_partner
_
id,
assigned
_partner
_
id, status
path tier
is used for every downline
query; parent must be a higher
Staff permissions can only be a
subset of the owner's
Files stored in the kyc bucket;
never public
Used for the availability check
on apply
Count may not exceed the
plan's id
_quota

M2-05 invitation seats have status `invited`, `application_pending`, `assigned`, or `expired`; they record invite email, a SHA-256 token hash, idempotency key hash, expiry, and the finite quota snapshot used for reservation. `partners.seatsReserved` is incremented under a conditional transactional update so concurrent invitations cannot exceed the approved `plans.idQuota`. A pending invitation seat reserves quota; approval assigns the seat to the new partner without releasing the reservation. Missing or unapproved plan quota blocks invitations.

M2-06 partner KYC records use `ownerType: partner`, the owning partner's ObjectId, a private storage key, optional document type, upload/verification status, optional UTC expiry, and optional `expiryReminderQueuedAt`. The worker uses a MongoDB transaction to set the reminder marker and enqueue a generic email together. Only uploaded partner documents expiring within 30 days are eligible, and a document expiry receives one reminder.

M2-08 encrypts `panEnc` and `bankAccountEnc` with AES-256-GCM and returns masked values from authorized repository reads. `bankIfsc` remains the schema's non-`_enc` field and is masked in secure-detail responses.

8.3 Plans and billing (M3)
T able Key columns Rules
plans key , name, tier , price
min
_
_paise,
price
max
_
_paise, id
_quota (null
means unlimited), gst
rate
_
_
bp,
features (jsonb), active
invoices number (unique per financial
year), kind ( plan, order,
credit
_
note), partner
_
id,
order
_
id, subtotal
_paise,
tax
_paise, total
_paise, status
( draft, issued, paid, void),
pdf
_
key , issued
at
_
invoice
lines invoice
_
_
id, description, quantity ,
unit
_paise, gst
rate
_
_
bp
Price on an invoice must f all
inside the band
Issued invoices cannot be
edited; corrections use a credit
note
T otals must equal the sum of
lines

T able Key columns Rules
payments invoice
_
id, amount
_paise, method,
reference, proof
file
_
_
key ,
recorded
_
by , paid
at
_
Unique on reference per
method
number
_
sequences key , financial
_year , next
_
value Locked row increment inside
the issuing transaction

M3-01 materializes these collections as Mongoose models with integer-paise amount fields and GST basis points. Invoices have a unique `(financialYear, invoiceNumber)` key; `financialYear` is UTC April–March (`YYYY-YY`). The sequence document's `lastNumber` is incremented in the same transaction that inserts the numbered invoice, so a rolled-back invoice does not consume a committed number. Payment reference uniqueness is `(reference, method)` as defined above.

M3-02 placeholder plans are seeded with zero price bounds, `idQuota: null`, `active: false`, and `needsReview: true`. Only active, reviewed plans are returned publicly or considered by the invitation quota adapter.

M3-03 stores the applicant's selected `planId`, `quotedPricePaise`, `quoteSetBy`, `quoteSetAt`, and a SHA-256 hash of the idempotency key on the application. A quote is accepted only for a verified application in a reviewable status and an unarchived draft plan (`active: false`, `needsReview: true`), and its integer-paise price must be within the plan's inclusive band. The first quote is immutable for that application; an identical retry replays the saved response, while a different key or body conflicts. The raw idempotency key is not stored. Quotes remain review-required and do not issue invoices or authorize purchase/activation while OA-02 is open. These additive optional fields require no collection migration or index.

M3-04 draft invoices have no financial year or invoice number. Draft lines store integer-paise quantities/prices and GST basis points; totals are computed without floating point. A draft becomes issued only when the invoice settings provider finds reviewed `invoice_company` and `plan_terms` settings. It snapshots both parties, calculates per-line GST, and atomically increments the FY sequence, writes the line tax split, and changes the invoice to issued. Same-state parties get CGST/SGST (an odd paisa is assigned to SGST); different states get IGST. The PDF renderer consumes the saved party snapshots and tax totals and returns a private byte buffer. M3-07 adds partner-Actor-scoped invoice list/PDF endpoints; only issued/paid invoices are available, and the PDF is generated on demand with private/no-store headers. A credit-note draft links to one issued/paid invoice and copies its lines; the unique origin index prevents duplicate drafts. Corrections do not edit issued invoices. While OA-01/OA-02 remain open, the settings provider returns no approved configuration and issuance fails before sequence allocation. Migration 11 makes the invoice number index partial so unnumbered drafts can coexist, and adds the unique credit-note origin index.

M3-05 records manual plan-invoice payments only for an assigned admin Actor whose resolved roles include `invoices.manage`, and only while the same approved company/plan settings gate used for issuance is satisfied. Payment proof metadata stores the invoice, uploader, opaque private object key, content type, size, and upload state in `payment_proofs`; file links are short-lived and finance-permission checked. A payment request stores only SHA-256 hashes of its idempotency key and canonical payload. In one MongoDB transaction, an uploaded proof is attached, one exact-total payment is inserted, and an issued plan invoice changes to paid. Duplicate `(reference, method)` remains rejected by the existing unique index; exact retries replay, and changed payloads conflict. Migration 12 adds proof indexes and the actor/idempotency index. Payment services remain unmounted: OA-01/OA-02/OA-06 block live payment operations and finance staffing.

8.4 Wallet and ledger (M4)
T able Key columns Rules
wallets partner
_
id (unique), balance
_paise, held
_paise, low
_balance
_threshold
_paise (optional)
ledger
entries wallet
_
_
id, seq, type ( topup, hold,
hold
_
release, order
_
debit,
commission, commission
reversal,
_
refund, adjustment, payout),
amount
_paise (signed),
balance
after
_
*paise, ref
_
type, ref
_
id,
idempotency*
key (unique), memo,
created
_
by
topup_
requests partner
_
id, amount
_paise, paid
_
on,
reference, proof
file
_
_
key , status
( pending, approved, rejected),
reviewed
_
by , reason, ledger
_
entry_
id
Cached; a nightly job proves it
equals the sum of entries and
alerts if not. An absent threshold
keeps low-balance alerts inactive;
configured values are safe integer
paise and compare to available
balance (balance less held).
Append-only by database
trigger; corrections are new
reversing entries; seq is
gapless per wallet
Unique on reference; approval
and ledger posting in one
transaction
M4-01 stores currency as fixed `INR`; wallet and ledger balances are integer paise. `lastLedgerSequence` and `balancePaise` are cached wallet state updated only with the corresponding ledger insert in one transaction. Idempotency keys and canonical payloads are stored as SHA-256 hashes. The runtime MongoDB principal has `find`/`insert` only on `ledger_entries` and cannot update or remove entries; migration/admin identities retain schema privileges. This collection-level database grant is the MongoDB equivalent of the annex's SQL trigger requirement. Reconciliation sums ledger amounts and checks count/min/max sequence against the wallet cache.

M4-02 adds signed integer `heldDeltaPaise` to every entry (legacy entries are migrated to zero). Holds have zero `amountPaise` and positive `heldDeltaPaise`; releases have zero amount and negative held delta; converting a hold creates a negative `order_debit` and matching negative held delta. Available balance is `balancePaise - heldPaise`. Hold/release/convert update cached balance, held amount, and sequence atomically with the append-only entry. A release or conversion cannot exceed the remaining held total for its wallet/reference. Reconciliation independently sums `amountPaise` and `heldDeltaPaise` and flags either cache mismatch or held funds exceeding balance.

M4-03 `topup_requests` stores partner, positive integer-paise amount, UTC `paidOn`, globally unique reference, private opaque proof key and metadata, proof upload state, request status, and later review fields. Partner list/complete queries use `scopeToActor`; the key is excluded from responses. A request is reviewable only after object existence confirms the upload. Submission does not create a wallet credit or ledger entry; approval and finance notifications belong to M4-04. Migration 16 creates the collection and unique reference/partner/queue indexes.

M4-04 finance review requires both `wallet.approve` and the active finance user's reviewed OA-06 assignment; the default assignment gate is disabled. Only uploaded pending requests with existing private proofs appear in the queue. Approval sets request status/reviewer/ledger link, posts the unique request-bound credit through the append-only ledger, and inserts one generic outbox notification in the same Mongo transaction. Rejection requires a non-empty reason and atomically records the decision/outbox row without a ledger entry. Exact decision retries replay; conflicting decisions fail. Audit append is in the separate audit database after transaction commit and retains the documented split-commit limitation. Migration 17 adds generic approved/rejected templates.

M4-08 adds one `wallet_reconciliation_alerts` record per wallet with cached and ledger balance/held/sequence evidence, `open`/`resolved` status, and detection/resolution timestamps. Migration 18 creates the collection and indexes. The runtime application role may find/insert/update alerts but still cannot update/remove ledger entries. The scheduled worker reuses the repository reconciliation result; the admin ledger explorer returns open alerts as a generic in-app notification.

M3-06 adds unique `partner_activations` rows by invoice and partner as transaction idempotency markers. Activation seeds `partner_seats` as `available` rows with `(activationId, quotaSlot)` uniqueness and the reviewed plan quota snapshot; invitation claims an available row transactionally. A paid plan invoice activation creates the partner user/membership, seat inventory, empty wallet through the ledger repository, partner active state, and two generic outbox rows atomically. The worker gate requires approved company/plan settings, approved finance assignment to an active finance-role admin, and an explicit approved activation setting. All live owner-action settings are absent; only test fixtures inject an enabled gate.

8.5 Catalogue (M5)
T able Key columns Rules
service
_
categories key , name, sort
_
order , active
services category_
id, key , name,
description, price
_paise,
gst
rate
_
_
bp, tat
_
hours, active,
allowed
_plan
_
ids (array), form
_
id
Price changes never alter
existing orders; an order
stores its own price

T able Key columns Rules
service
forms service
_
_
id, version, schema
(jsonb), published
Schema holds sections, fields,
types, validation, conditional
rules; published versions are
immutable
Drives the upload checklist
service
documents service
_
_
id, doc
_
type, required,
help_
text
M6-01 adds append-only `catalogue_releases` rows with a unique SHA-256 `contentHash`, a `parentHash`, category/service keys, and added/changed/removed diff keys. A unique index on `parentHash` serializes distinct releases into a single chain (initial predecessor `ROOT`) so concurrent releases cannot both commit from the same base. The forward migration backfills that chain for existing history. The runtime app role has only `find` and `insert` privileges for this collection; Mongo is the enforcement boundary. Admin apply must match both preview hashes and then repeats the base check within its transaction.

8.6 Customers and orders (M5)
T able Key columns Rules
customers partner
_
id, name, mobile, email,
business
_
name, gstin, pan
_
enc,
notes, status
orders number , partner
_
id, customer
_
id,
service
_
id, form
_
version,
form
_
data (jsonb), status,
price
_paise, gst
_paise,
customer
fee
_
_paise, hold
_
entry_
id,
assigned
_
to, sla
due
_
at,
sla
_paused
total
_
submitted
_
_
sec,
_
at, completed
_
at
order
events order
_
_
id, type, from
_
status,
to
_
status, actor
user
_
_
id, message,
created
at
_
order
documents order
_
doc
_
id, kind ( input or output),
_
type, file
_
key , version,
uploaded
_
by
order
_queries order
_
id, raised
_
by , reason, due
_
answered
_
at, answer
at,
order
status
links order
_
_
_
revoked
id, token
at

M5-01 introduces these collections and their indexes; M5-02 adds admin category/service CRUD and M5-03 adds append-only admin form versions. M5-04 reads the shared Zod form schema in the web renderer and API response validator. Catalogue money remains integer paise and GST basis points. Service records include `active` and `needsReview`; unreviewed entries remain inactive, and OA-03 is required before any service can become orderable. `service_forms` contain validated section/field schemas, version, immutable publication state and timestamp; every edit or publish appends a new version. The shared Zod contract bounds sections/fields/options/rules, validates unique IDs and conditional references, and supports the specified field types. M5-05 customer routes use Actor-scoped partner reads/writes and advisory duplicate checks on normalized mobile/GSTIN; an explicit acknowledgement allows intentional duplicates. Customer PAN is encrypted and excluded from ordinary projections; customer data is omitted from audit snapshots. `order_events` are append-only and retain actor, status transition, and event time. Partner-owned customer/order indexes begin with `partnerId`; order monetary and form-version snapshots remain on the order so later catalogue edits cannot change an existing order.

M5-06 draft orders are keyed by a client UUID with a partial unique `(partnerId, clientDraftKey)` index. Draft creation and autosave only accept an active, reviewed partner with an active, reviewed plan; an active, reviewed service explicitly visible to that plan; an active category; its published form; and an active customer within the partner Actor scope. The saved amount and configured GST estimate are integer paise. Document metadata is attached to the draft; object keys are hidden from ordinary projections and DTOs. The private object key uses an opaque draft/document path, and completion checks both Actor ownership and object existence. Drafts have no hold, invoice or submission side effect. The current empty, unreviewed catalogue therefore yields an empty options list while OA-03 is open; there is no order-submission route in M5-06.

M5-07 adds a submission idempotency hash, approved terms-version snapshot, and `slaDueAt` from the approved turnaround hours to the order. `POST /orders/drafts/:draftKey/submit` requires `ORDER_SUBMISSION_ENABLED=true` and an approved `settings` record keyed `oa03_service_terms`; the flag defaults false and no approval record is seeded. The approval envelope identifies approver/time. Every service record must include sale eligibility, integer-paise price, GST basis points and explicit `inclusive`/`exclusive` tax treatment, turnaround hours, required document types, deliverables, cancellation policy, refund policy, sale terms, and terms version. Missing or malformed fields are not defaulted. Submission revalidates partner, plan, service, category, active customer, published form answers and completed private document metadata, and recomputes amount in integer paise from the approved tax treatment rather than the draft snapshot. A Mongo transaction writes the submitted status/number, ledger hold, and order event atomically; the unique partner/idempotency hash and ledger idempotency boundary protect retries. The feature gate and missing/unapproved settings return before business writes. Synthetic integration and browser tests cover success, balance rejection, validation, concurrency, rollback, permission, Actor scope, audit privacy and the closed localized state. OA-03 remains open, so no live order or hold can be enabled by default.

M5-08 embeds query state in `orders.queries[]` (`raisedBy`, reason, due/open/answer timestamps and answer text), consistent with the single-open-query invariant. The embedded representation keeps query and SLA pause state atomic with the order and avoids a separate query collection/transaction. `slaDueAt` starts at `submittedAt + approved turnaround`; while the latest query is unanswered, the queue derives the effective due time by adding its open duration. Query close advances the stored deadline and accumulates `slaPausedTotalSubmittedSec`. The admin queue filters by status, service, partner, and assignment; assignment users must be active admins granted `orders.process`. The unique settings cursor serializes round-robin assignment with the order assignment and append-only event in one transaction. Migration 23 adds queue/SLA indexes and a unique settings-key index. Real assignment requires both `ORDER_ASSIGNMENT_ENABLED=true` and approved `settings.oa06_order_assignments` with approver/time; absent gates return before writes. No SLA default, staff assignment, order processing, or wallet mutation is inferred from synthetic data.

M5-09 extends embedded order documents with an explicit `input`, `query_answer`, or `output` purpose; query answers reference uploaded private document IDs. Processor start/query/complete/reject, partner answer/cancel, output-document upload, and object-finalization actions require `ORDER_PROCESSING_ENABLED=true` plus approved `oa03_service_terms`, `oa06_order_assignments`, and `oa08_order_operations` settings envelopes. The flag defaults false. Every action rechecks Actor kind/scope, assignment ownership where applicable, status, terms version, and document purpose/status. State changes, order events, and release/debit ledger entries share a Mongo transaction. Reject and submitted-order cancel release the full reserved amount; draft cancel has no ledger effect; completion debits the full hold exactly once and requires an uploaded output document for every approved deliverable. The order files remain private and only short-lived signed PUT URLs are returned; raw keys and file names are excluded from audit snapshots and API responses. OA-03, OA-06, and OA-08 remain open, so live processing is unavailable.

M5-10 adds actor-authorized partner/admin order detail and a partner-scoped recent-order index. `GET /orders`, `GET /orders/:id`, and `GET /admin/orders/:id` use `orders.view`; partner reads are constrained by `scopeToActor`, and routes reject a mismatched Actor kind. Responses are `private, no-store` and expose only order references, state, amount, approved-safe query/document metadata, and an event timeline sorted by `(createdAt, _id)`. Event details and actor IDs, customer contact/form fields, file names, and storage keys never enter the DTO. Private download routes require `orders.view`, match the document ID inside the Actor-scoped order, require uploaded status and object existence, then return a 120-second signed GET URL. The upload capability indicator is null unless the M5-09 processing flag and OA-03/OA-06/OA-08 envelopes are approved and the Actor/order state allows a query-answer or output document. Upload/finalize writes still pass through the M5-09 repository checks. No owner approval is seeded; live read/download/upload operations that depend on approved terms remain fail-closed.

M5-11 stores one `customer_status_links` record per order: `orderId`, `partnerId`, `tokenHash`, selected `sharedOutputDocumentIds`, `createdBy`, `expiresAt`, optional `revokedAt`, and rotation `generation`. Unique order/hash indexes prevent duplicate records; a TTL index removes expired records asynchronously, while every public request enforces expiry synchronously. The token is generated from 32 cryptographic random bytes, shown once in a URL fragment, and persisted only as a SHA-256 hash. Rotation replaces the hash atomically and invalidates the previous token. Only uploaded `output` documents can be selected. Partner management requires `orders.status_link.manage` and an order constrained by `scopeToActor`. Public DTOs contain no customer/contact/form values, internal event details, actor IDs, document file names, or storage keys. A public download rechecks token, order, current approvals, share allowlist, object namespace, and object existence before issuing a 120-second private URL. While OA-03/OA-06/OA-08 remain open, the configuration flag defaults false and the three approval envelopes are required at every management/public access boundary. The token is sent to the API in POST bodies, not query strings; audit records contain neither token nor hash.

M6-06 adds `services.deliverables: string[]`, an ordered checklist with at most 50 unique, non-empty entries (500 characters each). The release importer stores it alongside inactive, review-required service drafts; a forward-only migration backfills legacy rows with an empty list. Activation requires the checklist to match the OA-03-approved service deliverables. No orderability path treats an absent checklist as an approval.

M6-07 `GET /admin/catalogue/review-report` derives review status from the service draft and a complete OA-03 settings envelope with valid approver/time. Price, turnaround, required-document-list, and deliverables fields are flagged when approval is absent, invalid, or mismatched. Rows are read-only and catalogue-only; incomplete rows are not orderable. This report does not alter the existing default-deny activation or order gates.

M5-12 makes a completed order's invoice a one-to-one relation through optional `invoices.orderId` and a partial unique index (`kind: "order"`, valid ObjectId `orderId`). Completion calls the existing M3 `InvoiceService` with the active Mongo transaction session, so the invoice draft, FY number allocation, tax snapshots, issued status, order completion/event, and hold-to-debit conversion commit or roll back together. The invoice uses the customer's partner-scoped billing address/state and approved service name/price/GST terms; missing billing fields, absent approved service terms, or any integer-paise mismatch blocks completion. Migration 25 adds the unique index without changing existing invoice records. Invoice issuance requires the existing OA-01 company and OA-02 plan settings plus `ORDER_INVOICES_ENABLED` (default false); completion additionally remains behind M5-09's OA-03/OA-06/OA-08 operation gate.

Admin `POST /admin/orders/:id/refund` requires `orders.refund`, an admin Actor and the reviewed finance assignment. Only a completed order with its one issued invoice can be refunded. The action accepts no amount or reason: it uses the full order total only when the explicitly approved OA-03 service terms contain `completedOrderRefund: "full_order"` for the same terms version. In one transaction it locks the order as refunded, creates and issues the one credit note linked to the original invoice through the M3 service, appends one idempotent positive `refund` ledger row, and writes the order event. Issued invoice/credit-note snapshots remain immutable; a later correction uses the established credit-note linkage rather than editing. `ORDER_REFUNDS_ENABLED` defaults false and the action also requires OA-01/OA-02 invoice settings and OA-03/OA-06/OA-08 envelopes. Synthetic fixtures can exercise the enabled path, but no real issue/refund is possible while the owner approvals and runtime flags remain closed.
_
hash, expires
_
at,
_
Duplicate warning on mobile
or GSTIN within a partner
Status changes only through
the order service
Append-only
Virus-scan status column
reserved for Phase B
One open query at a time
per order
T oken shown once; only its
hash is stored

8.7 CRM and tools (M7, M10)
T able Key columns Rules
leads partner
_
id, source, name, mobile,
email, service
_
id, stage ( new,
contacted, qualified, won,
lost), owner
user
_
_
id,
next
_
followup_
at, notes,
customer
id
Converting a lead creates a
customer
_
lead
activities lead
_
_
id, type, note, at, by_
user
_
id Call, visit, message, note
reminders partner
_
id, customer
_
id, kind,
due
_
on, message, done
at
_
W orker sends in-app and email
reminders
lead
_pages partner
_
id, slug (unique), title, intro,
fields (jsonb), active
Public form posts create leads
tool
_
invoices partner
_
id, number , client (jsonb),
lines (jsonb), totals, pdf
_
key
P artner's own invoices;
separate number series
8.8 Commissions and payouts (M8)
T able Key columns Rules
commission
_
rules scope, service
_
id, category_
id,
plan
_
id, tier , type ( flat or percent),
value, upline
_
level, priority , active,
valid
from, valid
to
_
_
commission
entries order
_
_
id, partner
_
id, rule
_
id, level,
amount
_paise, status ( earned,
reversed, paid), ledger
_
entry_
id
payout
_
requests partner
_
id, amount
_paise, status
( requested, batched, paid,
rejected)
payout
_
batches status, exported
_
at, paid
_
at,
bank
_
reference, total
_paise
payout
items batch
_
_
id, payout
_
request
_
tds
_paise, net
_paise
id,
Most specific rule wins
One per partner in the
chain per order
Minimum from settings

M8-01 implements the §8.8 storage foundation with Mongoose collections `commission_rules`, `commission_entries`, `payout_requests`, `payout_batches`, and `payout_items`, plus migration 36. Rules store scope selectors, flat/percent type, integer `value`, upline level, priority, activation, and validity dates. Flat values are integer paise; percentage values are integer basis points. Entries store order/partner/rule/level, integer-paise amount, earned/reversed/paid status, and optional original and reversal ledger-entry references; `(orderId, partnerId, level)` and non-null reversal ledger references are unique. Payout requests store partner, positive integer-paise amount and requested/batched/paid/rejected status. Batch/item records store batch state, timestamps, bank reference, total, linked request, integer-paise TDS and net. Unique payout-request linkage prevents the same request being placed into multiple batches. Migration 36 creates collections/indexes and grants `crmApplication` find/insert/update/createIndex on these five collections without delete; migration 37 adds the sparse unique commission-reversal ledger reference index. No rules, rates, requests, batches, bank details, minimums or tax settings are seeded.

M8-04 runs completion credits and refund reversals in the existing order transactions. It requires an explicit approved OA-04 setting, non-empty active rule ID allowlist, and `COMMISSIONS_ENABLED` (default false) in addition to the order-operation gates. Commissionable base is accepted only as the explicitly approved service-price-exclusive-of-tax key; this value is a required approval envelope field, not a default business policy. Flat amounts use integer paise, percentages use BigInt basis-point math with fractional paise floored. The completed order partner maps to level 0 and each parent to the next level. Refunds append negative reversal ledger entries and link them immutably to earned records; a paid record blocks refund. All rule, partner, entry, and wallet reads/writes occur through the repository within the transaction. Tests use only synthetic values; real commission operations remain closed while OA-04 and the applicable order owner actions are open.

M8-05 partner statements do not add a collection. Repository queries begin with the partner ID carried by the authenticated Actor; the root path is then used to enumerate only active, reviewed descendants. Per-order statement rows are sourced from that root's commission/commission-reversal ledger and joined to orders whose partner is in that derived hierarchy. Downline override rows include only descendant level-zero entries and are available only to distributor/master-distributor roots. The response DTO contains order number/status, level, integer-paise movement, entry status, ledger type and posting date, plus minimal descendant partner code/tier and rule scope for the override view. It omits customer identity, banking/tax fields, rule IDs, ledger IDs and object keys. M8-05 adds no model or migration; `COMMISSIONS_ENABLED` and the valid OA-04 settings envelope remain mandatory. JSON and PDF responses are private/no-store; PDF is rendered from the same safe DTO.

M8-06 adds optional hidden `idempotencyKeyHash` and `payloadHash` fields to payout requests. Migration 38 creates a unique partial `(partnerId,idempotencyKeyHash)` index and grants the app only the read/update permissions needed for Actor-root validation and a partner serialization counter. `Partner.payoutRequestVersion` is a nonnegative integer concurrency token; incrementing it does not reserve funds. Request balances are read from posted commission/reversal/payout ledger entries and capped by wallet balance less holds; pending requests reduce requestable funds but do not mutate the ledger or wallet. M8-08 stores unapproved draft payout values in the settings collection only; approved OA-04 settings remain a separate envelope. M8-07 does not add a batch collection: it uses the M8-01 batch/item records. A Mongo transaction moves requested requests to batched, snapshots integer gross/TDS/net paise into the batch/item records, and validates each partner aggregate against available commission balance and the approved minimum. Export rechecks approved TDS values and bank details, then changes draft to exported. Mark-paid rechecks the approval envelope and TDS snapshot, appends one idempotent negative gross payout ledger entry per request, transitions requests/batch, and upserts a generic notification outbox record in one transaction. Migration 39 seeds only a disabled `payout_paid` template. `PAYOUT_BATCHES_ENABLED` and `COMMISSIONS_ENABLED` default false; an active TOTP-enabled assigned finance admin and approved OA-04 commission/payout envelopes are required at each action. The batch UI requires export before it enables mark-paid; database state is authoritative. Audit writes occur in a separate database after the transaction and are therefore not atomic with it. No real policy values or transfers are seeded or enabled.

8.9 Support, content, notifications, settings (M9)
T able Key columns Rules
tickets number , partner
_
id, order
_
id,
category , subject, status, priority ,
assigned
to, sla
due
at
_
_
_
ticket
_
messages ticket
_
id, author
user
_
_
attachments (jsonb)
id, body ,
content
items kind ( lesson, kit,
_
announcement), title, body ,
file
_
key , audience, published
_
at
lesson
_progress user
_
id, content
_
id, status, score
notifications user
_
id, kind, title, body , link,
read
at
_
email
_
templates key , subject, body email
_
outbox to, template
_
key , data (jsonb),
status, attempts, sent
_
at,
last
error
_
settings key , value (jsonb) In-app bell
Editable in settings
W orker retries with back-off
Company and GST details, bank
details for payments, invoice
prefix, SLA def aults, minimum
payout, TDS percent and
threshold
M9-01 uses `tickets`, `ticket_messages` and `support_notifications`. Ticket scope is stored as a partner ID string and intersected with the Actor scope. Message attachments embed upload metadata and private object keys. Ticket creation, messages and their recipient events commit together, with scoped hashed request keys and unique notice keys. Migration 40 grants collection-specific access and seeds a disabled generic email template. SLA dates are persisted in UTC. No support policy is seeded.

8.10 Database rules that must hold
Indexes on partnerId, partners.path, orders.status, orders.assignedTo , and a
unique index on ledger
_
entries(walletId, seq); unique indexes for every field
marked unique above.
Immutable collections: ledger
_
entries, audit
_
log and order
events are written
_
through a database role that has only insert and find rights on them, and full read-
write on the rest. Corrections are new reversing documents.
Transactions: MongoDB runs as a replica set; every wallet, ledger , invoice-number ,
order-submit, order-complete and commission change happens inside one
transaction.
Validation: a JSON-schema validator on ledger
entries, wallets, invoices,
_
orders and partners, in addition to Mongoose and Zod.

Gapless counters: number
_
sequences and ledger seq use an atomic
findOneAndUpdate increment inside the same transaction as the document that uses
the number .
Scoping instead of row-level security: MongoDB has no row-level security , so
isolation depends on repository scoping and its tests; a nightly integrity job also
reports orphan references and wallets whose cached balance differs from the ledger
sum.

M5-13 adds `order_notifications`, with one notification per active partner owner/current assigned processor and order event. A unique `(userId,eventId)` index makes retries idempotent; each row stores only order ID/reference, status, event key, and rendered template copy. Inbox reads and read markers use `scopeToActor` and the recipient user ID; response DTOs contain no customer data, event details, file metadata, or secrets. Submission, assignment, lifecycle and refund repositories append the notification in the same Mongo transaction as their order event, so failed mutations do not leave notifications. The nine `order_*` records in `email_templates` contain editable email and in-app copy. Email templates start disabled. External email enqueue additionally requires `ORDER_EMAIL_NOTIFICATIONS_ENABLED=true` and approved OA-03/OA-06/OA-08 envelopes; the flag defaults false and no customer email is sent. Migration 26 creates notification indexes, seeds non-enabled generic templates, and grants the runtime role only required notification collection operations.

M6-01 reads a category and service drafts from YAML files under `ops/catalogue/`. The entire file set is parsed and validated before database writes; schema errors identify file, line, field and validation issue, strict schemas reject unknown fields, and duplicate category/service keys across files fail closed. `make catalogue` defaults to dry-run; only `make catalogue MODE=apply` writes. Apply upserts stable category/service/document keys and changed forms as unpublished immutable versions within one Mongo transaction spanning the complete file set. Optional stable `allowedPlanKeys` resolve to existing plan IDs; they configure visibility only and never activate a service. Services removed from the prior release are retained as archived, inactive, review-required records with plan visibility cleared; categories removed from the release are included in the diff and disabled only when no non-archived service uses them. The canonical normalized release is identified by SHA-256 in `catalogue_releases`; a unique hash index makes replay a no-op. Release history stores category/service keys and added/changed/removed arrays; its application Mongo role has only find/insert privileges, tested against update/delete attempts. The preview's base release hash is checked again in the apply transaction; a concurrent newer release returns conflict and performs no writes. Document checklist records gain optional `archivedAt`; entries omitted from a later file set are soft-archived and reintroduced entries are unarchived. Integer-paise price and GST basis points are bounded so computed totals remain safe integers. All imported services remain inactive and `needsReview: true`; forms stay unpublished and cannot be used to make services orderable. Admin release preview reads current category/service/form/document/plan state without writes; apply audits the release hash and aggregate diff. Separate admin activation requires a default-off flag and approved OA-03 service terms plus an OA-02 plan-terms envelope with approver and timestamp, matching service price, tax, turnaround, required documents, plan visibility, category and published form. No OA-03-approved catalogue files are present; real population and activation remain gated.

M7-01 adds `leads`, `lead_activities`, and `reminders`. Every collection includes `partnerId`; lead stages are constrained to `new`, `contacted`, `qualified`, `won`, and `lost`. Lead indexes support partner-created, partner-stage, partner-owner, and partner-follow-up queries. Activity history is indexed by partner, lead, and timestamp. Reminders are indexed by partner/customer/kind/due date with a unique composite key for retry-safe creation; due-date and partner listing indexes are non-partial for MongoDB compatibility. Migration 31 creates the collections and indexes idempotently. M7-01 adds no routes, seed data, imports, or worker delivery; subsequent repositories must scope every partner operation through the Actor.

M7-02 extends customers with a bounded embedded `businesses` list (maximum 20 profiles, each with optional GSTIN and invoice address/state), while preserving legacy single-business fields. The partner detail query first resolves the customer through `scopeToActor`, then queries at most 100 orders through the same Actor scope and returns only order reference, service name, status, and timestamps. CSV import uses a fixed six-column header, a 5 MB/5,000-row limit, row-local validation, and partner-scoped duplicate checks in one scoped lookup. Preview is read-only; apply bulk-inserts only valid rows and returns field/code errors for rejected rows. CSV audit snapshots contain only row counts. Export is Actor-scoped, excludes encrypted PAN/private fields, and neutralizes spreadsheet formula-leading cell values.

M7-02 same-file import retries are keyed by SHA-256 of the submitted CSV and Actor partner ID in `customer_imports`. In one Mongo transaction, the importer bulk-inserts accepted customer rows and writes the unique import receipt; a racing duplicate receipt aborts its transaction and replays the committed result. Receipt documents store only the content hash and imported/error counts, not the CSV or customer values. Migration 32 creates the collection and unique `(partnerId,csvHash)` index; the application role has only the collection operations needed for this workflow.

M7-03 exposes partner-scoped leads and activities through repositories that apply `scopeToActor`. Lead stage is one of `new`, `contacted`, `qualified`, `won`, or `lost`; filters are stage, owner, and bounded escaped text search. `ownerUserId` is assignable only to an active partner user whose `partner_users` membership has `role: staff` for the same partner. Activity history is capped to the latest 100 rows and notes remain private to the partner scope. Audits contain stage/ownership/follow-up-presence or activity type only, never lead contact fields or activity note contents. No reminder worker or conversion behavior is introduced by M7-03.

M7-04 converts a lead to a customer transactionally after resolving the lead through `scopeToActor`. The conversion reuses an existing customer for the same partner and normalized mobile when present; otherwise the new customer carries `sourceLeadId`. A unique partial `(partnerId, sourceLeadId)` index ensures concurrent retries for one lead cannot create multiple customers. The lead is linked to the customer and moved to `won` in the same transaction. Conversion audit stores only `converted: true`. Draft-order creation is not part of this action; existing order gates and catalogue approvals remain required before a separate draft can be started.

M7-05 uses the M7-01 `reminders` collection for partner-entered customer dates and notes. Calendar reads scope both reminders and customer-name lookups through the partner Actor and bound ranges to 93 days. Dates represent India-local calendar days stored as UTC instants. The worker claims each due, incomplete reminder by atomically setting `notifiedAt` in a transaction with per-user rows in `crm_reminder_notifications` and, only when `CRM_CUSTOMER_REMINDER_EMAIL_ENABLED=true`, one deduplicated customer email outbox row. `(userId, reminderId)` is unique; notification DTOs contain a generic title/body and route, never the customer name or reminder note. Migration 34 adds delivery indexes and the privacy-safe inbox collection. The email flag defaults false. No service-template schedule is populated or inferred; approved schedules must be supplied before automatic return-date generation is enabled.

M7-06 adds `crm_recurrence_settings` (one row per service) and `crm_recurrence_handoffs` (one unique row per source order). Settings store an explicit recurring flag, cadence interval/unit, lead time, handoff mode, approver ID and timestamp; they never copy commercial terms. The worker flag `CRM_RECURRING_SERVICES_ENABLED` defaults false. Completed orders are eligible only after settings approval, and handoff processing revalidates the partner-scoped completed order and active customer together with the service's active/review state and approved settings inside the transaction. A successful handoff writes either a generic reminder with its source order ID or a zero-value, unsubmitted draft linked by `recurrenceSourceOrderId`, then appends an order event and completes the unique handoff row atomically. Drafts never create a wallet hold. Failed handoffs retry with bounded backoff and stop after eight attempts; unique indexes make concurrent worker claims and retries idempotent. Migration 35 changes the reminder uniqueness key to include the optional source order and adds recurrence settings/handoff plus draft source indexes. No real service is currently approved for recurrence: OA-03 values are absent and the worker remains off.

M7-07 adds `GET /crm/dashboard`. Its queries use the partner Actor scope and return lead stage counts plus totals of due reminders and lead follow-ups within the current Asia/Kolkata calendar week. The DTO excludes lead/customer attributes and the route is private/no-store. M7-08 constrains partner staff permissions to the intersection of role grants and explicit `partner_users.staffPermissions`; empty allowlists deny CRM/customer reads. Dashboard access requires both `customers.view` and `leads.view`, while owner permissions remain role-grant based. Mongo/API tests cover allowed and denied staff requests and confirm denied DTOs contain no record data.

M6-02 GST, M6-03 income-tax, M6-04 registrations, and M6-05 accounting groups share this catalogue schema and activation boundary; none needs a separate business-data model. Unit tests enumerate synthetic cases for GST, ITR salaried/business/professional/firm, registrations (Udyam, FSSAI, Shop and Establishment, IEC, trademark, LLP, OPC, Nidhi, private limited, partnership), and monthly/yearly accounting packages. These are parser fixtures only and never populate `ops/catalogue/`.

M8-09 adds no model or migration. `GET /commissions/annual.csv?financialYear=YYYY-YY` reads only the authenticated partner’s wallet ledger through an Actor-scoped repository query, aggregates commission credits and negative commission reversals into twelve April–March UTC month buckets, and exports integer-paise monthly and year totals. The FY validator requires consecutive years. The endpoint excludes downline, customer/order references, rule IDs and personal details, and returns no records unless `COMMISSIONS_ENABLED` and the approved OA-04 envelope are valid. Synthetic tests cover financial-year boundaries, reversals and cross-partner isolation.
