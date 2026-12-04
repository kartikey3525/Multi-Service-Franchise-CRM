# Source annex reference

This file preserves the extracted text of annex Sections 1–5 and 13–15 for traceability. The supplied Build Brief takes precedence in conflicts, particularly stack selection, autonomous gates, and excluding production configuration/deployment.

1. Scope and locked decisions
   Release 1 is a single web portal, run entirely in containers, that lets a head office sell
   partner plans and lets partners serve customers across tax, registration and business
   services. Nothing in release 1 waits on an outside approval, licence or provider contract.
   Services that need those are designed now as disabled adapters and switched on later
   (section 13).
   The model is based on a public franchise-style service network, but we build our own
   product: our own name, logo, text and plan names, and no use of the reference's
   trademark.
   1.1 Decisions (treat as fixed unless the owner changes them)
   ID Decision D1 One responsive web portal. No native or
   mobile apps, no app-store work.
   D2 Admin and partner users get separate
   interf aces inside the portal.
   D3 Everything runs in Docker containers. D4 Manual-first operations. D5 Consequence for the build
   One Next.js app with three areas: public
   site, partner portal, admin portal. Mobile
   browsers must work well.
   Separate route groups, layouts,
   navigation and login entry points; admin
   uses its own session cookie and
   mandatory 2F A.
   Docker Compose for local, staging and
   production on one host; no cloud-
   specific services required.
   Admin verifies KY C, approves wallet top-
   ups, marks payouts paid, and staff fulfil
   services by hand.
   No DL T or SMS gateway dependency .
   Email codes for password reset.
   D6 Login with email and password plus
   authenticator-app 2F A (T O TP). No SMS
   O TP .
   Notifications are in-app plus email
   through any SMTP server .
   No WhatsApp or SMS dependency .

ID Decision D7 D8 D9 D10 Money is stored as integer paise in an
append-only ledger .
T ypeScript everywhere: Next.js, NestJS,
PostgreSQL, Redis, Prisma.
Files go to S3-compatible storage (MinIO
container).
Single company (one tenant); INR; times
stored in UT C and shown in Asia/Kolkata.
English UI with all text in translation files
so Hindi can be added.
Consequence for the build
No floats for money anywhere.
One language so Codex keeps context
across the stack.
Can move to a cloud bucket by changing
environment variables.
No multi-tenant code in release 1.
1.2 In scope for release 1
Public site with partner application form and plan information.
Admin portal: users, staff roles, partners, KY C review , plans, services and forms,
wallet and top-up approval, orders, commissions and payouts, tickets, reports,
settings, audit log.
P artner portal: dashboard, wallet, orders, customers, leads, commissions, team,
support, learning, tools, profile.
Customer status page reached by a secure link (no customer account).
Services fulfilled manually by your staff and tracked in the portal: GST registration,
migration, return filing, bookkeeping; income tax returns; Udyam, FSSAI, Shop and
Establishment, IEC, trademark, LLP , OPC, Nidhi and private limited registrations;
accounting packages; website, logo, brochure and social-page services.
P artner tools: GST invoice builder , lead-capture pages, income calculator , learning
module, marketing kit, team management.
1.3 Out of scope for release 1 (Phase B, section 13)
Online payment gateway , SMS and WhatsApp, automated GST filing and e-way bills, P AN
and DSC issuing, bill payments and recharges, AEPS, micro A TM and money transfer ,
insurance, loans, cards, investments, travel and IRCT C, government identity and licence
services, automatic identity verification and e-sign, and any native app.

