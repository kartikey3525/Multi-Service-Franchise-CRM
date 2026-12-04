# Partners module

M2 models are defined in `models.ts`: applications, partners, partner users, KYC
documents, territories, and partner seats. `20261127000004-partners-kyc.js`
creates the collections and indexes; apply it with `make migrate` before running
the seeder.

M2-02 exposes public application availability/submission and single-use email verification. Availability requires a matching enabled, non-synthetic territory. Application documents are private KYC objects with opaque `applications/<id>/…` keys and ten-minute signed PUT URLs constrained by content type and declared length. The verification token is stored only as SHA-256 and expires after 24 hours. Applications are not eligible for the reviewer queue until `emailVerifiedAt` is set. The flow accepts no PAN, bank, legal-type, tier, pricing, or hierarchy decisions.

M2-03 list and detail routes require `applications.view` and only return email-verified applications. Decision routes require `applications.review`, record the Actor's reviewer ID and status, and require a reason for reject/request-info. Status changes and the matching outbox insert share a Mongo transaction. Private document links require reviewer permission, an application/document ownership match, and an object-exists check; links expire in 120 seconds.

M2-04 approval accepts one of the conspicuously draft `master_distributor`, `distributor`, or `retailer` tiers. Root master distributors have no parent; every other tier needs a higher-tier parent. A unique `PAR-<application suffix>` code provides stable readability. Partner insertion and application approval/linkage are one transaction. Address/legal type are review placeholders, and every created record has `needsReview: true` and `pending_payment`; OA-02 and M3 must resolve before real operations. `GET /partners/tree` requires a partner Actor and derives the root exclusively from its assigned partner membership. Actor resolution fails closed unless exactly one partner membership exists; the query returns descendants selected by the root's materialized path.

M2-05 `POST /partners/invite` requires `partners.create` and a valid idempotency key. Only an active, reviewed master distributor or distributor may invite the next lower tier. The M3 quota adapter reads only active plans with `needsReview: false` and a finite nonnegative `idQuota`; missing plans, draft plans, `null` quotas, and namespace/database errors fail closed. A conditional transactional increment reserves the inviter's quota while a seat record, hashed invite token, and email outbox item are written together. The seven-day link carries the token to the public application form; the submitted application binds to the reserved seat and the approval transaction fixes its tier and parent from that seat. Approval changes the seat from `application_pending` to `assigned`. Same-key retries return the existing seat without sending another email; different keys compete through the atomic quota counter. Expired invitation reservations are released transactionally on the next invite attempt.

Each new invitation appends a redacted `partner.invitation.created` audit event with the Actor, seat ID, tier, status, and expiry; the email address and token are excluded. As elsewhere, audit append occurs after commit in its separate database.

M2-06 partner KYC routes always derive scope from the session Actor. Upload metadata creates a `pending_upload` document under an opaque `partners/<partnerId>/kyc/<uuid>` key and returns a ten-minute private PUT URL. The explicit completion route verifies the stored object before setting `uploaded`; only then can the owner request a 120-second GET URL. Lists omit object keys. Pending-payment and active partners may manage KYC; suspended/closed partners may not.

M2-07 admin partner directory, detail, and full hierarchy routes require `partners.view` plus an admin Actor. Suspension only transitions active partners; reactivation is limited to suspended partners whose review is complete. Each transition is audited. Resetting an owner's partner 2FA removes its encrypted secret and recovery hashes and increments `authVersion`; session middleware compares the captured version with the current user record so prior sessions become invalid immediately.

Newly approved partners remain `pending_payment`; approval claims the invitation seat but does not activate the account. M3-06 adds a worker that considers only paid plan invoices whose linked partner is reviewed, whose plan is active/reviewed, whose application quote matches the invoice subtotal, and whose partner path/parent still validate. A single Mongo transaction initializes the empty wallet through `LedgerService`, creates the quota-sized available child-seat inventory, creates the partner owner identity/role membership, activates the partner, records the invoice activation idempotency key, and enqueues generic welcome/login messages. Invitation requests claim a pre-created available seat so the same plan quota is not counted twice.

The production gate is default-deny. It requires approved invoice company and plan terms (OA-01/OA-02), an explicitly approved activation setting, and an approved finance-assignment setting that resolves to an active admin with the finance role (OA-06). No UI or route currently edits these settings, so the real worker is inert until owner-reviewed configuration exists. Tests inject an in-memory gate for synthetic records only. Outbox recipient address is required for delivery; message data and logs contain only a fixed local login URL and never include names, phone numbers, passwords, or tokens. Outbox records are transactionally inserted once, although SMTP's crash-after-send window remains at-least-once as with the existing worker.

M2-08 secure partner details are writable/readable only by that partner's owner membership. PAN and bank account values use AES-256-GCM with `FIELD_ENCRYPTION_KEY`; `panEnc` and `bankAccountEnc` remain `select: false`. The self-service API decrypts only in the repository to return masked PAN/account/IFSC values. IFSC follows the existing non-`_enc` schema but is returned masked. Audit snapshots contain presence flags only, never the supplied values.

M2-09 `/partners/tree` drives the partner network page. The repository roots strictly from the authenticated Actor's `partnerId` and escaped materialized path, then returns direct-child and total descendant counts at every node. Suspended/closed roots fail closed; tests cover unrelated trees and partner staff without `partners.view`.

Partner hierarchy is represented by `parentId` and materialized `path`; every
downline read must use the Actor-scoped repository from the identity module.
PAN and bank-account fields are marked `select: false` and must be encrypted by
the field-encryption service before persistence. KYC files are private object
keys only; never store public URLs or serve them without authorization.

Territory seed data is deliberately synthetic (`XX`/`YY`, `000`/`999` prefixes),
marked `isSynthetic`, and disabled. It exists only to exercise the schema and
seed workflow. Application availability must query enabled records and reject
these placeholders; no real coverage or commercial data was supplied.
