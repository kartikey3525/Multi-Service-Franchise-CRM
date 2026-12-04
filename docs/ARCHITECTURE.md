# Architecture

## Binding stack

pnpm workspaces + Turborepo; TypeScript strict; React/Vite, React Router, Tailwind, shadcn/ui, React Hook Form/Zod, TanStack Query; Node/Express, shared Zod, Mongoose, migrate-mongo; MongoDB one-node replica set; Redis/BullMQ; MinIO/S3 client; Caddy; Argon2, otplib, Redis sessions, CSRF; pdfmake; Nodemailer; Vitest, Supertest, Playwright; ESLint, Prettier, tsc, CI.

The annex's D8 Next.js/NestJS/PostgreSQL/Prisma line is superseded by the supplied handoff. MongoDB has no row-level security: enforce actor scope in each repository and test cross-partner isolation.

## Containers

Core: Caddy proxy (80/443), static React web (80 internal), Express API (4000 internal), API worker, MongoDB replica set (27017 internal), Redis (6379 internal), MinIO private storage (9000 internal). Dev may add Mailpit and MongoDB viewer. No viewer or mail catcher in production. Use health checks and persistent DB/Redis/object-storage volumes. Web only calls API. Worker uses API image with a separate command. Migrations run as a one-off command.

## Repository layout

`apps/web` public/partner/admin routes, UI/domain components, API/auth/format libs, `messages/en.json`; `apps/api` server/worker, common middleware, migrations, modules (identity, partners, billing, wallet, catalogue, orders, crm, commissions, support, content, reports, settings, notifications, files, audit, tools), adapters, seed; `packages/shared` schemas/types/permissions/status/money; `packages/config`; `e2e`; `ops` Caddy/nginx/backup/restore/runbook; `ops/catalogue`; `docs`.

## Conventions

Controller handles HTTP/permission only; service owns business rules; repository alone reads/writes Mongoose. Every route declares permission; test scanner enforces it. Partner repository methods take Actor and apply hierarchy scope; admin-only unscoped access must be explicit. Shared Zod request/response schemas. Stable error shape `{code,message,details?,requestId}`. Pagination `?page&pageSize<=100&sort&q`, response `{items,page,pageSize,total}`. Every money POST accepts `Idempotency-Key`; repeat returns original result. Multi-document and all money changes use transactions. Atomic counters increment in same transaction; validate references and report orphans. Business records are soft-state, drafts only may be removed. Structured JSON logs with request ID and no personal data. UI text in translation files. UTC Dates; Mongo ObjectId.

## Environment

All configuration is validated and documented in `.env.example`: `APP_BASE_URL`, `DATABASE_URL`, `REDIS_URL`, `S3_ENDPOINT`, `S3_ACCESS_KEY`, `S3_SECRET_KEY`, `S3_REGION`, `SESSION_SECRET`, `FIELD_ENCRYPTION_KEY`, `SMTP_URL`, `MAIL_FROM`, `ADMIN_BOOTSTRAP_EMAIL`, `ADMIN_BOOTSTRAP_PASSWORD`, `TZ`, `LOG_LEVEL`, `NODE_ENV`. Dummy local values only.

## Environments

Local seeded Docker; staging with production-like Compose for gates; production is excluded from this work. Never configure production hosting, DNS, credentials, or deployment.