2. W orking agreement for Codex
   This document is the source of truth. Codex does not read it live; it reads files in the
   repository . So the first task is to copy the right parts of this document into the repo, and
   from then on keep them in step with the code.
   2.1 Context files to create in the repo (task M0-01)
   File Contents Source here
   AGENTS.md Short rules and commands Codex must
   always follow (draft in the appendix)
   Appendix
   docs/SPEC.md Scope, decisions, roles, portal map, business
   Sections 1 to 5
   flows
   docs/ARCHITECTURE.md Containers, stack, repo layout, conventions Sections 6 and 7
   docs/DATA
   MODEL.md T ables and columns Section 8
   _
   docs/API.md API conventions and endpoints Section 9
   docs/MILESTONES.md Milestones, task IDs, acceptance criteria Sections 10 and
   11
   docs/PROGRESS.md Live task status, updated by Codex on every
   Section 12
   docs/DECISIONS.md task
   One line per decision or new dependency ,
   with date and reason
   Starts empty
   docs/QUESTIONS.md Open questions for the owner Starts empty
   Each module folder also gets a short README.md: purpose, public functions, invariants
   that must never break, and the tests that protect them.
   2.2 The task loop (Codex repeats this for every task)
1. Open docs/PROGRESS.md and take the first unchecked task in order. Never skip
   ahead across a milestone gate.
1. Read the task's spec, the module README, and the data model and API entries it
   names.
1. Write the tests first (unit, API, and a permission test for each endpoint).
1. Implement the smallest change that passes. Follow the conventions in section 7.
1. Run the full check: lint, typecheck, unit tests, API tests, build, and the container
   smoke test.

1. Update docs and docs/PROGRESS.md; tick the task.
1. Commit with the task ID in the message (for example M4-03: ledger posting
   service). One task per commit or pull request.
1. At the last task of a milestone, stop, write a gate summary (what was built, how to
   demo it, known gaps) and wait for owner review .
   2.3 Rules Codex must not break
   Do not invent requirements. If the spec is silent, choose the documented def ault, add
   a line to docs/QUESTIONS.md , and continue.
   Money: integer paise only; all balance changes go through the ledger service; every
   ledger function has tests for double posting, rollback and concurrency .
   Access control: every endpoint declares a permission; every query is scoped by the
   caller's partner hierarchy; every endpoint has a test that proves a lower role gets 403
   and another partner's data is invisible.
   Migrations are forward-only and reviewed; never edit an applied migration.
   Dependencies: add one only when needed, and record it in Secrets live only in environment variables; .env.example docs/DECISIONS.md .
   lists every variable with a
   safe dummy value.
   No unfinished work left half-wired: a feature either works end to end behind its
   permission, or is not merged.
   2.4 Managing progress
   Codex updates docs/PROGRESS.md on every task.
   The owner reviews at each milestone gate and then updates the status in section 12 of
   this document.
   A milestone is done only when every task is ticked, every acceptance criterion passes
   in the staging containers, and the gate summary is approved.
1. Roles and permissions
   Permissions are named resource.action (for example partners.approve). Roles are
   just bundles of permissions stored in the database, so an admin can adjust them without a
   code change. Data is also scoped: a partner sees only their own records and their
   downline's, never anyone else's.

3.1 Roles
Role Who Scope of data
super
_
admin Owner Everything, including
admin
_
staff settings, roles and audit log
Y our employees, with one or more
sub-roles: kyc
_
reviewer,
finance, processor (fulfils
orders), support,
content
_
manager, sales
Everything allowed by their
sub-roles
_
distributor T op partner master
Own records plus the whole
downline
distributor Mid partner Own records plus the
downline of retailers
retailer Franchise centre Own records only
partner
_
staff Employee of a partner , created by
that partner
Subset of the partner's
records, chosen by the
partner
Customer End client No login; sees one order
through a secure, expiring
status link
3.2 Permission matrix
Y = allowed, own = own records only , down = own plus downline, sub = depends on admin
sub-role, blank = not allowed.
Capability Super
admin
Admin
staff
Manage admin users and roles Y
System settings, invoice
numbering
Y
View audit log Y sub
Review and approve applications
Y sub
(KY C)
Create and edit plans, services,
Y sub
forms
Master
dist.
Distributor Retailer P artner
staff

