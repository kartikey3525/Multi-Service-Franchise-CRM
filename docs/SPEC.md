# Product specification (Release 1)

## Product and locked decisions

Build an original, single-company franchise CRM and operations portal for public visitors, partners, and admins. It is responsive, English-first with translation-ready strings, INR-only, integer-paise, UTC persisted / Asia-Kolkata displayed, and manual-first. Do not copy third-party branding. Admin and partner areas have separate routes and login sessions; admin requires authenticator TOTP. Files use private S3-compatible storage (MinIO). Notifications use in-app and email. External integrations are not prerequisites.

The detailed annex calls for Next/Nest/Postgres/Prisma in an early decision table, which conflicts with its later detailed architecture. The binding resolution is the React/Vite + Express + MongoDB baseline in `docs/ARCHITECTURE.md`; see `docs/DECISIONS.md`.

## Release 1 scope

- Public home, plans, services, application, illustrative income calculator, separate partner/admin sign-in, secure customer order-status link, and legal content slots.
- Admin: users and roles, partners and hierarchy, KYC, plans, services/forms, invoices, wallet/top-ups/ledger, orders, commissions/payouts, support, reports, content, settings, audit.
- Partner: dashboard, wallet, orders, customers, leads, commissions, network, team, support, learning/marketing, invoice builder, lead pages, profile.
- Manual fulfilment catalogue covers GST registration/migration/returns/bookkeeping; income tax returns; Udyam, FSSAI, Shop & Establishment, IEC, trademark, LLP, OPC, Nidhi, private limited and partnership registration; accounting packages; website, logo, brochure, SEO/social and related design services. Incomplete commercial details are `needs_review`, therefore not orderable.
- Customer status is read-only, tokenized, expiring/revocable, and limited to one order.

## Phase B, disabled

Online gateway/automatic top-up; SMS/WhatsApp; automated GST/e-way bills; PAN/DSC issuing; bill payment/recharge/FASTag; AEPS/micro-ATM/transfers; insurance, loans/cards/investments; travel/IRCTC; government identity/licence services; automatic identity verification/e-sign; native apps. Provide provider-neutral disabled adapters where required, returning explicit disabled errors. Do not expose these services as orderable.

## Roles and access

Roles bundle named `resource.action` permissions stored in data. Roles: super admin; admin staff subroles (KYC reviewer, finance, processor, support, content manager, sales); master distributor; distributor; retailer; partner staff; customer (no account). Admin staff operate only within assigned subroles. Master distributor sees own records and downline; distributor sees own and retailer downline; retailer sees own; partner staff sees an owner-selected subset; customer sees one status page. Scope every partner data query to actor hierarchy; never rely on database row security.

Admin requires TOTP. Partner TOTP is optional until first payout, then mandatory. Sessions use secure, HTTP-only cookies with shorter admin lifetime. Admin/partner create/update/approve actions are audited with actor, timestamp, before/after.

## Portal map

Public: `/`, `/plans`, `/services`, `/apply`, `/income-calculator`, `/login`, `/admin/login`, `/status/:token`, `/terms`, `/privacy`, `/refunds`.
Partner: dashboard, wallet, order create/list/detail, customers, leads, commissions, network, team, support, learning/kit, invoice tool, lead-page tool, profile.
Admin: dashboard, applications, partners, plans, services, forms, orders, top-up requests, ledger, commission rules, payouts, tickets, reports, users, content, settings, audit.

## Core flows

### Onboarding and plan purchase

Applicant submits name/email/mobile/business/city/PIN/plan/documents and verifies email. KYC reviewer approves, rejects with reason, or requests information. Approval creates draft plan invoice within configured band and emails payment instructions. Finance records external/manual payment plus proof idempotently. Paid invoice activates partner exactly once, creates account/invite, seats, wallet, hierarchy assignment, and welcome email. Partner sets password, enrolls TOTP, and completes first steps.

### Wallet top-up

Partner submits amount/date/reference/proof. Finance approves once to post one ledger credit or rejects with required reason. References are unique. Adjustments require reason, permission, and audit.

### Order lifecycle and money

Draft (no charge) -> submitted (validate and hold wallet funds; reject insufficient available balance) -> assigned (SLA starts) -> in_process -> query (SLA paused) -> in_process -> completed (outputs required; hold becomes debit; invoice, commission, customer link) -> refunded (finance reverses debit/commission and issues credit note). Processor may reject submitted/assigned/in_process; hold is released. Partner may cancel draft/submitted; hold released. Every transition is append-only, actor/time/reason recorded. No duplicate completion/refund effects.

### Pricing, commission, payouts

Service price excludes GST; tax is separate. Partner may record their own customer price, never collected by platform. Commission rules may be flat or percentage by service/plan/tier and upline; most specific wins, newest tie breaks. Earn on completion, reverse on refund. Partner requests payout from commission balance (minimum configured); finance exports bank transfer batch, pays outside system, marks paid with reference. TDS off by default pending accountant.

## Defaults and owner handoff

Apply defaults in `docs/OWNER_ACTIONS.md`: India/INR assumption, three editable draft tiers, GST-exclusive prices, service-price commission, TDS off, refund before work starts and post-completion only by admin approval, English UI, provisional original branding, local Mailpit, synthetic local data. Mark real business values unverified/`needs_review`; keep affected operations disabled. Owner follow-ups are consolidated only in `docs/OWNER_ACTIONS.md`.

## Quality and security targets

Responsive current Chrome/Edge/Safari/Firefox, keyboard navigable labeled flows, sufficient contrast. Proposed targets: 99.9% availability, pages <2s on mid-range 4G, API p95 <500ms, 10k partners / 500k customers / 100k orders monthly, nightly backups / 24h RPO. Security includes Argon2, session cookies, CSRF, admin TOTP, permission on every route, actor-scoped query, encrypted sensitive fields, private files, short-lived authorized links, rate limits, security headers, upload limits/scanning hook, no personal data/secrets in logs, dependency audit, append-only audit/ledger/events, independent penetration testing before go-live. Ledger/billing/commission/order coverage target >=80%; API role/isolation tests; concurrency tests; Playwright compose journeys.

See `docs/MILESTONES.md` for complete task IDs and acceptance criteria. Production setup and deployment are excluded by the supplied build brief.