Capability Super
admin
Admin
staff
Master
dist.
Distributor Retailer P artner
staff
View partners Y Y down down own own
Create or invite a lower partner Y sub Y Y
Approve wallet top-ups, post
adjustments
Y sub
Request wallet top-up, view wallet down down own own
Create orders Y sub Y Y Y Y
Process orders, change status,
upload outputs
Y sub
View orders Y Y down down own own
Customers and leads Y sub down down own own
Configure commission rules Y sub
View commissions Y sub down down own
Run and mark payouts Y sub
Tickets Y sub down down own own
Reports Y sub down down own
Manage partner staff Y Y Y
Learning and marketing content
Y sub
(edit)
3.3 Security rules tied to roles
Admin roles require T O TP 2F A; partner roles may enable it, and it becomes mandatory
before a first payout request.
Sessions use secure, HTTP-only cookies; admin sessions expire sooner than partner
sessions.
Every create, update, approve and delete by an admin or partner is written to the
audit log with who, when, before and after . 4. Portal map
One web application, three areas. Every page below is a deliverable and is referenced by
task IDs in section 11. Layouts are responsive: tables collapse to cards on small screens.

4.1 Public site ( /)
Route P age Purpose
/ Home What we offer , plans, call to action
/plans Plans Retailer , distributor and master-distributor
tiers with price bands
/services Services Catalogue grouped by category
/apply Apply P artner application form with document
upload
/income-calculator Calculator Illustrative commission estimate, clearly
labelled as an estimate
P artner login and a separate admin login
Customer view of one order; no account
/login, /admin/login Sign in /status/[token] Order
status
Legal /terms, /privacy,
/refunds
T ext provided by the owner
4.2 Partner portal ( /partner)
Route P age Purpose
/partner Dashboard W allet balance, orders by status,
commission this month, due
reminders, announcements
/partner/wallet W allet Balance, top-up request with
payment proof , statement, export
/partner/orders/new New order Pick service, pick or add customer ,
fill form, upload documents,
confirm fee
/partner/orders,
/partner/orders/[id]
Orders List with filters; detail with
timeline, documents, queries,
messages
/partner/customers Customers Customer list and detail with
service history and reminders

Route P age Purpose
/partner/leads Leads Pipeline board and list, follow-ups,
convert to customer
/partner/commissions Commissions Per-order commission, statements,
payout history
/partner/network Network Downline tree and performance
(distributors and above)
/partner/team T eam Add staff , set what each can see
/partner/support Support Raise and track tickets
/partner/learn Learning and
kit
T raining lessons, quizzes,
marketing downloads
/partner/tools/invoice Invoice builder Create GST invoices for the
partner's own clients
/partner/tools/lead-pages Lead pages Public lead-capture forms that feed
the partner's leads
/partner/profile Profile Business details, KY C documents,
bank details, 2F A, password
4.3 Admin portal ( /admin)
Route P age Purpose
/admin Dashboard Applications waiting, top-ups waiting,
orders by status, SLA breaches, wallet float
/admin/applications Applications KY C review queue: view documents,
approve, reject with reason, request more
/admin/partners P artners Search, detail, tree view , plan, status,
suspend, reset 2F A
/admin/plans Plans Create and edit plans, price bands, ID
quotas
/admin/services Services Categories, services, price and cost,
required documents, turnaround time
/admin/forms Form builder Build the field list for each service without
code

Route P age Purpose
/admin/orders Orders W ork queue with assignment, status
change, queries, output upload
T op-up requests Approve or reject with proof visible
/admin/wallet-
requests
/admin/ledger Ledger Search every entry; post adjustments with
a reason
Rules by service, plan and tier; preview
/admin/commissions Commission
rules
/admin/payouts P ayouts Build a batch, export bank file, mark paid
/admin/tickets Tickets Support queue
/admin/reports Reports Standard reports with CSV export
/admin/users Users and roles Staff accounts and role assignment
/admin/content Content Learning lessons, marketing kit,
announcements
/admin/settings Settings Company and GST details, invoice
numbering, email templates, SLA def aults
/admin/audit Audit log Search by user , record, date 5. Business flows and money rules
order lifecycle · 7 steps, 1 decision

The money path runs across the top row and back along the bottom: the wallet is debited
when the order is submitted, and the commission is credited only when the order
completes.
5.1 Partner onboarding and plan purchase

1. Visitor submits /apply (name, email, mobile, business name, city and PIN, plan,
   documents). Email address is verified by a link.
2. Application enters the admin KY C queue as submitted.
3. A kyc
   _
   reviewer checks documents and chooses approve, reject with reason, or
   request more information. Each choice emails the applicant.
4. On approval the system creates a draft invoice for the plan price (within its band) and
   emails payment instructions (bank account and UPI details from settings).
5. Applicant pays outside the system. finance records the payment (amount, date,
   reference, proof file); the invoice becomes paid.
6. System activates the partner: creates the partner account and login invite, issues the
   plan's IDs, creates the wallet, assigns the parent in the hierarchy , and sends a
   welcome email.
7. The partner sets a password, enrolls 2F A and completes the first-steps checklist.
   5.2 Manual wallet top-up
8. P artner opens W allet, enters amount, payment date and reference, and uploads proof .
9. Request is pending. finance sees it in the queue with the proof next to it.
10. Approve: a ledger credit is posted and the partner is notified. Reject: reason is
    required and emailed.
11. A request cannot be approved twice, and the same reference number cannot be
    approved twice.
    5.3 Order status machine
    From T o Who Effect
    (new) draft P artner Form saved, nothing charged
    draft submitted P artner Price checked, wallet hold
    placed; refused if balance is too
    low
    submitted assigned Admin or
    auto-rule
    A processor takes ownership;
    SLA timer starts

From T o Who Effect
assigned in
_process Processor W ork begins
in
_process query Processor Reason and due date recorded;
partner notified; SLA paused
query in
_process P artner Reply or new documents
added; SLA resumes
in
_process completed Processor Output documents attached;
hold converted to a debit;
invoice issued; commission
credited; customer link
updated
submitted, assigned,
in
_process
rejected Processor Hold released; reason shown to
partner
draft, submitted cancelled P artner Hold released
completed refunded Finance Debit reversed, commission
clawed back, credit note issued
Every transition is recorded in not be edited.
order
_
events with the actor , time and reason, and may
5.4 Pricing, commission and payout rules
Service price: what the partner pays us per order , stored excluding GST with a tax
rate. The partner may charge the customer any amount; that amount is recorded for
the partner's own reference and never collected by the platform.
Commission: configured as a flat amount or a percentage of the service price, per
service, per plan and per partner tier , with an optional percentage for each upline
level. The most specific rule wins; ties are broken by the newest rule.
When commission is earned: on completed, credited as a ledger entry marked
commission; reversed on refunded.
Payouts: partner requests a withdrawal from the commission balance (minimum
amount is a setting). finance builds a batch, exports a bank-transfer file, pays
outside the system, then marks the batch paid with the bank reference.
T ax on commission: a TDS percentage and threshold are settings, off by def ault. The
owner's accountant decides whether and how to enable them.

Invoices: a tax invoice is generated per completed order , numbered in sequence by
financial year , as a PDF stored with the order . Plan invoices use the same numbering
service.

13. Phase B: integrations deferred until approvals arrive
    None of this blocks release 1. Each item is prepared by an interf ace and a disabled stub so
    it can be switched on later without reshaping the core. Until then, services in these
    groups are either not offered or are handled manually by staff , as shown.
    Item Adapter interf ace Needs from
    outside
    Release-1
    f allback
    Online
    payments and
    automatic top-
    up
    SMS alerts and
    O TP
    WhatsApp
    messages
    Automated
    GST filing, e-
    invoice, e-way
    bill
    P AN and digital
    signature
    certificates
    Bill payments,
    recharges,
    F AST ag
    PaymentGateway P ayment-gateway
    merchant
    account
    SmsProvider Sender and
    template
    registration
    WhatsappProvider Business account
    and template
    approval
    GstApi Contract with a
    licensed API
    provider
    PanService,
    DscService
    Authorised
    agency or issuing
    partner
    BillPayments Aggregator or
    bill-payment unit
    agreement
    Manual top-
    up with proof
    Rough
    build effort
    once
    approved
    2 to 3
    weeks
    Email and in-
    1 week
    app
    Email and in-
    app
    1 to 2
    weeks
    Staff file on
    4 to 5
    the
    weeks
    government
    portal
    Not offered 2 weeks
    each
    Not offered 4 to 6
    weeks

Item Adapter interf ace Needs from
outside
AEPS, micro
A TM, money
transfer ,
Aadhaar P ay
BankingServices Bank or
correspondent
partner ,
hardware,
regulatory fit
Insurance InsuranceLeads Insurer
partnership,
agent
registration
Loans, cards,
DMA T , mutual
funds, bank
accounts
FinanceLeads Agreements with
lenders, issuers,
brokers
T ravel and
IRCT C
TravelProvider Aggregator API,
IRCT C agent
licence
Government
identity ,
passport,
licence and
scheme
services
GovService (one
per service)
Authorised-
agency status for
each
Automatic
identity
checks, e-sign
Release-1
f allback
Rough
build effort
once
approved
Not offered 6 to 8
weeks
Not offered 3 to 4
weeks
(lead hand-
off)
Not offered 3 to 5
weeks
Not offered 6 to 8
weeks
Not offered 1 to 2
weeks
each
KycProvider,
ESignProvider
Provider contract Manual KY C
and uploaded
signed forms
2 to 3
weeks
Native or
mobile app
none Owner decision Responsive
portal
Reuses the
same API
13.1 Adapter rules
Each interf ace lives in apps/api/src/adapters/<name>.ts with method signatures,
types and error codes.
Every interf ace ships with a NOT
ENABLED, and a FEATURE
_
Disabled<Name> <NAME> flag that is off .
implementation that returns
_

Catalogue entries that need an adapter are created inactive, with fulfilment =
adapter and a coming-soon label.
T urning an adapter on needs: provider sandbox credentials in env , a settings page,
contract tests with recorded fixtures, an end-to-end test, and a written sign-off in the
release checklist that the required licence or agreement is in place.
Start the approval conversations early; they run in parallel with the engineering plan
and decide when each item can be scheduled. 14. Quality, security, deployment and definition of done
14.1 Targets (proposed starting values; challenge them in M0)
Area T arget
A vailability Speed Scale to design for Recovery Browsers Accessibility 99.9% monthly for the portal; maintenance
windows announced
P ages usable in under 2 seconds on a mid-range
phone over 4G; API p95 under 500 ms for normal
reads
10,000 partners, 500,000 customers, 100,000
orders a month
Nightly backups; recovery point 24 hours at worst
in release 1 (point-in-time recovery as an upgrade);
restore drill before go-live
Current Chrome, Edge, Saf ari and Firefox on
desktop and phone; layouts checked at phone,
tablet and desktop widths
Keyboard navigable, labelled form fields, sufficient
contrast on all key flows
14.2 Security checklist (each item has a test or a recorded check)
P asswords hashed with argon2; sessions in HTTP-only , secure, same-site cookies;
CSRF protection on all state-changing calls.
Admin accounts always use 2F A; admin and partner logins are separate.
Every route has a permission; every query is scoped; row-level security is on partner-
scoped tables.

Sensitive columns encrypted; files in private buckets; downloads through short-lived
signed URLs after a permission check.
Rate limits on login, password reset, application, lead-page and status-link endpoints.
Security headers (CSP , HSTS, frame and content-type protections); upload size and
type limits.
No personal data or secrets in logs; secrets only in environment variables;
dependency audit in CI.
Audit log for every admin and money action; ledger , audit and event tables cannot be
altered.
Independent penetration test before go-live, findings fixed or formally accepted.
14.3 Test strategy
Unit tests for money , GST split, invoice numbering, commission rule resolution, form
validation.
API tests for every endpoint: allowed role works, lower role is refused, other partner's
data is invisible, invalid input returns the standard error .
Concurrency tests for the ledger , invoice numbers and top-up approval.
End-to-end tests (Playwright, run against the compose stack): apply to activation,
top-up to order submission, order to completion with commission, refund, payout
batch.
Coverage: at least 80% on wallet, billing, commissions and orders modules; no
coverage rule elsewhere, but every bug fix adds a test.
14.4 Definition of done (every task)
Code reviewed and merged with CI green: lint, typecheck, unit, API, build, compose
smoke test.
T ests written for the behaviour , including permission and scoping tests for any
endpoint.
Audit entries and notifications in place where the spec requires them.
Docs updated: module README, docs/API.md or docs/DATA
_
MODEL.md if they
changed, docs/PROGRESS.md ticked.
W orks from a clean docker compose up with seed data, with no manual steps.
14.5 Go-live checklist
All 100 tasks ticked and all gates approved.
Staging UA T script passed; every finding fixed or recorded as accepted.

Production secrets set; first super admin created and 2F A enrolled.
Plans, services, commission rules, company and bank settings loaded and reviewed by
the owner .
No service is orderable while flagged needs
review.
_
Backup ran and a restore drill succeeded on a copy .
Penetration test complete; no open high-severity findings.
Load test meets the targets above.
Legal pages, refund terms and income-calculator disclaimer approved by the owner .
Runbook and user guides delivered; alert emails reach a monitored inbox.
Rollback rehearsed. 15. Risks and open questions
15.1 Risks
Risk Why it matters Mitigation
Ledger or commission
bug
Direct money loss and
partner disputes
Append-only ledger , database
triggers, concurrency tests,
nightly reconciliation, line-by-line
human review of M4 and M8
Codex loses context
across sessions
Inconsistent code,
duplicated logic
AGENTS.md, module READMEs,
task IDs, small tasks,
docs/PROGRESS.md, no skipping
ahead
Scope creep from 100+
services
Late delivery Form builder and catalogue import
make services configuration, not
code
Placeholder prices go live W rong charges needs
_
review flag blocks
ordering until the owner confirms
Staff capacity for manual
fulfilment
Orders pile up SLA timers, assignment rules,
reports on breaches; hire before
partners are onboarded in volume
Identity documents leak Legal and trust damage Encryption, private buckets,
signed URLs, audit, penetration
test

Risk Why it matters Mitigation
Services marketed before
approvals exist
Misleading income claims Regulatory and
reputational harm
Reputation and legal
exposure
Phase B services stay inactive and
labelled coming soon; sign-off
needed to switch on
Calculator labelled illustrative;
legal text reviewed by the owner
15.2 Open questions (Codex uses the stated default and logs the question)
Question Final plan names, prices and ID quotas Final service prices, turnaround times and
document lists
Is a partner's wallet price GST -inclusive or
exclusive?
Should commission be paid on the service
price or on our margin?
Is TDS applicable to partner commission? Which SMTP provider and hosting provider? Who staffs order processing and KY C
review?
Languages beyond English at launch? Refund and cancellation terms? Def ault used until answered
Three placeholder plans with editable bands
Placeholders flagged needs
_
review
Exclusive, tax added at order completion
Service price excluding GST
Off; setting available
Any SMTP; any Linux host with Docker
Admin sub-roles; owner assigns people
English only , text ready for translation
Refund before work starts; none after
completion unless admin approves
