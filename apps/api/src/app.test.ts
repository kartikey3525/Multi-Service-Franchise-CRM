import { up as migrateNotificationCentre } from '../migrations/20261212000041-notification-centre.js';
import { createNotificationCentreRouter } from './modules/notifications/centre.routes.js';
import { up as migrateSupportTickets } from '../migrations/20261211000040-support-tickets.js';
import { createTicketsRouter } from './modules/support/tickets.routes.js';
import { TicketsRepository } from './modules/support/tickets.repository.js';
import argon2 from 'argon2';
import express from 'express';
import { permissionKeys } from '@crm/shared';
import { createHash, randomUUID } from 'node:crypto';
import mongoose, { Schema, Types, type ClientSession, type Connection } from 'mongoose';
import { createClient } from 'redis';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { loadConfig } from './config.js';
import { createApp } from './app.js';
import {
  createAuthRouter,
  createAuthenticationProtection,
  createCsrfProtection,
} from './modules/identity/auth.js';
import {
  createAuditLogModel,
  RoleModel,
  UserModel,
  UserRoleModel,
} from './modules/identity/models.js';
import { MongooseLoginUserRepository } from './modules/identity/user.repository.js';
import { decryptField, encryptField } from './modules/identity/field-encryption.js';
import { totpCode } from './modules/identity/totp.js';
import { MongoEmailOutbox, PasswordResetService } from './modules/notifications/email.service.js';
import {
  EmailOutboxModel,
  EmailTemplateModel,
  PasswordResetTokenModel,
} from './modules/notifications/models.js';
import { deliverPendingEmail } from './modules/notifications/email-worker.js';
import { queueKycExpiryReminders } from './modules/notifications/kyc-expiry-worker.js';
import { listRouteDeclarations, registerPermissionRoute } from './modules/identity/permissions.js';
import { MongoosePermissionResolver, seedRoles } from './modules/identity/role.repository.js';
import { MongooseAuditRepository } from './modules/audit/audit.repository.js';
import { runAuditedMutation } from './modules/audit/audit.service.js';
import { createAuditRouter } from './modules/audit/audit.routes.js';
import { createActor } from './modules/identity/actor.js';
import { createAdminIdentityRouter } from './modules/identity/admin.routes.js';
import { createPartnerProfileRouter } from './modules/identity/partner-profile.routes.js';
import { MongoosePartnerProfileRepository } from './modules/identity/user.repository.js';
import { PartnerKycService } from './modules/partners/kyc.repository.js';
import { createPartnerKycRouter } from './modules/partners/kyc.routes.js';
import { createAdminPartnersRouter } from './modules/partners/admin-partners.routes.js';
import { PartnerSensitiveDataRepository } from './modules/partners/sensitive-data.repository.js';
import { createPartnerSensitiveDataRouter } from './modules/partners/sensitive-data.routes.js';
import { MongooseActorScopedRepository } from './modules/identity/scoped.repository.js';
import { MongooseActorRepository } from './modules/identity/actor.repository.js';
import { seedBootstrapAdmin } from './modules/identity/bootstrap.repository.js';
import {
  KycDocumentModel,
  PartnerApplicationModel,
  PartnerModel,
  PartnerSeatModel,
  PartnerUserModel,
  TerritoryModel,
} from './modules/partners/models.js';
import { seedSampleTerritories } from './modules/partners/territory.repository.js';
import {
  MongoosePartnerApplicationRepository,
  PartnerApplicationService,
} from './modules/partners/application.repository.js';
import { createPublicApplicationRouter } from './modules/partners/application.routes.js';
import { MongooseAdminApplicationsRepository } from './modules/partners/admin-applications.repository.js';
import { AdminApplicationsService } from './modules/partners/admin-applications.service.js';
import { createAdminApplicationsRouter } from './modules/partners/admin-applications.routes.js';
import { createPartnerHierarchyRouter } from './modules/partners/hierarchy.routes.js';
import { MongoosePartnerHierarchyRepository } from './modules/partners/hierarchy.repository.js';
import { createPartnerInvitationsRouter } from './modules/partners/invitations.routes.js';
import {
  MongoosePartnerInvitationsRepository,
  MongoosePartnerIdQuotaRepository,
  type PartnerIdQuotaRepository,
} from './modules/partners/invitations.repository.js';
import { PartnerInvitationsService } from './modules/partners/invitations.service.js';
import { up as migrateApplicationEmailTokens } from '../migrations/20261127000005-application-email-verification.js';
import { up as migrateApplicationReviewTemplates } from '../migrations/20261127000006-application-review-email-templates.js';
import { up as migratePartnerInvitations } from '../migrations/20261127000007-partner-invitations.js';
import { up as migratePartnerKycReminders } from '../migrations/20261127000008-partner-kyc-reminders.js';
import { up as migrateBillingModels } from '../migrations/20261127000009-billing-models.js';
import { up as migratePaymentReferenceIndex } from '../migrations/20261127000010-payment-reference-method-index.js';
import { up as migrateInvoiceIssueIndexes } from '../migrations/20261127000011-invoice-issue-and-credit-note-indexes.js';
import { up as migrateManualPayments } from '../migrations/20261127000012-manual-payment-recording.js';
import { up as migrateWalletLedger } from '../migrations/20261127000013-wallet-ledger.js';
import { up as migrateWalletHolds } from '../migrations/20261127000015-wallet-holds.js';
import { up as migratePartnerActivation } from '../migrations/20261127000014-partner-activation.js';
import {
  financialYearFor,
  MongooseInvoiceNumberRepository,
} from './modules/billing/invoice-number.repository.js';
import {
  InvoiceLineModel,
  InvoiceModel,
  InvoiceSequenceModel,
  PaymentModel,
  PaymentProofModel,
  PlanModel,
} from './modules/billing/models.js';
import { createPlansRouter } from './modules/billing/plans.routes.js';
import { seedPlaceholderPlans } from './modules/billing/plans.repository.js';
import { MongooseInvoiceRepository } from './modules/billing/invoice.repository.js';
import {
  amountInWordsINR,
  calculateInvoiceLines,
  InvoiceService,
} from './modules/billing/invoice.service.js';
import {
  MongooseInvoiceSettingsProvider,
  UnconfiguredInvoiceSettingsProvider,
  type InvoiceCompanySettings,
} from './modules/billing/invoice-settings.repository.js';
import { MongoosePaymentsRepository } from './modules/billing/payments.repository.js';
import { PaymentsService } from './modules/billing/payments.service.js';
import { MongooseLedgerRepository } from './modules/wallet/ledger.repository.js';
import { LedgerService } from './modules/wallet/ledger.service.js';
import { createPartnerTopupRouter } from './modules/wallet/topup.routes.js';
import { MongooseTopupRepository } from './modules/wallet/topup.repository.js';
import { PartnerTopupService } from './modules/wallet/topup.service.js';
import { createAdminTopupRouter } from './modules/wallet/admin-topup.routes.js';
import { AdminTopupReviewService } from './modules/wallet/topup-review.service.js';
import { AdminWalletAdjustmentService } from './modules/wallet/adjustment.service.js';
import { createAdminWalletAdjustmentRouter } from './modules/wallet/admin-adjustment.routes.js';
import { createPartnerWalletStatementRouter } from './modules/wallet/statement.routes.js';
import { PartnerWalletStatementService } from './modules/wallet/statement.service.js';
import { createAdminWalletLedgerRouter } from './modules/wallet/admin-ledger.routes.js';
import { MongooseWalletReconciliationRepository } from './modules/wallet/reconciliation.repository.js';
import { up as migrateTopupRequests } from '../migrations/20261127000016-topup-requests.js';
import { up as migrateTopupReviewTemplates } from '../migrations/20261127000017-topup-review-email-templates.js';
import { up as migrateWalletReconciliation } from '../migrations/20261128000018-wallet-reconciliation-alerts.js';
import { up as migrateCatalogueOrders } from '../migrations/20261128000019-catalogue-customers-orders.js';
import { up as migrateCatalogueReviewGate } from '../migrations/20261128000020-catalogue-service-review-gate.js';
import { up as migrateOrderDraftIdempotency } from '../migrations/20261128000021-order-draft-idempotency.js';
import { up as migrateOrderSubmitIdempotency } from '../migrations/20261128000022-order-submit-idempotency.js';
import { up as migrateOrderQueue } from '../migrations/20261128000023-order-queue.js';
import { up as migrateCustomerStatusLinks } from '../migrations/20261128000024-customer-status-links.js';
import { up as migrateOrderInvoiceUnique } from '../migrations/20261130000025-order-invoice-uniqueness.js';
import { up as migrateOrderNotifications } from '../migrations/20261130000026-order-notifications.js';
import { up as migrateOrderNotificationEmailIdempotency } from '../migrations/20261130000027-order-notification-email-idempotency.js';
import { up as migrateCatalogueReleases } from '../migrations/20261201000028-catalogue-releases.js';
import { up as migrateCatalogueReleaseChain } from '../migrations/20261201000029-catalogue-release-chain.js';
import { up as migrateServiceDeliverables } from '../migrations/20261202000030-service-deliverables-checklists.js';
import { up as migrateCrmModels } from '../migrations/20261203000031-crm-leads-activities-reminders.js';
import { up as migrateCustomerImportIdempotency } from '../migrations/20261204000032-customer-import-idempotency.js';
import { up as migrateLeadCustomerConversion } from '../migrations/20261205000033-lead-customer-conversion.js';
import { up as migrateCrmReminderDelivery } from '../migrations/20261206000034-crm-reminder-delivery.js';
import { up as migrateCrmRecurrence } from '../migrations/20261207000035-crm-recurring-service-handoffs.js';
import { up as migrateCommissionPayoutModels } from '../migrations/20261207000036-commission-payout-models.js';
import { up as migrateCommissionReversalLink } from '../migrations/20261208000037-commission-reversal-ledger-link.js';
import { createAdminCatalogueRouter } from './modules/catalogue/admin.routes.js';
import { createAdminServiceFormsRouter } from './modules/catalogue/forms.routes.js';
import { MongooseCatalogueImportRepository } from './modules/catalogue/import.repository.js';
import {
  CatalogueImportService,
  parseCatalogueImport,
} from './modules/catalogue/import.service.js';
import { createPartnerCustomersRouter } from './modules/orders/customers.routes.js';
import { createPartnerLeadsRouter } from './modules/crm/leads.routes.js';
import { createPartnerRemindersRouter } from './modules/crm/reminders.routes.js';
import { createAdminRecurrenceRouter } from './modules/crm/recurrence.routes.js';
import { createPartnerCrmDashboardRouter } from './modules/crm/dashboard.routes.js';
import { MongooseCrmDashboardRepository } from './modules/crm/dashboard.repository.js';
import { MongooseRecurrenceRepository } from './modules/crm/recurrence.repository.js';
import { RecurrenceHandoffModel, RecurrenceSettingsModel } from './modules/crm/models.js';
import { dispatchCustomerReminders } from './modules/crm/reminders.repository.js';
import { ReminderModel, ReminderNotificationModel } from './modules/crm/models.js';
import { LeadActivityModel, LeadModel } from './modules/crm/models.js';
import { createPartnerOrderDraftsRouter } from './modules/orders/drafts.routes.js';
import { MongooseOrderDraftRepository } from './modules/orders/drafts.repository.js';
import { MongooseOrderSubmissionRepository } from './modules/orders/submission.repository.js';
import { createAdminOrderQueueRouter } from './modules/orders/admin-queue.routes.js';
import { MongooseOrderQueueRepository } from './modules/orders/queue.repository.js';
import { createOrderProcessingRouter } from './modules/orders/processing.routes.js';
import { MongooseOrderProcessingRepository } from './modules/orders/processing.repository.js';
import { createOrderDetailsRouter } from './modules/orders/details.routes.js';
import { MongooseOrderDetailsRepository } from './modules/orders/details.repository.js';
import { createCustomerStatusLinksRouter } from './modules/orders/status-links.routes.js';
import { MongooseCustomerStatusLinksRepository } from './modules/orders/status-links.repository.js';
import { CustomerStatusLinkModel } from './modules/orders/status-links.models.js';
import { hashCustomerStatusToken } from './modules/orders/status-links.logic.js';
import { CustomerModel, OrderEventModel, OrderModel } from './modules/orders/models.js';
import {
  MongooseOrderNotificationRepository,
  OrderNotificationModel,
} from './modules/notifications/order-notifications.js';
import { createOrderNotificationsRouter } from './modules/notifications/order-notifications.routes.js';
import {
  ServiceCategoryModel,
  ServiceFormModel,
  ServiceModel,
  ServiceDocumentModel,
  CatalogueReleaseModel,
} from './modules/catalogue/models.js';
import { walletModelsFor } from './modules/wallet/models.js';
import {
  LedgerEntryModel,
  TopupRequestModel,
  WalletModel,
  WalletReconciliationAlertModel,
} from './modules/wallet/models.js';
import {
  MongooseActivationGate,
  MongoosePartnerActivationRepository,
} from './modules/partners/activation.repository.js';
import { PartnerActivationModel } from './modules/partners/activation.models.js';
import { createPartnerInvoicesRouter } from './modules/billing/partner-invoices.routes.js';
import { createAdminInvoicesRouter } from './modules/billing/admin-invoices.routes.js';
import { createAdminCommissionsRouter } from './modules/commissions/admin.routes.js';
import { CommissionEntryModel, CommissionRuleModel } from './modules/commissions/models.js';
import { MongooseCommissionEngineRepository } from './modules/commissions/engine.repository.js';
import { createPartnerCommissionsRouter } from './modules/commissions/partner.routes.js';
import { MongoosePartnerCommissionRepository } from './modules/commissions/partner.repository.js';
import { createAdminPayoutSettingsRouter } from './modules/commissions/payout-settings.routes.js';
import { MongoosePayoutRepository } from './modules/commissions/payout.repository.js';
import {
  PayoutBatchModel,
  PayoutItemModel,
  PayoutRequestModel,
} from './modules/commissions/models.js';
import { createPartnerPayoutRouter } from './modules/commissions/payout.routes.js';
import { MongoosePayoutBatchRepository } from './modules/commissions/payout-batch.repository.js';
import { createAdminPayoutBatchRouter } from './modules/commissions/payout-batch.routes.js';
import { ApplicationEmailTokenModel } from './modules/notifications/models.js';
import { up as migratePartnerCollections } from '../migrations/20261127000004-partners-kyc.js';
import { up as migratePayoutRequestIdempotency } from '../migrations/20261209000038-payout-request-idempotency.js';
import { up as migratePayoutBatchTemplate } from '../migrations/20261210000039-payout-batch-notification.js';

const databaseUrl =
  process.env.TEST_DATABASE_URL ??
  'mongodb://crm-root:local-only-mongo-root@127.0.0.1:27018/franchise_crm_test?directConnection=true&authSource=admin';
const redis = createClient({ url: process.env.REDIS_URL ?? 'redis://127.0.0.1:6379/15' });
redis.on('error', () => undefined);
let app = createApp();
let authRouter: ReturnType<typeof createAuthRouter>;
let testConnection: Connection;
let auditConnection: Connection | undefined;
let testAuditRole: string;
let testAuditUser: string;
let auditRepository: MongooseAuditRepository;
type ScopeTestRecord = { partnerId: Types.ObjectId; label: string };
const scopeTestSchema = new Schema<ScopeTestRecord>(
  {
    partnerId: { type: Schema.Types.ObjectId, required: true },
    label: { type: String, required: true },
  },
  { versionKey: false, collection: 'm1_scope_test_records' },
);
const ScopeTestModel = mongoose.models.ScopeTestRecord
  ? mongoose.model<ScopeTestRecord>('ScopeTestRecord')
  : mongoose.model<ScopeTestRecord>('ScopeTestRecord', scopeTestSchema);

beforeAll(async () => {
  await mongoose.connect(databaseUrl, { serverSelectionTimeoutMS: 5_000 });
  testConnection = mongoose.connection;
  const database = testConnection.db;
  if (!database) throw new Error('Test database connection is unavailable');
  await database.dropDatabase();
  await database.createCollection('audit_log');
  const suffix = randomUUID().replaceAll('-', '');
  testAuditRole = `auditAppender_${suffix}`;
  testAuditUser = `auditWriter_${suffix}`;
  await database.command({
    createRole: testAuditRole,
    privileges: [
      {
        resource: { db: database.databaseName, collection: 'audit_log' },
        actions: ['find', 'insert'],
      },
    ],
    roles: [],
  });
  await database.command({
    createUser: testAuditUser,
    pwd: 'local-only-audit-test-writer',
    roles: [{ role: testAuditRole, db: database.databaseName }],
  });

  const auditWriterUrl = new URL(databaseUrl);
  auditWriterUrl.username = testAuditUser;
  auditWriterUrl.password = 'local-only-audit-test-writer';
  auditWriterUrl.searchParams.set('authSource', database.databaseName);
  auditConnection = await mongoose
    .createConnection(auditWriterUrl.toString(), { serverSelectionTimeoutMS: 5_000 })
    .asPromise();
  auditRepository = new MongooseAuditRepository(auditConnection);

  await redis.connect();
  const config = loadConfig({ ...process.env, NODE_ENV: 'test' });
  const permissionResolver = new MongoosePermissionResolver();
  authRouter = createAuthRouter(
    new MongooseLoginUserRepository(),
    redis,
    config,
    new PasswordResetService(new MongoEmailOutbox(), config.APP_BASE_URL),
    permissionResolver,
  );
  app = createApp(authRouter, createCsrfProtection(redis), createAuthenticationProtection(redis), [
    createAuditRouter(auditRepository, permissionResolver),
    createPlansRouter(permissionResolver, auditRepository),
    createAdminCommissionsRouter(permissionResolver, auditRepository),
    createAdminCatalogueRouter(permissionResolver, auditRepository),
    createAdminServiceFormsRouter(permissionResolver, auditRepository),
    createPartnerCustomersRouter(permissionResolver, auditRepository, config.FIELD_ENCRYPTION_KEY),
    createPartnerLeadsRouter(permissionResolver, auditRepository),
    createPartnerRemindersRouter(permissionResolver, auditRepository),
    createPartnerOrderDraftsRouter(permissionResolver, auditRepository),
    createAdminOrderQueueRouter(permissionResolver, auditRepository),
    createOrderProcessingRouter(permissionResolver, auditRepository),
    createOrderDetailsRouter(
      permissionResolver,
      new MongooseOrderDetailsRepository({
        signPut: async (key) => `http://storage.test/${key}?upload=1`,
        signGet: async (key) => `http://storage.test/${key}?download=1`,
        objectExists: async () => false,
      }),
    ),
    createCustomerStatusLinksRouter(
      permissionResolver,
      auditRepository,
      new MongooseCustomerStatusLinksRepository(),
      config.APP_BASE_URL,
    ),
    createOrderNotificationsRouter(permissionResolver, auditRepository),
    createAdminIdentityRouter(permissionResolver, auditRepository),
    createPartnerProfileRouter(new MongoosePartnerProfileRepository(), auditRepository),
    createPartnerKycRouter(
      new PartnerKycService({
        signPut: async (key) => `http://storage.test/${key}?upload=1`,
        signGet: async (key) => `http://storage.test/${key}?download=1`,
        objectExists: async () => true,
      }),
    ),
    createPublicApplicationRouter(
      new PartnerApplicationService(
        new MongoosePartnerApplicationRepository(),
        new MongoEmailOutbox(),
        {
          signPut: async (key, contentType, size) =>
            `http://storage.test/${key}?type=${encodeURIComponent(contentType)}&size=${size}`,
        },
        'http://localhost:8080',
      ),
    ),
    createAdminPartnersRouter(permissionResolver, auditRepository),
    createPartnerSensitiveDataRouter(
      new PartnerSensitiveDataRepository(config.FIELD_ENCRYPTION_KEY),
      auditRepository,
    ),
    createAdminApplicationsRouter(
      new AdminApplicationsService(
        new MongooseAdminApplicationsRepository(),
        auditRepository,
        new MongoEmailOutbox(),
        {
          signGet: async (key) => `http://storage.test/${key}?download=1`,
          objectExists: async () => true,
        },
      ),
      permissionResolver,
    ),
    createPartnerHierarchyRouter(permissionResolver),
    createPartnerInvoicesRouter(permissionResolver),
    createAdminInvoicesRouter(permissionResolver, auditRepository),
    createPartnerTopupRouter(
      new PartnerTopupService(new MongooseTopupRepository(), {
        signPut: async (key) => `http://storage.test/${key}?upload=1`,
        objectExists: async () => true,
      }),
      permissionResolver,
    ),
    createPartnerWalletStatementRouter(new PartnerWalletStatementService(), permissionResolver),
    createAdminWalletLedgerRouter(new MongooseLedgerRepository(), permissionResolver),
    createAdminTopupRouter(
      new AdminTopupReviewService(
        {
          signPut: async (key) => `http://storage.test/${key}?upload=1`,
          signGet: async (key) => `http://storage.test/${key}?download=1`,
          objectExists: async () => true,
        },
        { enabledFor: async () => false },
        undefined,
        auditRepository,
      ),
      permissionResolver,
    ),
    createAdminWalletAdjustmentRouter(
      new AdminWalletAdjustmentService(
        undefined,
        { enabledFor: async () => false },
        auditRepository,
      ),
      permissionResolver,
    ),
    createPartnerInvitationsRouter(
      new PartnerInvitationsService(
        new MongoosePartnerInvitationsRepository(
          new (class implements PartnerIdQuotaRepository {
            async idQuota() {
              return null;
            }
          })(),
          new MongoEmailOutbox(),
          config.APP_BASE_URL,
        ),
        auditRepository,
      ),
      permissionResolver,
    ),
  ]);
});

afterAll(async () => {
  await auditConnection?.close();
  if (testConnection?.readyState === 1) {
    await testConnection.db?.command({ dropUser: testAuditUser }).catch(() => undefined);
    await testConnection.db?.command({ dropRole: testAuditRole }).catch(() => undefined);
    await testConnection.dropDatabase();
  }
  if (redis.isOpen) {
    await redis.flushDb();
    await redis.quit();
  }
  await mongoose.disconnect();
});

afterEach(async () => {
  const database = testConnection?.db;
  if (database) {
    await database.collection('settings').deleteMany({
      key: {
        $in: [
          'oa03_service_terms',
          'oa06_order_assignments',
          'oa08_order_operations',
          'invoice_company',
          'plan_terms',
          'finance_assignment',
        ],
      },
    });
    const notificationOrders = await OrderModel.find({ number: /^SYN-NOTIFY-/u })
      .select('_id')
      .lean()
      .exec();
    const notificationOrderIds = notificationOrders.map(({ _id }) => _id);
    if (notificationOrderIds.length) {
      await OrderNotificationModel.deleteMany({ orderId: { $in: notificationOrderIds } }).exec();
      await OrderEventModel.deleteMany({ orderId: { $in: notificationOrderIds } }).exec();
      await OrderModel.deleteMany({ _id: { $in: notificationOrderIds } }).exec();
    }
    const notificationCustomers = await CustomerModel.find({
      name: 'Synthetic Notification Customer',
      mobile: '0000000000',
    })
      .select('_id partnerId')
      .lean()
      .exec();
    const notificationPartnerIds = notificationCustomers.map(({ partnerId }) => partnerId);
    if (notificationPartnerIds.length) {
      await PartnerUserModel.deleteMany({ partnerId: { $in: notificationPartnerIds } }).exec();
      await CustomerModel.deleteMany({
        _id: { $in: notificationCustomers.map(({ _id }) => _id) },
      }).exec();
    }
    const notificationUsers = await UserModel.find({
      email: /^notification-(owner|admin|other)-.*@example\.test$/u,
    })
      .select('_id')
      .lean()
      .exec();
    const notificationUserIds = notificationUsers.map(({ _id }) => _id);
    await UserRoleModel.deleteMany({ userId: { $in: notificationUserIds } }).exec();
    await UserModel.deleteMany({ _id: { $in: notificationUserIds } }).exec();
    await RoleModel.deleteMany({ key: /^notification_(partner|admin)_/u }).exec();
    const statusOrders = await OrderModel.find({ number: /^SYN-STATUS-/u })
      .select('_id')
      .lean()
      .exec();
    const statusOrderIds = statusOrders.map(({ _id }) => _id);
    if (statusOrderIds.length) {
      await CustomerStatusLinkModel.deleteMany({ orderId: { $in: statusOrderIds } }).exec();
      await OrderEventModel.deleteMany({ orderId: { $in: statusOrderIds } }).exec();
      await OrderModel.deleteMany({ _id: { $in: statusOrderIds } }).exec();
    }
    const statusUsers = await UserModel.find({ email: /^status-link-.*@example\.test$/u })
      .select('_id')
      .lean()
      .exec();
    const statusUserIds = statusUsers.map(({ _id }) => _id);
    await UserRoleModel.deleteMany({ userId: { $in: statusUserIds } }).exec();
    await UserModel.deleteMany({ _id: { $in: statusUserIds } }).exec();
    await RoleModel.deleteMany({ key: /^status_link_/u }).exec();
  }
});

describe('API skeleton', () => {
  it('scopes centre counts and concurrent read markers and applies optional email preferences', async () => {
    const db = testConnection.db!;
    await migrateNotificationCentre(db);
    const user = await createTestUser('partner', 'synthetic-centre');
    const other = await createTestUser('partner', 'synthetic-centre-other');
    const partnerId = new Types.ObjectId();
    const own = new Types.ObjectId();
    const foreign = new Types.ObjectId();
    const deniable = createActor(
      { userId: other.id, kind: 'partner' },
      { partnerId: String(partnerId) },
    );
    const actor = createActor(
      { userId: user.id, kind: 'partner' },
      { partnerId: String(partnerId) },
    );
    let allowOrders = true;
    const resolver = {
      permissionsForUser: async () => new Set(allowOrders ? ['orders.view' as const] : []),
    };
    const support = new TicketsRepository(resolver, {
      objectExists: async () => false,
      signGet: async () => '',
      signPut: async () => '',
    });
    const api = express();
    api.use(express.json(), (req, res, next) => {
      if (req.header('x-test-user') === 'mine') res.locals.actor = actor;
      if (req.header('x-test-user') === 'other') res.locals.actor = deniable;
      next();
    });
    api.use(createNotificationCentreRouter(resolver, support));
    const items = db.collection('order_notifications');
    const emailRows = db.collection('email_outbox');
    const emailId = new Types.ObjectId();
    const securityId = new Types.ObjectId();
    const prefix = '/notification-centre';
    try {
      await items.insertMany(
        [
          { id: own, userId: user.id },
          { id: foreign, userId: other.id },
        ].map((row) => ({
          _id: row.id,
          userId: new Types.ObjectId(row.userId),
          partnerId,
          orderId: new Types.ObjectId(),
          eventId: new Types.ObjectId(),
          eventType: 'order_complete',
          orderNumber: 'SYN-ORDER-01',
          status: 'completed',
          title: 'Order completed',
          message: 'Synthetic update',
          createdAt: new Date(),
        })),
      );
      await request(api)
        .get(prefix + '/unread')
        .expect(401);
      await request(api)
        .get(prefix + '/unread')
        .set('x-test-user', 'mine')
        .expect(200, { unread: 1 });
      allowOrders = false;
      await request(api)
        .get(prefix)
        .set('x-test-user', 'mine')
        .expect(200, { items: [], unread: 0 });
      const mark = () =>
        request(api)
          .post(prefix + '/read')
          .set('x-test-user', 'mine')
          .send({
            items: [
              { source: 'orders', id: String(own) },
              { source: 'orders', id: String(foreign) },
            ],
          });
      await mark().expect(204);
      expect((await items.findOne({ _id: own }))?.readAt).toBeUndefined();
      allowOrders = true;
      await Promise.all([mark().expect(204), mark().expect(204)]);
      const readAt = (await items.findOne({ _id: own }))?.readAt;
      expect(readAt).toBeInstanceOf(Date);
      await mark().expect(204);
      expect((await items.findOne({ _id: own }))?.readAt).toEqual(readAt);
      expect((await items.findOne({ _id: foreign }))?.readAt).toBeUndefined();
      await request(api)
        .get(prefix + '/unread')
        .set('x-test-user', 'mine')
        .expect(200, { unread: 0 });
      await request(api)
        .put(prefix + '/preferences/orders')
        .set('x-test-user', 'mine')
        .send({ enabled: false })
        .expect(204);
      await request(api)
        .put(prefix + '/preferences/password_reset')
        .set('x-test-user', 'mine')
        .send({ enabled: false })
        .expect(400);
      await request(api)
        .get(prefix + '/preferences')
        .set('x-test-user', 'mine')
        .expect(200, { orders: false, support: true, kyc: true, payouts: true });
      await request(api)
        .get(prefix + '/preferences')
        .set('x-test-user', 'other')
        .expect(200, { orders: true, support: true, kyc: true, payouts: true });
      await emailRows.insertMany(
        [
          { id: emailId, key: 'order_complete' },
          { id: securityId, key: 'password_reset' },
        ].map((row, index) => ({
          _id: row.id,
          to: user.email,
          templateKey: row.key,
          data: {},
          status: 'pending',
          attempts: 0,
          createdAt: new Date(index),
          nextAttemptAt: new Date(0),
        })),
      );
      await deliverPendingEmail('smtp://127.0.0.1:1', 'crm@example.test');
      expect((await emailRows.findOne({ _id: emailId }))?.status).toBe('suppressed');
      await deliverPendingEmail('smtp://127.0.0.1:1', 'crm@example.test');
      expect(await emailRows.findOne({ _id: securityId })).toMatchObject({
        status: 'pending',
        attempts: 1,
      });
    } finally {
      await items.deleteMany({ _id: { $in: [own, foreign] } });
      await emailRows.deleteMany({ _id: { $in: [emailId, securityId] } });
      await UserModel.deleteMany({ _id: { $in: [user.id, other.id] } });
    }
  });

  it('scopes support tickets and private attachments, applies SLA, and deduplicates notifications', async () => {
    const db = testConnection.db!;
    await migrateSupportTickets(db);
    await migrateSupportTickets(db);
    const partnerId = new Types.ObjectId().toString();
    const actors = {
      partner: createActor(
        { kind: 'partner', userId: new Types.ObjectId().toString() },
        { partnerId },
      ),
      outsider: createActor(
        { kind: 'partner', userId: new Types.ObjectId().toString() },
        { partnerId: new Types.ObjectId().toString() },
      ),
      agent: createActor({
        kind: 'admin',
        userId: (await createTestUser('admin', 'synthetic-support-agent')).id,
      }),
      denied: createActor({ kind: 'admin', userId: new Types.ObjectId().toString() }),
    };
    await UserModel.updateOne({ _id: actors.agent.userId }, { $set: { totpEnabled: true } });
    const resolver = {
      permissionsForUser: async (id: string) =>
        new Set(
          id === actors.denied.userId
            ? []
            : (['support.view', 'support.manage', 'orders.view'] as const),
        ),
    };
    let uploaded = false;
    const signer = {
      objectExists: async () => uploaded,
      signPut: async () => 'https://storage.example.test/put',
      signGet: async () => 'https://storage.example.test/get',
    };
    const auditRows: unknown[] = [];
    function app(enabled: boolean) {
      const api = express();
      api.use(express.json());
      api.use((req, res, next) => {
        res.locals.actor = actors[req.header('x-test-actor') as keyof typeof actors];
        next();
      });
      const support = new TicketsRepository(resolver, signer, enabled, true);
      api.use(createNotificationCentreRouter(resolver, support));
      api.use(
        createTicketsRouter(resolver, support, {
          append: async (row) => {
            auditRows.push(row);
          },
          find: async () => ({ items: [], page: 1, pageSize: 20, total: 0 }),
        }),
      );
      return api;
    }
    const api = app(true);
    const orderId = new Types.ObjectId();
    const payload = {
      orderId: orderId.toString(),
      category: 'synthetic',
      subject: 'Synthetic subject',
      body: 'Synthetic private text',
      files: [{ contentType: 'application/pdf', size: 50 }],
    };
    const submit = (target = api) =>
      request(target)
        .post('/tickets')
        .set('x-test-actor', 'partner')
        .set('Idempotency-Key', 'synthetic-support-create')
        .send(payload);
    await submit().expect(423);
    await db.collection('settings').insertOne({
      key: 'support_ticket_policy',
      approved: true,
      needsReview: false,
      approvedAt: new Date(),
      approvedBy: actors.agent.userId,
      agents: [actors.agent.userId],
      categories: [{ key: 'synthetic', slaMinutes: 15 }],
      email: true,
    });
    try {
      await submit(app(false)).expect(423);
      expect(await db.collection('tickets').countDocuments()).toBe(0);
      await request(api).get('/admin/tickets').set('x-test-actor', 'denied').expect(403);
      await request(api).get('/admin/tickets').set('x-test-actor', 'partner').expect(403);
      await db.collection('orders').insertOne({
        _id: orderId,
        partnerId: new Types.ObjectId(actors.outsider.partnerId),
        status: 'submitted',
        number: 'SYN-SUPPORT-ORDER',
      });
      await submit().expect(404);
      await db
        .collection('orders')
        .updateOne({ _id: orderId }, { $set: { partnerId: new Types.ObjectId(partnerId) } });
      const results = await Promise.all([submit(), submit()]);
      for (const result of results) expect(result.status, JSON.stringify(result.body)).toBe(200);
      expect(results.filter((result) => result.body.replayed)).toHaveLength(1);
      const { id, messageId, uploads } = results[0]!.body;
      const record = await db.collection('tickets').findOne({ number: { $exists: true } });
      expect(+record!.slaDueAt - +record!.createdAt).toBe(900000);
      await request(api)
        .get('/tickets/' + id)
        .set('x-test-actor', 'outsider')
        .expect(404);
      const file =
        '/tickets/' + id + '/messages/' + messageId + '/attachments/' + uploads[0].id + '/url';
      await request(api).get(file).set('x-test-actor', 'partner').expect(404);
      uploaded = true;
      await request(api).get(file).set('x-test-actor', 'outsider').expect(404);
      await request(api)
        .get(file)
        .set('x-test-actor', 'partner')
        .expect(200, { url: 'https://storage.example.test/get' });
      const detail = await request(api)
        .get('/tickets/' + id)
        .set('x-test-actor', 'partner')
        .expect(200);
      expect(detail.body.order).toEqual({ number: 'SYN-SUPPORT-ORDER' });
      expect(detail.text).not.toContain('support/');
      expect(detail.text).not.toContain(actors.partner.userId);
      const patch = (body: object) =>
        request(api)
          .patch('/admin/tickets/' + id)
          .set('x-test-actor', 'agent')
          .send(body);
      await patch({ status: 'resolved' }).expect(409);
      await patch({ status: 'in_progress', assignedTo: actors.denied.userId }).expect(400);
      await patch({ status: 'in_progress' }).expect(409);
      await patch({ status: 'in_progress', assignedTo: actors.agent.userId }).expect(200);
      await patch({ status: 'resolved' }).expect(200);
      expect(await db.collection('support_notifications').countDocuments()).toBe(1);
      await request(api)
        .get('/notification-centre/unread')
        .set('x-test-actor', 'agent')
        .expect(200, { unread: 1 });
      await request(app(false))
        .get('/notification-centre/unread')
        .set('x-test-actor', 'agent')
        .expect(200, { unread: 0 });
      const notice = await db.collection<{ _id: string }>('support_notifications').findOne({});
      await request(api)
        .post('/notification-centre/read')
        .set('x-test-actor', 'agent')
        .send({ items: [{ source: 'support', id: notice!._id }] })
        .expect(204);
      await request(api)
        .get('/notification-centre/unread')
        .set('x-test-actor', 'agent')
        .expect(200, { unread: 0 });

      const outbox = await EmailOutboxModel.find({ templateKey: 'support_ticket_update' }).lean();
      expect(outbox).toHaveLength(1);
      expect(outbox[0]?.data ?? {}).toEqual({});
      expect(JSON.stringify(auditRows)).not.toContain(payload.subject);
    } finally {
      await db.collection('settings').deleteOne({ key: 'support_ticket_policy' });
      await EmailOutboxModel.deleteMany({ templateKey: 'support_ticket_update' });
      await db.collection('orders').deleteOne({ _id: orderId });
    }
  });

  it('keeps catalogue release history append-only for an application-scoped Mongo role', async () => {
    const database = testConnection.db;
    if (!database) throw new Error('Test database is unavailable');
    await migrateCatalogueReleases(database);
    await migrateCatalogueReleaseChain(database);
    const suffix = randomUUID().replaceAll('-', '');
    const role = `catalogueAppender_${suffix}`;
    const username = `catalogueWriter_${suffix}`;
    const password = 'local-only-catalogue-test-writer';
    await database.command({
      createRole: role,
      privileges: [
        {
          resource: { db: database.databaseName, collection: 'catalogue_releases' },
          actions: ['find', 'insert'],
        },
      ],
      roles: [],
    });
    await database.command({
      createUser: username,
      pwd: password,
      roles: [{ role, db: database.databaseName }],
    });
    const restrictedUrl = new URL(databaseUrl);
    restrictedUrl.username = username;
    restrictedUrl.password = password;
    restrictedUrl.searchParams.set('authSource', database.databaseName);
    const restrictedConnection = await mongoose
      .createConnection(restrictedUrl.toString(), { serverSelectionTimeoutMS: 5_000 })
      .asPromise();
    const contentHash = `synthetic-${suffix}`;
    try {
      const history = restrictedConnection.db?.collection('catalogue_releases');
      if (!history) throw new Error('Restricted catalogue history connection is unavailable');
      await history.insertOne({
        contentHash,
        parentHash: `test-${suffix}`,
        categoryKeys: ['synthetic-test-category'],
        serviceKeys: ['synthetic-test-service'],
        addedKeys: ['synthetic-test-service'],
        changedKeys: [],
        removedKeys: [],
        createdAt: new Date(),
      });
      await expect(history.findOne({ contentHash })).resolves.toMatchObject({ contentHash });
      await expect(
        history.updateOne({ contentHash }, { $set: { contentHash: 'synthetic-mutated' } }),
      ).rejects.toMatchObject({ code: 13 });
      await expect(history.deleteOne({ contentHash })).rejects.toMatchObject({ code: 13 });
    } finally {
      await restrictedConnection.close();
      await database.collection('catalogue_releases').deleteOne({ contentHash });
      await database.command({ dropUser: username }).catch(() => undefined);
      await database.command({ dropRole: role }).catch(() => undefined);
    }
  });

  it('imports synthetic catalogue drafts idempotently and appends changed form versions', async () => {
    const database = testConnection.db;
    if (!database) throw new Error('Test database is unavailable');
    await migrateCatalogueOrders(database);
    const legacyServiceId = new Types.ObjectId();
    await database.collection('services').insertOne({
      _id: legacyServiceId,
      categoryId: new Types.ObjectId(),
      key: `synthetic-legacy-service-${randomUUID()}`,
      name: 'SYNTHETIC- legacy service',
      description: 'SYNTHETIC- migration fixture',
      pricePaise: 1,
      gstRateBp: 0,
      tatHours: 1,
    });
    await migrateServiceDeliverables(database);
    await migrateServiceDeliverables(database);
    expect(await database.collection('services').findOne({ _id: legacyServiceId })).toMatchObject({
      deliverables: [],
    });
    await database.collection('services').deleteOne({ _id: legacyServiceId });
    await migrateCatalogueReleases(database);
    await migrateCatalogueReleaseChain(database);
    const suffix = randomUUID().replaceAll('-', '').slice(0, 10);
    const categoryKey = `synthetic-category-${suffix}`;
    const serviceKey = `synthetic-service-${suffix}`;
    const docType = `synthetic-proof-${suffix}`;
    const replacementServiceKey = `synthetic-service-replacement-${suffix}`;
    const visibilityPlan = await PlanModel.create({
      key: `synthetic-plan-${suffix}`,
      name: 'SYNTHETIC- visibility plan',
      tier: 'retailer',
      priceMinPaise: 0,
      priceMaxPaise: 0,
      idQuota: 1,
      gstRateBp: 0,
      active: true,
      needsReview: false,
    });
    const document = {
      category: { key: categoryKey, name: 'Synthetic import category', sortOrder: 900 },
      services: [
        {
          key: serviceKey,
          name: 'Synthetic import service',
          description: 'Synthetic importer fixture only',
          pricePaise: 12_345,
          gstRateBp: 1_800,
          tatHours: 24,
          deliverables: ['SYNTHETIC- output checklist'],
          allowedPlanKeys: [visibilityPlan.key],
          form: {
            sections: [
              {
                id: 'details',
                title: 'Details',
                fields: [{ id: 'applicant_name', type: 'text', label: 'Applicant name' }],
              },
            ],
          },
          documents: [{ docType, required: true, helpText: 'Synthetic file only' }],
        },
      ],
    };
    const importer = new MongooseCatalogueImportRepository();
    const service = new CatalogueImportService(importer);
    const releaseHashes: string[] = [];
    const concurrentServiceKeys: string[] = [];
    const concurrentCategoryKeys: string[] = [];
    try {
      const source = JSON.stringify(document);
      const file = { fileName: `${serviceKey}.yaml`, source };
      const missingPlanVisibility = structuredClone(document);
      missingPlanVisibility.services[0].allowedPlanKeys = ['synthetic-unconfigured-plan'];
      await expect(
        service.runFiles([
          { fileName: 'synthetic-invalid-plan.yml', source: JSON.stringify(missingPlanVisibility) },
        ]),
      ).rejects.toThrow('CATALOGUE_PLAN_VISIBILITY_INVALID');
      expect(await ServiceCategoryModel.countDocuments({ key: categoryKey })).toBe(0);
      const preview = await service.runFiles([file]);
      releaseHashes.push(preview.releaseHash);
      expect(preview.mode).toBe('dry-run');
      expect(preview.diff.added).toContain(serviceKey);
      expect(await ServiceCategoryModel.countDocuments({ key: categoryKey })).toBe(0);
      expect(await CatalogueReleaseModel.countDocuments({ contentHash: preview.releaseHash })).toBe(
        0,
      );
      const applied = await service.runFiles([file], { mode: 'apply' });
      releaseHashes.push(applied.releaseHash);
      expect(applied.applied).toMatchObject({ applied: true, noOp: false });
      const replay = await service.runFiles([file], { mode: 'apply' });
      expect(replay.applied).toMatchObject({ applied: true, noOp: true });
      expect(await ServiceCategoryModel.countDocuments({ key: categoryKey })).toBe(1);
      expect(await CatalogueReleaseModel.countDocuments({ contentHash: preview.releaseHash })).toBe(
        1,
      );

      const movedCategory = structuredClone(document);
      movedCategory.category.key = `synthetic-moved-category-${suffix}`;
      movedCategory.category.name = 'SYNTHETIC- moved category';
      concurrentCategoryKeys.push(movedCategory.category.key);
      const movedPreview = await service.runFiles([
        { fileName: 'synthetic-moved-category.yml', source: JSON.stringify(movedCategory) },
      ]);
      releaseHashes.push(movedPreview.releaseHash);
      expect(movedPreview.diff.changed).toContain(serviceKey);
      expect(movedPreview.diff.added).toContain(`category:${movedCategory.category.key}`);
      await service.runFiles(
        [{ fileName: 'synthetic-moved-category.yml', source: JSON.stringify(movedCategory) }],
        { mode: 'apply' },
      );
      const movedService = await ServiceModel.findOne({ key: serviceKey }).lean().exec();
      const movedCategoryRecord = await ServiceCategoryModel.findOne({
        key: movedCategory.category.key,
      })
        .lean()
        .exec();
      expect(String(movedService?.categoryId)).toBe(String(movedCategoryRecord?._id));
      const importedService = await ServiceModel.findOne({ key: serviceKey }).lean().exec();
      expect(importedService).toMatchObject({
        active: false,
        needsReview: true,
        deliverables: ['SYNTHETIC- output checklist'],
      });
      expect(importedService?.allowedPlanIds.map(String)).toEqual([String(visibilityPlan._id)]);
      expect(await ServiceFormModel.countDocuments({ serviceId: importedService?._id })).toBe(1);
      expect(await ServiceDocumentModel.countDocuments({ serviceId: importedService?._id })).toBe(
        1,
      );

      const revised = structuredClone(document);
      revised.services[0].form.sections[0].fields[0].label = 'Revised synthetic label';
      revised.services[0].name = 'Revised synthetic import service';
      const revisedImport = await service.importFile(JSON.stringify(revised));
      releaseHashes.push(revisedImport.releaseHash);
      expect(await ServiceFormModel.countDocuments({ serviceId: importedService?._id })).toBe(2);
      const versions = await ServiceFormModel.find({ serviceId: importedService?._id })
        .sort({ version: 1 })
        .lean()
        .exec();
      expect(versions.map((form) => form.version)).toEqual([1, 2]);
      expect(versions.map((form) => form.published)).toEqual([false, false]);
      expect(
        await ServiceModel.findOne({ key: serviceKey })
          .lean()
          .then((row) => row?.name),
      ).toBe('Revised synthetic import service');

      revised.services[0].documents = [];
      const checklistImport = await service.importFile(JSON.stringify(revised));
      releaseHashes.push(checklistImport.releaseHash);
      expect(
        await ServiceDocumentModel.countDocuments({
          serviceId: importedService?._id,
          archivedAt: { $exists: false },
        }),
      ).toBe(0);
      expect(
        await ServiceDocumentModel.countDocuments({
          serviceId: importedService?._id,
          archivedAt: { $exists: true },
        }),
      ).toBe(1);

      const replacement = structuredClone(document);
      replacement.services[0].key = replacementServiceKey;
      replacement.services[0].name = 'SYNTHETIC- replacement service';
      const replacementImport = await service.importFile(JSON.stringify(replacement));
      releaseHashes.push(replacementImport.releaseHash);
      expect(replacementImport.diff.removed).toContain(serviceKey);
      expect(await ServiceModel.findOne({ key: serviceKey }).lean().exec()).toMatchObject({
        active: false,
        needsReview: true,
        allowedPlanIds: [],
      });
      expect(
        (await ServiceModel.findOne({ key: serviceKey }).lean().exec())?.archivedAt,
      ).toBeInstanceOf(Date);

      const rollbackA = structuredClone(document);
      rollbackA.category.key = `${categoryKey}-rollback-a`;
      rollbackA.services[0].key = `${serviceKey}-rollback-a`;
      const rollbackB = structuredClone(document);
      rollbackB.category.key = `${categoryKey}-rollback-b`;
      rollbackB.services[0].key = `${serviceKey}-rollback-b`;
      const failingRepository = new MongooseCatalogueImportRepository((index) => {
        if (index === 0) throw new Error('SYNTHETIC_FORCED_IMPORT_FAILURE');
      });
      const failingService = new CatalogueImportService(failingRepository);
      await expect(
        failingService.runFiles(
          [
            { fileName: 'synthetic-a.yml', source: JSON.stringify(rollbackA) },
            { fileName: 'synthetic-b.yml', source: JSON.stringify(rollbackB) },
          ],
          { mode: 'apply' },
        ),
      ).rejects.toThrow('SYNTHETIC_FORCED_IMPORT_FAILURE');
      expect(
        await ServiceCategoryModel.countDocuments({
          key: { $in: [rollbackA.category.key, rollbackB.category.key] },
        }),
      ).toBe(0);
      expect(
        await ServiceModel.countDocuments({
          key: { $in: [rollbackA.services[0].key, rollbackB.services[0].key] },
        }),
      ).toBe(0);

      const firstOperatorRelease = structuredClone(document);
      firstOperatorRelease.category.key = `synthetic-first-operator-${suffix}`;
      firstOperatorRelease.services[0].key = `synthetic-first-service-${suffix}`;
      const staleOperatorRelease = structuredClone(document);
      staleOperatorRelease.category.key = `synthetic-stale-operator-${suffix}`;
      staleOperatorRelease.services[0].key = `synthetic-stale-service-${suffix}`;
      concurrentCategoryKeys.push(
        firstOperatorRelease.category.key,
        staleOperatorRelease.category.key,
      );
      concurrentServiceKeys.push(
        firstOperatorRelease.services[0].key,
        staleOperatorRelease.services[0].key,
      );
      const firstOperatorSource = JSON.stringify(firstOperatorRelease);
      const staleOperatorSource = JSON.stringify(staleOperatorRelease);
      const stalePreview = await service.runFiles([
        { fileName: 'synthetic-stale-operator.yml', source: staleOperatorSource },
      ]);
      const firstPreview = await service.runFiles([
        { fileName: 'synthetic-first-operator.yml', source: firstOperatorSource },
      ]);
      releaseHashes.push(stalePreview.releaseHash, firstPreview.releaseHash);
      const appliedFirstOperator = await service.runFiles(
        [{ fileName: 'synthetic-first-operator.yml', source: firstOperatorSource }],
        { mode: 'apply' },
      );
      expect(appliedFirstOperator.applied).toMatchObject({ applied: true });
      await expect(
        importer.applyRelease({
          documents: [parseCatalogueImport(staleOperatorSource, 'synthetic-stale-operator.yml')],
          releaseHash: stalePreview.releaseHash,
          diff: stalePreview.diff,
        }),
      ).rejects.toThrow('CATALOGUE_RELEASE_CONFLICT');
      expect(await ServiceModel.countDocuments({ key: staleOperatorRelease.services[0].key })).toBe(
        0,
      );

      const concurrentA = structuredClone(document);
      concurrentA.category.key = `synthetic-concurrent-a-${suffix}`;
      concurrentA.services[0].key = `synthetic-concurrent-service-a-${suffix}`;
      const concurrentB = structuredClone(document);
      concurrentB.category.key = `synthetic-concurrent-b-${suffix}`;
      concurrentB.services[0].key = `synthetic-concurrent-service-b-${suffix}`;
      concurrentCategoryKeys.push(concurrentA.category.key, concurrentB.category.key);
      concurrentServiceKeys.push(concurrentA.services[0].key, concurrentB.services[0].key);
      const concurrentSourceA = JSON.stringify(concurrentA);
      const concurrentSourceB = JSON.stringify(concurrentB);
      const [concurrentPreviewA, concurrentPreviewB] = await Promise.all([
        service.runFiles([{ fileName: 'synthetic-concurrent-a.yml', source: concurrentSourceA }]),
        service.runFiles([{ fileName: 'synthetic-concurrent-b.yml', source: concurrentSourceB }]),
      ]);
      releaseHashes.push(concurrentPreviewA.releaseHash, concurrentPreviewB.releaseHash);
      const concurrentResults = await Promise.allSettled([
        importer.applyRelease({
          documents: [parseCatalogueImport(concurrentSourceA, 'synthetic-concurrent-a.yml')],
          releaseHash: concurrentPreviewA.releaseHash,
          diff: concurrentPreviewA.diff,
        }),
        importer.applyRelease({
          documents: [parseCatalogueImport(concurrentSourceB, 'synthetic-concurrent-b.yml')],
          releaseHash: concurrentPreviewB.releaseHash,
          diff: concurrentPreviewB.diff,
        }),
      ]);
      expect(concurrentResults.filter(({ status }) => status === 'fulfilled')).toHaveLength(1);
      expect(concurrentResults.filter(({ status }) => status === 'rejected')).toHaveLength(1);
      expect(concurrentResults.find(({ status }) => status === 'rejected')).toMatchObject({
        reason: expect.objectContaining({ message: 'CATALOGUE_RELEASE_CONFLICT' }),
      });
      expect(
        await ServiceModel.countDocuments({ key: { $in: concurrentServiceKeys.slice(-2) } }),
      ).toBe(1);
    } finally {
      const importedService = await ServiceModel.findOne({ key: serviceKey }).lean().exec();
      if (importedService) {
        await ServiceFormModel.deleteMany({ serviceId: importedService._id }).exec();
        await ServiceDocumentModel.deleteMany({ serviceId: importedService._id }).exec();
        await ServiceModel.deleteOne({ _id: importedService._id }).exec();
      }
      await ServiceCategoryModel.deleteOne({ key: categoryKey }).exec();
      const replacementService = await ServiceModel.findOne({ key: replacementServiceKey })
        .lean()
        .exec();
      if (replacementService) {
        await ServiceFormModel.deleteMany({ serviceId: replacementService._id }).exec();
        await ServiceDocumentModel.deleteMany({ serviceId: replacementService._id }).exec();
        await ServiceModel.deleteOne({ _id: replacementService._id }).exec();
      }
      const concurrentServices = await ServiceModel.find({ key: { $in: concurrentServiceKeys } })
        .select('_id')
        .lean()
        .exec();
      const concurrentServiceIds = concurrentServices.map(({ _id }) => _id);
      await ServiceFormModel.deleteMany({ serviceId: { $in: concurrentServiceIds } }).exec();
      await ServiceDocumentModel.deleteMany({ serviceId: { $in: concurrentServiceIds } }).exec();
      await ServiceModel.deleteMany({ _id: { $in: concurrentServiceIds } }).exec();
      await ServiceCategoryModel.deleteMany({ key: { $in: concurrentCategoryKeys } }).exec();
      await PlanModel.deleteOne({ _id: visibilityPlan._id }).exec();
      if (releaseHashes.length)
        await CatalogueReleaseModel.deleteMany({ contentHash: { $in: releaseHashes } }).exec();
    }
  });

  it('records idempotent, actor-scoped order inbox items while keeping email closed without owner approvals', async () => {
    const database = testConnection.db;
    if (!database) throw new Error('Test database is unavailable');
    await migrateCatalogueOrders(database);
    await migrateOrderNotifications(database);
    await migrateOrderNotificationEmailIdempotency(database);
    const suffix = randomUUID().replaceAll('-', '').slice(0, 12);
    const partnerOwner = await createTestUser('partner', `notification-owner-${suffix}`);
    const assignedAdmin = await createTestUser('admin', `notification-admin-${suffix}`);
    const otherOwner = await createTestUser('partner', `notification-other-${suffix}`);
    const notificationRole = await RoleModel.create({
      key: `notification_partner_${suffix}`,
      name: 'Synthetic notification partner',
      kind: 'partner',
      permissions: ['orders.view'],
    });
    const templateRole = await RoleModel.create({
      key: `notification_admin_${suffix}`,
      name: 'Synthetic notification template editor',
      kind: 'admin',
      permissions: ['settings.manage'],
    });
    await UserRoleModel.create([
      { userId: partnerOwner.id, roleId: notificationRole._id },
      { userId: otherOwner.id, roleId: notificationRole._id },
      { userId: assignedAdmin.id, roleId: templateRole._id },
    ]);
    const partnerId = new Types.ObjectId();
    const customer = await CustomerModel.create({
      partnerId,
      name: 'Synthetic Notification Customer',
      mobile: '0000000000',
    });
    await PartnerUserModel.create({ partnerId, userId: partnerOwner.id, role: 'owner' });
    const order = await OrderModel.create({
      number: `SYN-NOTIFY-${suffix}`,
      partnerId,
      customerId: customer._id,
      serviceId: new Types.ObjectId(),
      formVersion: 1,
      formData: {},
      status: 'in_process',
      pricePaise: 100,
      gstPaise: 0,
      assignedTo: new Types.ObjectId(assignedAdmin.id),
    });
    const eventTypes = [
      'submitted',
      'assigned',
      'order_start',
      'order_query_raised',
      'order_query_answered',
      'order_complete',
      'order_reject',
      'order_cancel',
      'order_refunded',
    ];
    const events = await OrderEventModel.create(
      eventTypes.map((eventType) => ({
        orderId: order._id,
        partnerId,
        actorId: new Types.ObjectId(assignedAdmin.id),
        actorKind: 'admin' as const,
        eventType,
        fromStatus: 'assigned' as const,
        toStatus: 'in_process' as const,
        details: { secret: 'must-not-leak', queryAnswer: 'must-not-leak' },
      })),
    );
    const actor = createActor(
      { userId: partnerOwner.id, kind: 'partner' },
      { partnerId: String(partnerId) },
    );
    const adminActor = createActor({ userId: assignedAdmin.id, kind: 'admin' });
    const otherActor = createActor(
      { userId: otherOwner.id, kind: 'partner' },
      { partnerId: new Types.ObjectId().toHexString() },
    );
    const notifications = new MongooseOrderNotificationRepository(true);
    const session = await mongoose.startSession();
    try {
      await session.withTransaction(async () => {
        for (const event of events) await notifications.record(event._id, session);
      });
      await session.withTransaction(async () => {
        for (const event of events) await notifications.record(event._id, session);
      });
    } finally {
      await session.endSession();
    }
    expect(await OrderNotificationModel.countDocuments({ orderId: order._id })).toBe(
      eventTypes.length * 2,
    );
    expect(await notifications.list(actor)).toHaveLength(eventTypes.length);
    expect((await notifications.list(actor))[0]).toMatchObject({
      orderNumber: order.number,
      status: 'in_process',
    });
    expect(await notifications.list(adminActor)).toHaveLength(eventTypes.length);
    expect(await notifications.list(otherActor)).toHaveLength(0);
    const notificationApi = express();
    notificationApi.use(express.json());
    notificationApi.use((request, response, next) => {
      response.locals.actor = new Map([
        [partnerOwner.id, actor],
        [assignedAdmin.id, adminActor],
        [otherOwner.id, otherActor],
      ]).get(request.header('x-notification-actor') ?? '');
      next();
    });
    notificationApi.use(
      createOrderNotificationsRouter(
        new MongoosePermissionResolver(),
        auditRepository,
        notifications,
      ),
    );
    const partnerInbox = await request(notificationApi)
      .get('/notifications')
      .set('x-notification-actor', partnerOwner.id)
      .expect(200);
    expect(partnerInbox.body.items).toHaveLength(eventTypes.length);
    await request(notificationApi)
      .get('/notifications')
      .set('x-notification-actor', otherOwner.id)
      .expect(200)
      .expect(({ body }) => expect(body.items).toEqual([]));
    const templates = await request(notificationApi)
      .get('/admin/order-notification-templates')
      .set('x-notification-actor', assignedAdmin.id)
      .expect(200);
    expect(templates.body.items).toHaveLength(eventTypes.length);
    await request(notificationApi)
      .get('/admin/order-notification-templates')
      .set('x-notification-actor', partnerOwner.id)
      .expect(403);
    const serialized = JSON.stringify(await notifications.list(actor));
    expect(serialized).not.toMatch(
      /Synthetic Customer|0000000000|must-not-leak|secret|queryAnswer/iu,
    );
    const ids = (await notifications.list(actor)).map(({ id }) => id);
    await notifications.markRead(actor, ids);
    await notifications.markRead(otherActor, ids);
    expect((await notifications.list(actor))[0]?.readAt).toBeTruthy();
    expect((await notifications.list(adminActor))[0]?.readAt).toBeNull();
    expect(await EmailOutboxModel.countDocuments({ templateKey: /^order_/u })).toBe(0);
    const approverId = new Types.ObjectId();
    await database.collection('settings').insertMany(
      ['oa03_service_terms', 'oa06_order_assignments', 'oa08_order_operations'].map((key) => ({
        key,
        approved: true,
        approvedBy: approverId,
        approvedAt: new Date(),
      })),
    );
    await EmailTemplateModel.updateOne(
      { key: 'order_submitted' },
      { $set: { enabled: true } },
    ).exec();
    const emailRepository = new MongooseOrderNotificationRepository(true);
    const sessionForEmail = await mongoose.startSession();
    try {
      await sessionForEmail.withTransaction(async () => {
        await emailRepository.record(events[0]!._id, sessionForEmail);
      });
      await sessionForEmail.withTransaction(async () => {
        await emailRepository.record(events[0]!._id, sessionForEmail);
      });
    } finally {
      await sessionForEmail.endSession();
    }
    expect(await EmailOutboxModel.countDocuments({ dedupeKey: /^order-event:/u })).toBe(2);
    const orderMessages = await EmailOutboxModel.find({ dedupeKey: /^order-event:/u })
      .lean()
      .exec();
    expect(
      orderMessages.every(
        (message) =>
          message.data === undefined || JSON.stringify(message.data).includes(order.number),
      ),
    ).toBe(true);
    await EmailOutboxModel.deleteMany({ dedupeKey: /^order-event:/u }).exec();
    await EmailTemplateModel.updateOne(
      { key: 'order_submitted' },
      { $set: { enabled: false } },
    ).exec();
    await OrderNotificationModel.deleteMany({ orderId: order._id }).exec();
    await OrderEventModel.deleteMany({ orderId: order._id }).exec();
    await OrderModel.deleteOne({ _id: order._id }).exec();
    await CustomerModel.deleteOne({ _id: customer._id }).exec();
    await PartnerUserModel.deleteMany({ partnerId }).exec();
    await UserRoleModel.deleteMany({
      userId: {
        $in: [partnerOwner.id, assignedAdmin.id, otherOwner.id].map((id) => new Types.ObjectId(id)),
      },
    }).exec();
    await RoleModel.deleteMany({ _id: { $in: [notificationRole._id, templateRole._id] } }).exec();
    await UserModel.deleteMany({
      _id: {
        $in: [partnerOwner.id, assignedAdmin.id, otherOwner.id].map((id) => new Types.ObjectId(id)),
      },
    }).exec();
  });

  it('creates the CRM collections and indexes idempotently', async () => {
    const database = testConnection.db;
    if (!database) throw new Error('Test database is unavailable');
    await migrateCrmModels(database);
    await migrateCrmModels(database);
    const collections = await database.listCollections().toArray();
    expect(collections.map((collection) => collection.name)).toEqual(
      expect.arrayContaining(['leads', 'lead_activities', 'reminders']),
    );
    const leadIndexes = await database.collection('leads').indexes();
    expect(leadIndexes.map((index) => index.name)).toEqual(
      expect.arrayContaining([
        'leads_partner_created',
        'leads_partner_stage',
        'leads_partner_owner_stage',
        'leads_partner_followup',
      ]),
    );
    expect((await database.collection('reminders').indexes()).map((index) => index.name)).toContain(
      'reminders_customer_kind_due_unique',
    );
    await migrateCustomerImportIdempotency(database);
    await migrateCustomerImportIdempotency(database);
    expect(
      (await database.collection('customer_imports').indexes()).map((index) => index.name),
    ).toContain('customer_import_partner_hash_unique');
    await migrateLeadCustomerConversion(database);
    await migrateLeadCustomerConversion(database);
    expect((await database.collection('customers').indexes()).map((index) => index.name)).toContain(
      'customers_partner_source_lead_unique',
    );
    await migrateCrmReminderDelivery(database);
    await migrateCrmReminderDelivery(database);
    await migrateCrmRecurrence(database);
    await migrateCrmRecurrence(database);
    expect(
      (await database.collection('crm_reminder_notifications').indexes()).map(
        (index) => index.name,
      ),
    ).toEqual(
      expect.arrayContaining([
        'crm_reminder_notifications_user_reminder_unique',
        'crm_reminder_notifications_inbox',
      ]),
    );
    expect(
      (await database.collection('crm_recurrence_settings').indexes()).map((index) => index.name),
    ).toContain('crm_recurrence_service_unique');
    expect(
      (await database.collection('crm_recurrence_handoffs').indexes()).map((index) => index.name),
    ).toContain('crm_recurrence_source_unique');
  });

  it('creates commission and payout model collections, indexes, and role grants idempotently', async () => {
    const database = testConnection.db;
    if (!database) throw new Error('Test database is unavailable');
    expect(loadConfig({}).COMMISSIONS_ENABLED).toBe(false);
    await database.command({ createRole: 'crmApplication', privileges: [], roles: [] });
    try {
      await migrateCommissionPayoutModels(database);
      await migrateCommissionPayoutModels(database);
      await migrateCommissionReversalLink(database);
      await migrateCommissionReversalLink(database);
      await migratePayoutRequestIdempotency(database);
      await migratePayoutRequestIdempotency(database);
      const collections = await database.listCollections().toArray();
      expect(collections.map(({ name }) => name)).toEqual(
        expect.arrayContaining([
          'commission_rules',
          'commission_entries',
          'payout_requests',
          'payout_batches',
          'payout_items',
        ]),
      );
      const expectedIndexes: Record<string, string[]> = {
        commission_rules: [
          'commission_rules_active_scope_validity',
          'commission_rules_resolution_candidates',
        ],
        commission_entries: [
          'commission_entries_order_partner_level_unique',
          'commission_entries_partner_status_created',
          'commission_entries_reversal_ledger_unique',
        ],
        payout_requests: [
          'payout_requests_partner_status_created',
          'payout_requests_partner_idempotency_unique',
        ],
        payout_batches: ['payout_batches_status_created'],
        payout_items: ['payout_items_request_unique', 'payout_items_batch_request'],
      };
      for (const [collection, indexNames] of Object.entries(expectedIndexes)) {
        expect((await database.collection(collection).indexes()).map(({ name }) => name)).toEqual(
          expect.arrayContaining(indexNames),
        );
      }
      const roleInfo = await database.command({
        rolesInfo: 'crmApplication',
        showPrivileges: true,
      });
      const privileges = roleInfo.roles[0]?.privileges ?? [];
      expect(
        privileges
          .filter((privilege) => privilege.resource.db === database.databaseName)
          .map((privilege) => privilege.resource.collection),
      ).toEqual(
        expect.arrayContaining([
          'commission_rules',
          'commission_entries',
          'payout_requests',
          'payout_batches',
          'payout_items',
        ]),
      );
      for (const privilege of privileges.filter(
        (entry) => expectedIndexes[entry.resource.collection as keyof typeof expectedIndexes],
      ))
        expect(privilege.actions).toEqual(expect.arrayContaining(['find', 'insert', 'update']));
    } finally {
      await database.command({ dropRole: 'crmApplication' }).catch(() => undefined);
    }
  });

  it('manages inactive commission drafts and previews synthetic amounts without creating entries', async () => {
    await seedRoles();
    const superAdminRole = await RoleModel.findOne({ key: 'super_admin', kind: 'admin' }).exec();
    const financeRole = await RoleModel.findOne({ key: 'finance', kind: 'admin' }).exec();
    if (!superAdminRole || !financeRole) throw new Error('Commission test roles are unavailable');
    const admin = await createTestUser('admin', 'commission-rule-admin');
    const finance = await createTestUser('admin', 'commission-rule-finance');
    await UserRoleModel.create([
      { userId: admin.id, roleId: superAdminRole._id },
      { userId: finance.id, roleId: financeRole._id },
    ]);
    const commissionsApi = express();
    commissionsApi.use(express.json());
    commissionsApi.use((request, response, next) => {
      response.locals.actor = {
        userId: request.header('x-actor-id') ?? admin.id,
        kind: 'admin',
        roleIds: [],
      };
      next();
    });
    commissionsApi.use(
      createAdminCommissionsRouter(new MongoosePermissionResolver(), auditRepository),
    );
    const serviceId = new Types.ObjectId().toHexString();
    const draft = {
      scope: 'service',
      serviceId,
      type: 'percent',
      value: 1250,
      uplineLevel: 0,
      priority: 1,
    };
    const created = await request(commissionsApi).post('/admin/commission-rules').send(draft);
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    expect(created.body).toMatchObject({ ...draft, active: false });

    const financeDraft = await request(commissionsApi)
      .post('/admin/commission-rules')
      .set('x-actor-id', finance.id)
      .send(draft);
    expect(financeDraft.status).toBe(403);

    const preview = await request(commissionsApi)
      .post('/admin/commission-rules/preview')
      .send({ serviceId, tier: 'retailer', servicePricePaise: 20_000 });
    expect(preview.status).toBe(200);
    expect(preview.body).toMatchObject({ payable: false, servicePricePaise: 20_000 });
    expect(preview.body.levels).toEqual([
      {
        level: 0,
        candidates: [
          {
            ruleId: created.body.id,
            type: 'percent',
            value: 1250,
            estimatedPaise: 2500,
            active: false,
          },
        ],
      },
    ]);

    const updated = await request(commissionsApi)
      .patch(`/admin/commission-rules/${created.body.id}`)
      .send({ ...draft, value: 1500 });
    expect(updated.status).toBe(200);
    expect(updated.body).toMatchObject({ value: 1500, active: false });

    const invalid = await request(commissionsApi)
      .post('/admin/commission-rules')
      .send({ ...draft, planId: new Types.ObjectId().toHexString() });
    expect(invalid.status).toBe(400);
    const invalidPercent = await request(commissionsApi)
      .post('/admin/commission-rules')
      .send({ ...draft, value: Number.MAX_SAFE_INTEGER + 1 });
    expect(invalidPercent.status).toBe(400);
    const invalidDates = await request(commissionsApi)
      .post('/admin/commission-rules')
      .send({ ...draft, validFrom: '2030-02-01', validTo: '2030-01-01' });
    expect(invalidDates.status).toBe(400);
    const attemptedActivation = await request(commissionsApi)
      .post('/admin/commission-rules')
      .send({ ...draft, active: true });
    expect(attemptedActivation.status).toBe(400);
    expect(await CommissionRuleModel.countDocuments()).toBe(1);
    expect(await CommissionEntryModel.countDocuments()).toBe(0);
    const auditEntries = await auditConnection.db
      ?.collection('audit_log')
      .find({ entity: 'commission_rule' })
      .toArray();
    expect(auditEntries?.length).toBeGreaterThanOrEqual(2);
  });

  it('scopes partner commission statements and read-only downline override views', async () => {
    const database = testConnection.db;
    if (!database) throw new Error('Test database is unavailable');
    await migrateCommissionPayoutModels(database);
    await migrateCommissionReversalLink(database);
    const suffix = randomUUID().replaceAll('-', '').slice(0, 10);
    const rootUser = await createTestUser('partner', `commission-root-${suffix}`);
    const childUser = await createTestUser('partner', `commission-child-${suffix}`);
    const otherUser = await createTestUser('partner', `commission-other-${suffix}`);
    const role = await RoleModel.create({
      key: `commission_partner_${suffix}`,
      name: 'Synthetic commission viewer',
      kind: 'partner',
      permissions: ['commissions.view'],
    });
    await UserRoleModel.create([
      { userId: rootUser.id, roleId: role._id },
      { userId: childUser.id, roleId: role._id },
      { userId: otherUser.id, roleId: role._id },
    ]);
    const rootId = new Types.ObjectId();
    const childId = new Types.ObjectId();
    const otherId = new Types.ObjectId();
    await PartnerModel.create([
      {
        _id: rootId,
        code: `SYN-COMM-ROOT-${suffix}`,
        path: `/SYN-COMM-${suffix}/`,
        tier: 'distributor',
        status: 'active',
        needsReview: false,
        seatsReserved: 0,
        businessName: 'Synthetic root',
        legalType: 'synthetic',
        address: 'Synthetic address',
        pin: '000000',
        state: 'Synthetic state',
      },
      {
        _id: childId,
        code: `SYN-COMM-CHILD-${suffix}`,
        path: `/SYN-COMM-${suffix}/${childId}/`,
        parentId: rootId,
        tier: 'retailer',
        status: 'active',
        needsReview: false,
        seatsReserved: 0,
        businessName: 'Synthetic child',
        legalType: 'synthetic',
        address: 'Synthetic address',
        pin: '000000',
        state: 'Synthetic state',
      },
      {
        _id: otherId,
        code: `SYN-COMM-OTHER-${suffix}`,
        path: `/SYN-COMM-OTHER-${suffix}/`,
        tier: 'distributor',
        status: 'active',
        needsReview: false,
        seatsReserved: 0,
        businessName: 'Synthetic other root',
        legalType: 'synthetic',
        address: 'Synthetic address',
        pin: '000000',
        state: 'Synthetic state',
      },
    ]);
    const rootWallet = await WalletModel.create({
      partnerId: rootId,
      currency: 'INR',
      balancePaise: 400,
      heldPaise: 0,
      lastLedgerSequence: 2,
    });
    const orderId = new Types.ObjectId();
    const serviceId = new Types.ObjectId();
    const rule = await CommissionRuleModel.create({
      scope: 'service',
      serviceId,
      type: 'flat',
      value: 500,
      uplineLevel: 1,
      priority: 0,
      active: true,
    });
    const rootEntryId = new Types.ObjectId();
    const childEntryId = new Types.ObjectId();
    const rootCreditId = new Types.ObjectId();
    const reversalId = new Types.ObjectId();
    const childCreditId = new Types.ObjectId();
    const createdBy = new Types.ObjectId(rootUser.id);
    const hash = (value: string) => createHash('sha256').update(value).digest('hex');
    await CommissionEntryModel.create([
      {
        _id: rootEntryId,
        orderId,
        partnerId: rootId,
        ruleId: rule._id,
        level: 1,
        amountPaise: 500,
        status: 'reversed',
        ledgerEntryId: rootCreditId,
        reversalLedgerEntryId: reversalId,
      },
      {
        _id: childEntryId,
        orderId,
        partnerId: childId,
        ruleId: rule._id,
        level: 0,
        amountPaise: 500,
        status: 'earned',
        ledgerEntryId: childCreditId,
      },
    ]);
    await LedgerEntryModel.create([
      {
        _id: rootCreditId,
        walletId: rootWallet._id,
        partnerId: rootId,
        sequence: 1,
        type: 'commission',
        currency: 'INR',
        amountPaise: 500,
        heldDeltaPaise: 0,
        balanceAfterPaise: 500,
        referenceType: 'commission',
        referenceId: String(rootEntryId),
        idempotencyKeyHash: hash(`credit-${suffix}`),
        payloadHash: hash(`credit-payload-${suffix}`),
        memo: 'Synthetic commission credit',
        createdBy,
      },
      {
        _id: reversalId,
        walletId: rootWallet._id,
        partnerId: rootId,
        sequence: 2,
        type: 'commission_reversal',
        currency: 'INR',
        amountPaise: -100,
        heldDeltaPaise: 0,
        balanceAfterPaise: 400,
        referenceType: 'commission',
        referenceId: String(rootEntryId),
        idempotencyKeyHash: hash(`reversal-${suffix}`),
        payloadHash: hash(`reversal-payload-${suffix}`),
        memo: 'Synthetic commission reversal',
        createdBy,
      },
      {
        _id: childCreditId,
        walletId: new Types.ObjectId(),
        partnerId: childId,
        sequence: 1,
        type: 'commission',
        currency: 'INR',
        amountPaise: 500,
        heldDeltaPaise: 0,
        balanceAfterPaise: 500,
        referenceType: 'commission',
        referenceId: String(childEntryId),
        idempotencyKeyHash: hash(`child-credit-${suffix}`),
        payloadHash: hash(`child-credit-payload-${suffix}`),
        memo: 'Synthetic child credit',
        createdBy,
      },
    ]);
    await OrderModel.create({
      _id: orderId,
      number: `SYN-COMM-ORDER-${suffix}`,
      partnerId: childId,
      customerId: new Types.ObjectId(),
      serviceId,
      formVersion: 1,
      formData: {},
      status: 'completed',
      pricePaise: 10_000,
      gstPaise: 0,
      customerFeePaise: 0,
      slaPausedTotalSubmittedSec: 0,
      documents: [],
    });
    const statementMonth = new Date().toISOString().slice(0, 7);
    const currentYear = new Date().getUTCFullYear();
    const financialYearStart = new Date().getUTCMonth() >= 3 ? currentYear : currentYear - 1;
    const financialYear = `${financialYearStart}-${String((financialYearStart + 1) % 100).padStart(2, '0')}`;
    await database.collection('settings').insertOne({
      key: 'oa04_commission_terms',
      approved: true,
      needsReview: false,
      approvedBy: createdBy,
      approvedAt: new Date(Date.now() - 1_000),
      commissionableBase: 'service_price_ex_tax',
      activeRuleIds: [rule._id],
    });
    const actors = new Map([
      [
        rootUser.id,
        createActor({ userId: rootUser.id, kind: 'partner' }, { partnerId: String(rootId) }),
      ],
      [
        childUser.id,
        createActor({ userId: childUser.id, kind: 'partner' }, { partnerId: String(childId) }),
      ],
      [
        otherUser.id,
        createActor({ userId: otherUser.id, kind: 'partner' }, { partnerId: String(otherId) }),
      ],
    ]);
    const api = express();
    api.use((request, response, next) => {
      response.locals.actor = actors.get(request.header('x-commission-actor') ?? '');
      next();
    });
    api.use(
      createPartnerCommissionsRouter(
        new MongoosePermissionResolver(),
        new MongoosePartnerCommissionRepository(true),
      ),
    );

    try {
      await request(api).get(`/commissions?month=${statementMonth}`).expect(401);
      await request(api)
        .get(`/commissions?month=${statementMonth}`)
        .set('x-commission-actor', rootUser.id)
        .expect(200)
        .expect(({ body }) => {
          expect(body).toMatchObject({
            month: statementMonth,
            creditTotalPaise: 500,
            reversalTotalPaise: 100,
            netPaise: 400,
            canViewDownline: true,
          });
          expect(body.rows).toHaveLength(2);
          expect(JSON.stringify(body)).not.toContain(String(rootEntryId));
          expect(JSON.stringify(body)).not.toContain(String(rootWallet._id));
        });
      await request(api)
        .get(`/commissions/statement?month=${statementMonth}&format=pdf`)
        .set('x-commission-actor', rootUser.id)
        .expect(200)
        .expect('Content-Type', /application\/pdf/u);
      await request(api)
        .get(`/commissions/annual.csv?financialYear=${financialYear}`)
        .set('x-commission-actor', rootUser.id)
        .expect(200)
        .expect('Content-Type', /text\/csv/u)
        .expect('Cache-Control', 'private, no-store')
        .expect(({ text }) => {
          expect(text).toContain(`${financialYear},${statementMonth},500,100,400`);
          expect(text).not.toContain(String(childEntryId));
          expect(text).not.toContain(`SYN-COMM-CHILD-${suffix}`);
        });
      await request(api)
        .get(`/commissions/annual.csv?financialYear=${financialYear}`)
        .set('x-commission-actor', otherUser.id)
        .expect(200)
        .expect(({ text }) => expect(text).toContain(`${financialYear},TOTAL,0,0,0`));
      await request(api)
        .get(`/commissions/downline?month=${statementMonth}`)
        .set('x-commission-actor', rootUser.id)
        .expect(200)
        .expect(({ body }) => {
          expect(body.items).toMatchObject([
            {
              partnerCode: `SYN-COMM-CHILD-${suffix}`.toUpperCase(),
              orderNumber: `SYN-COMM-ORDER-${suffix}`,
              amountPaise: 500,
              hasScopedOverride: true,
              ruleScope: 'service',
            },
          ]);
        });
      await request(api)
        .get(`/commissions?month=${statementMonth}`)
        .set('x-commission-actor', otherUser.id)
        .expect(200)
        .expect(({ body }) => expect(body.rows).toEqual([]));
      await request(api)
        .get(`/commissions/downline?month=${statementMonth}`)
        .set('x-commission-actor', childUser.id)
        .expect(403);
      await UserRoleModel.deleteOne({
        userId: new Types.ObjectId(childUser.id),
        roleId: role._id,
      }).exec();
      await request(api)
        .get(`/commissions?month=${statementMonth}`)
        .set('x-commission-actor', childUser.id)
        .expect(403);
      await database.collection('settings').deleteOne({ key: 'oa04_commission_terms' });
      await database.collection('settings').insertOne({
        key: 'oa04_commission_terms',
        approved: true,
        needsReview: true,
        approvedBy: createdBy,
        approvedAt: new Date(Date.now() - 1_000),
        commissionableBase: 'service_price_ex_tax',
        activeRuleIds: [rule._id],
      });
      await request(api)
        .get(`/commissions?month=${statementMonth}`)
        .set('x-commission-actor', rootUser.id)
        .expect(423)
        .expect(({ body }) => expect(body).not.toHaveProperty('items'));
      await request(api)
        .get(`/commissions/annual.csv?financialYear=${financialYear}`)
        .set('x-commission-actor', rootUser.id)
        .expect(423);
    } finally {
      await database.collection('settings').deleteOne({ key: 'oa04_commission_terms' });
      await CommissionEntryModel.deleteMany({ _id: { $in: [rootEntryId, childEntryId] } }).exec();
      await CommissionRuleModel.deleteOne({ _id: rule._id }).exec();
      await LedgerEntryModel.deleteMany({
        _id: { $in: [rootCreditId, reversalId, childCreditId] },
      }).exec();
      await WalletModel.deleteOne({ _id: rootWallet._id }).exec();
      await OrderModel.deleteOne({ _id: orderId }).exec();
      await PartnerModel.deleteMany({ _id: { $in: [rootId, childId, otherId] } }).exec();
      await UserRoleModel.deleteMany({
        userId: { $in: [rootUser.id, childUser.id, otherUser.id] },
      }).exec();
      await RoleModel.deleteOne({ _id: role._id }).exec();
      await UserModel.deleteMany({
        _id: { $in: [rootUser.id, childUser.id, otherUser.id] },
      }).exec();
    }
  });

  it('stores payout and TDS values only as an unapproved OA-04 draft', async () => {
    const database = testConnection.db;
    if (!database) throw new Error('Test database is unavailable');
    const suffix = randomUUID().replaceAll('-', '').slice(0, 10);
    const adminUser = await createTestUser('admin', `payout-settings-${suffix}`);
    const role = await RoleModel.create({
      key: `payout_settings_${suffix}`,
      name: 'Synthetic payout settings editor',
      kind: 'admin',
      permissions: ['commissions.view', 'commissions.manage'],
    });
    await UserRoleModel.create({ userId: adminUser.id, roleId: role._id });
    await database.collection('settings').deleteOne({ key: 'oa04_payout_terms_draft' });
    const actor = createActor({ userId: adminUser.id, kind: 'admin' });
    const auditRows: unknown[] = [];
    const audit = {
      append: async (entry: unknown) => {
        auditRows.push(entry);
      },
      find: async () => ({ items: [], page: 1, pageSize: 20, total: 0 }),
    };
    const api = express();
    api.use(express.json());
    api.use((_request, response, next) => {
      response.locals.actor = actor;
      next();
    });
    api.use(createAdminPayoutSettingsRouter(new MongoosePermissionResolver(), audit));

    try {
      await request(api)
        .get('/admin/commission-payout-settings')
        .expect(200)
        .expect(({ body }) => {
          expect(body).toMatchObject({
            minimumPayoutPaise: null,
            tdsPercentBps: null,
            tdsThresholdPaise: null,
            needsReview: true,
            approved: false,
          });
        });
      await request(api)
        .put('/admin/commission-payout-settings')
        .send({ minimumPayoutPaise: 0, tdsPercentBps: 10_001, tdsThresholdPaise: -1 })
        .expect(400);
      await request(api)
        .put('/admin/commission-payout-settings')
        .send({ minimumPayoutPaise: 123_456, tdsPercentBps: 500, tdsThresholdPaise: 900_000 })
        .expect(200)
        .expect(({ body }) =>
          expect(body).toMatchObject({
            minimumPayoutPaise: 123_456,
            tdsPercentBps: 500,
            tdsThresholdPaise: 900_000,
            needsReview: true,
            approved: false,
          }),
        );
      const stored = await database
        .collection('settings')
        .findOne({ key: 'oa04_payout_terms_draft' });
      expect(stored).toMatchObject({ approved: false, needsReview: true, updatedBy: adminUser.id });
      expect(JSON.stringify(auditRows)).not.toContain('123456');
      expect(JSON.stringify(auditRows)).not.toContain('900000');
    } finally {
      await database.collection('settings').deleteOne({ key: 'oa04_payout_terms_draft' });
      await UserRoleModel.deleteMany({ userId: adminUser.id }).exec();
      await RoleModel.deleteOne({ _id: role._id }).exec();
      await UserModel.deleteOne({ _id: new Types.ObjectId(adminUser.id) }).exec();
    }
  });

  it('keeps partner payout requests gated and serializes idempotent requests within available commission balance', async () => {
    const database = testConnection.db;
    if (!database) throw new Error('Test database is unavailable');
    const suffix = randomUUID().replaceAll('-', '').slice(0, 10);
    const user = await createTestUser('partner', `payout-${suffix}`);
    const partnerId = new Types.ObjectId();
    const walletId = new Types.ObjectId();
    const now = new Date();
    await UserModel.updateOne(
      { _id: new Types.ObjectId(user.id) },
      { $set: { totpEnabled: true } },
    );
    await PartnerModel.create({
      _id: partnerId,
      code: `SYN-PAYOUT-${suffix}`,
      path: `/SYN-PAYOUT-${suffix}/`,
      tier: 'retailer',
      status: 'active',
      needsReview: false,
      seatsReserved: 0,
      businessName: 'Synthetic payout partner',
      legalType: 'synthetic',
      panEnc: 'SYNTHETIC-ENCRYPTED-PAN',
      bankAccountEnc: 'SYNTHETIC-ENCRYPTED-ACCOUNT',
      bankIfsc: 'SYNTHETIC0IFSC',
      address: 'Synthetic address',
      pin: '000000',
      state: 'Synthetic state',
    });
    await PartnerUserModel.create({
      partnerId,
      userId: new Types.ObjectId(user.id),
      role: 'owner',
    });
    await WalletModel.create({
      _id: walletId,
      partnerId,
      currency: 'INR',
      balancePaise: 100_000,
      heldPaise: 10_000,
      lastLedgerSequence: 1,
    });
    const hash = (value: string) => createHash('sha256').update(value).digest('hex');
    await LedgerEntryModel.create({
      walletId,
      partnerId,
      sequence: 1,
      type: 'commission',
      currency: 'INR',
      amountPaise: 100_000,
      heldDeltaPaise: 0,
      balanceAfterPaise: 100_000,
      referenceType: 'commission',
      referenceId: `SYN-${suffix}`,
      idempotencyKeyHash: hash(`payout-ledger-${suffix}`),
      payloadHash: hash(`payout-payload-${suffix}`),
      memo: 'Synthetic commission credit',
      createdBy: new Types.ObjectId(user.id),
    });
    const activeRuleId = new Types.ObjectId();
    await database.collection('settings').insertMany([
      {
        key: 'oa04_commission_terms',
        approved: true,
        needsReview: false,
        approvedBy: new Types.ObjectId(user.id),
        approvedAt: now,
        commissionableBase: 'service_price_ex_tax',
        activeRuleIds: [activeRuleId],
      },
      {
        key: 'oa04_payout_terms',
        approved: true,
        needsReview: false,
        approvedBy: new Types.ObjectId(user.id),
        approvedAt: now,
        minimumPayoutPaise: 20_000,
        tdsPercentBps: 500,
        tdsThresholdPaise: 100_000,
      },
    ]);
    const actor = createActor(
      { userId: user.id, kind: 'partner' },
      { partnerId: String(partnerId) },
    );
    const closed = new MongoosePayoutRepository(false, true);
    const repository = new MongoosePayoutRepository(true, true);
    const payoutRole = await RoleModel.create({
      key: `payout_owner_${suffix}`,
      name: 'Synthetic payout owner',
      kind: 'partner',
      permissions: ['payouts.view', 'payouts.manage'],
    });
    try {
      const deniedApi = express();
      deniedApi.use(express.json());
      deniedApi.use((_request, response, next) => {
        response.locals.actor = actor;
        next();
      });
      deniedApi.use(
        createPartnerPayoutRouter(
          new MongoosePermissionResolver(),
          {
            append: async () => undefined,
            find: async () => ({ items: [], page: 1, pageSize: 20, total: 0 }),
          },
          repository,
        ),
      );
      await request(deniedApi).get('/payout-requests').expect(403);
      await request(deniedApi)
        .post('/payout-requests')
        .set('idempotency-key', `permission-${suffix}-012345`)
        .send({ amountPaise: 30_000 })
        .expect(403);

      expect(await closed.create(actor, 30_000, `closed-${suffix}-012345`)).toEqual({
        kind: 'closed',
      });
      await UserModel.updateOne(
        { _id: new Types.ObjectId(user.id) },
        { $set: { totpEnabled: false } },
      );
      expect(await repository.create(actor, 30_000, `totp-${suffix}-012345`)).toEqual({
        kind: 'closed',
      });
      await UserModel.updateOne(
        { _id: new Types.ObjectId(user.id) },
        { $set: { totpEnabled: true } },
      );
      await PartnerModel.updateOne(
        { _id: partnerId },
        { $unset: { panEnc: 1, bankAccountEnc: 1, bankIfsc: 1 } },
      );
      expect(await repository.create(actor, 30_000, `sensitive-${suffix}-012345`)).toEqual({
        kind: 'closed',
      });
      await PartnerModel.updateOne(
        { _id: partnerId },
        {
          $set: {
            panEnc: 'SYNTHETIC-ENCRYPTED-PAN',
            bankAccountEnc: 'SYNTHETIC-ENCRYPTED-ACCOUNT',
            bankIfsc: 'SYNTHETIC0IFSC',
          },
        },
      );
      const [first, retry] = await Promise.all([
        repository.create(actor, 40_000, `retry-${suffix}-012345`),
        repository.create(actor, 40_000, `retry-${suffix}-012345`),
      ]);
      expect([first.kind, retry.kind].sort()).toEqual(['created', 'replay']);
      expect(await PayoutRequestModel.countDocuments({ partnerId })).toBe(1);
      expect(await repository.create(actor, 70_000, `over-${suffix}-012345`)).toEqual({
        kind: 'insufficient',
      });
      expect(await repository.create(actor, 19_999, `minimum-${suffix}-012345`)).toEqual({
        kind: 'invalid',
      });
      const listed = await repository.list(actor);
      expect(listed).toMatchObject({ kind: 'ok', availablePaise: 90_000 });
      expect(JSON.stringify(listed)).not.toMatch(
        /panEnc|bankAccount|Synthetic payout partner|SYNTHETIC0IFSC|idempotencyKeyHash/iu,
      );
      await UserRoleModel.create({ userId: new Types.ObjectId(user.id), roleId: payoutRole._id });
      const auditRows: unknown[] = [];
      const payoutApi = express();
      payoutApi.use(express.json());
      payoutApi.use((_request, response, next) => {
        response.locals.actor = actor;
        next();
      });
      payoutApi.use(
        createPartnerPayoutRouter(
          new MongoosePermissionResolver(),
          {
            append: async (entry: unknown) => {
              auditRows.push(entry);
            },
            find: async () => ({ items: [], page: 1, pageSize: 20, total: 0 }),
          },
          repository,
        ),
      );
      await request(payoutApi)
        .post('/payout-requests')
        .set('idempotency-key', `api-${suffix}-012345`)
        .send({ amountPaise: 20_000 })
        .expect(201);
      await request(payoutApi)
        .post('/payout-requests')
        .set('idempotency-key', `api-${suffix}-012345`)
        .send({ amountPaise: 20_000 })
        .expect(200);
      expect(auditRows).toHaveLength(1);
      expect(JSON.stringify(auditRows)).not.toMatch(
        /panEnc|bankAccount|SYNTHETIC0IFSC|idempotencyKeyHash|api-.*012345/iu,
      );
    } finally {
      await database
        .collection('settings')
        .deleteMany({ key: { $in: ['oa04_commission_terms', 'oa04_payout_terms'] } });
      await PayoutRequestModel.deleteMany({ partnerId }).exec();
      await UserRoleModel.deleteOne({
        userId: new Types.ObjectId(user.id),
        roleId: payoutRole._id,
      }).exec();
      await RoleModel.deleteOne({ _id: payoutRole._id }).exec();
      await LedgerEntryModel.deleteMany({ partnerId, referenceId: `SYN-${suffix}` }).exec();
      await WalletModel.deleteOne({ _id: walletId }).exec();
      await PartnerUserModel.deleteOne({ partnerId, userId: new Types.ObjectId(user.id) }).exec();
      await PartnerModel.deleteOne({ _id: partnerId }).exec();
      await UserModel.deleteOne({ _id: new Types.ObjectId(user.id) }).exec();
    }
  });

  it('keeps payout batches closed by default and settles an approved synthetic batch once', async () => {
    const database = testConnection.db;
    if (!database) throw new Error('Test database is unavailable');
    const suffix = randomUUID().replaceAll('-', '').slice(0, 10);
    const config = loadConfig({ ...process.env, NODE_ENV: 'test' });
    await migratePayoutRequestIdempotency(database);
    await migratePayoutBatchTemplate(database);
    await seedRoles();
    const admin = await createTestUser('admin', `payout-finance-${suffix}`);
    const deniedAdmin = await createTestUser('admin', `payout-denied-${suffix}`);
    const actor = createActor({ userId: admin.id, kind: 'admin' });
    const adminId = new Types.ObjectId(admin.id);
    const financeRole = await RoleModel.findOne({ key: 'finance', kind: 'admin' }).lean().exec();
    if (!financeRole) throw new Error('Finance role seed is unavailable');
    await UserModel.updateOne({ _id: adminId }, { $set: { totpEnabled: true } });
    await UserRoleModel.create({ userId: adminId, roleId: financeRole._id });
    const noApproval = new MongoosePayoutBatchRepository(true, true, config.FIELD_ENCRYPTION_KEY);
    expect(await noApproval.candidates(actor)).toEqual({ kind: 'closed' });
    const partnerId = new Types.ObjectId();
    const walletId = new Types.ObjectId();
    const requestId = new Types.ObjectId();
    const financeAssignment = {
      key: 'finance_assignment',
      assignedUserId: adminId,
      approved: true,
      needsReview: false,
      approvedBy: adminId,
      approvedAt: new Date(),
    };
    await database.collection('settings').insertMany([
      financeAssignment,
      {
        key: 'oa04_commission_terms',
        approved: true,
        needsReview: false,
        approvedBy: adminId,
        approvedAt: new Date(),
        commissionableBase: 'service_price_ex_tax',
        activeRuleIds: [new Types.ObjectId()],
      },
      {
        key: 'oa04_payout_terms',
        approved: true,
        needsReview: false,
        approvedBy: adminId,
        approvedAt: new Date(),
        minimumPayoutPaise: 10_000,
        tdsPercentBps: 500,
        tdsThresholdPaise: 100_000,
      },
    ]);
    const accountNumber = `SYNTHETIC-ACCOUNT-${suffix}`;
    await PartnerModel.create({
      _id: partnerId,
      code: `SYN-PB-${suffix}`,
      path: `/SYN-PB-${suffix}/`,
      tier: 'retailer',
      status: 'active',
      needsReview: false,
      seatsReserved: 0,
      businessName: 'Synthetic payout batch partner',
      legalType: 'synthetic',
      panEnc: encryptField(`SYNTHETIC-PAN-${suffix}`, config.FIELD_ENCRYPTION_KEY),
      bankAccountEnc: encryptField(accountNumber, config.FIELD_ENCRYPTION_KEY),
      bankIfsc: 'SYNTHETIC0IFSC',
      address: 'Synthetic address',
      pin: '000000',
      state: 'Synthetic state',
    });
    const owner = await createTestUser('partner', `payout-owner-${suffix}`);
    await PartnerUserModel.create({
      partnerId,
      userId: new Types.ObjectId(owner.id),
      role: 'owner',
    });
    await WalletModel.create({
      _id: walletId,
      partnerId,
      currency: 'INR',
      balancePaise: 150_000,
      heldPaise: 0,
      lastLedgerSequence: 1,
    });
    const hash = (value: string) => createHash('sha256').update(value).digest('hex');
    await LedgerEntryModel.create({
      walletId,
      partnerId,
      sequence: 1,
      type: 'commission',
      currency: 'INR',
      amountPaise: 150_000,
      heldDeltaPaise: 0,
      balanceAfterPaise: 150_000,
      referenceType: 'commission',
      referenceId: `PB-${suffix}`,
      idempotencyKeyHash: hash(`pb-ledger-${suffix}`),
      payloadHash: hash(`pb-payload-${suffix}`),
      memo: 'Synthetic commission credit',
      createdBy: adminId,
    });
    await PayoutRequestModel.create({
      _id: requestId,
      partnerId,
      amountPaise: 100_000,
      status: 'requested',
    });
    const closed = new MongoosePayoutBatchRepository(false, true, config.FIELD_ENCRYPTION_KEY);
    expect(await closed.candidates(actor)).toEqual({ kind: 'closed' });
    expect(await closed.create(actor, [String(requestId)])).toEqual({ kind: 'closed' });
    expect(await PayoutBatchModel.countDocuments({})).toBe(0);
    expect((await PayoutRequestModel.findById(requestId).lean().exec())?.status).toBe('requested');
    const repository = new MongoosePayoutBatchRepository(true, true, config.FIELD_ENCRYPTION_KEY);
    const auditRows: unknown[] = [];
    const api = express();
    api.use(express.json());
    api.use((_request, response, next) => {
      response.locals.actor = actor;
      next();
    });
    api.use(
      createAdminPayoutBatchRouter(
        new MongoosePermissionResolver(),
        {
          append: async (entry: unknown) => {
            auditRows.push(entry);
          },
          find: async () => ({ items: [], page: 1, pageSize: 20, total: 0 }),
        },
        repository,
      ),
    );
    const deniedApi = express();
    deniedApi.use(express.json());
    deniedApi.use((_request, response, next) => {
      response.locals.actor = createActor({ userId: deniedAdmin.id, kind: 'admin' });
      next();
    });
    deniedApi.use(
      createAdminPayoutBatchRouter(
        new MongoosePermissionResolver(),
        {
          append: async () => undefined,
          find: async () => ({ items: [], page: 1, pageSize: 20, total: 0 }),
        },
        repository,
      ),
    );
    await request(deniedApi).get('/admin/payout-batches/requests').expect(403);
    let batchId = '';
    try {
      await request(api)
        .get('/admin/payout-batches/requests')
        .expect(200)
        .expect(({ body }) => {
          expect(body.items).toContainEqual({
            id: String(requestId),
            partnerCode: `SYN-PB-${suffix.toUpperCase()}`,
            amountPaise: 100_000,
            createdAt: expect.any(String),
          });
        });
      const created = await request(api)
        .post('/admin/payout-batches')
        .send({ requestIds: [String(requestId)] })
        .expect(201);
      batchId = created.body.batch.id;
      expect(created.body.batch).toMatchObject({
        status: 'draft',
        totalPaise: 100_000,
        tdsPaise: 5_000,
        netPaise: 95_000,
      });
      const csv = await request(api).get(`/admin/payout-batches/${batchId}/export.csv`).expect(200);
      expect(csv.text).toContain(accountNumber);
      expect(csv.text).toContain('95000');
      const paidReplies = await Promise.all([
        request(api)
          .post(`/admin/payout-batches/${batchId}/paid`)
          .send({ bankReference: `SYN-REF-${suffix}` }),
        request(api)
          .post(`/admin/payout-batches/${batchId}/paid`)
          .send({ bankReference: `SYN-REF-${suffix}` }),
      ]);
      expect(paidReplies.map((reply) => reply.status).sort()).toEqual([200, 200]);
      expect(paidReplies.filter((reply) => reply.body.replayed === true)).toHaveLength(1);
      await request(api)
        .post(`/admin/payout-batches/${batchId}/paid`)
        .send({ bankReference: `SYN-REF-${suffix}` })
        .expect(200, { batchId, status: 'paid', replayed: true });
      await request(api)
        .post(`/admin/payout-batches/${batchId}/paid`)
        .send({ bankReference: `SYN-OTHER-${suffix}` })
        .expect(409);
      expect(await LedgerEntryModel.countDocuments({ partnerId, type: 'payout' })).toBe(1);
      expect(
        (await LedgerEntryModel.findOne({ partnerId, type: 'payout' }).lean().exec())?.amountPaise,
      ).toBe(-100_000);
      expect((await PayoutRequestModel.findById(requestId).lean().exec())?.status).toBe('paid');
      expect((await PayoutBatchModel.findById(batchId).lean().exec())?.status).toBe('paid');
      expect(await PayoutItemModel.countDocuments({ batchId: new Types.ObjectId(batchId) })).toBe(
        1,
      );
      expect(
        await EmailOutboxModel.countDocuments({
          dedupeKey: `payout-batch-paid:${batchId}:${owner.id}`,
        }),
      ).toBe(1);
      expect(auditRows).toHaveLength(3);
      expect(JSON.stringify(auditRows)).not.toMatch(
        /SYN-REF|SYNTHETIC-ACCOUNT|SYNTHETIC0IFSC|tdsPaise/iu,
      );
    } finally {
      await database.collection('settings').deleteMany({
        key: { $in: ['finance_assignment', 'oa04_commission_terms', 'oa04_payout_terms'] },
      });
      if (batchId) {
        await PayoutItemModel.deleteMany({ batchId: new Types.ObjectId(batchId) }).exec();
        await PayoutBatchModel.deleteOne({ _id: new Types.ObjectId(batchId) }).exec();
      }
      await EmailOutboxModel.deleteMany({
        dedupeKey: { $regex: `^payout-batch-paid:${batchId}:` },
      }).exec();
      await PayoutRequestModel.deleteOne({ _id: requestId }).exec();
      await LedgerEntryModel.deleteMany({ partnerId }).exec();
      await WalletModel.deleteOne({ _id: walletId }).exec();
      await PartnerUserModel.deleteOne({ partnerId, userId: new Types.ObjectId(owner.id) }).exec();
      await PartnerModel.deleteOne({ _id: partnerId }).exec();
      await UserRoleModel.deleteOne({ userId: adminId, roleId: financeRole._id }).exec();
      await UserModel.deleteMany({
        _id: { $in: [adminId, new Types.ObjectId(owner.id), new Types.ObjectId(deniedAdmin.id)] },
      }).exec();
    }
  });

  it('manages partner-scoped leads, staff ownership, stage filters and private activity notes', async () => {
    const suffix = randomUUID().replaceAll('-', '').slice(0, 12);
    const manager = await createTestUser('partner', `lead-manager-${suffix}`);
    const viewer = await createTestUser('partner', `lead-viewer-${suffix}`);
    const staff = await createTestUser('partner', `lead-staff-${suffix}`);
    const otherStaff = await createTestUser('partner', `lead-other-staff-${suffix}`);
    const managerRole = await RoleModel.create({
      key: `lead_manager_${suffix}`,
      name: 'Synthetic lead manager',
      kind: 'partner',
      permissions: ['leads.view', 'leads.manage'],
    });
    const viewerRole = await RoleModel.create({
      key: `lead_viewer_${suffix}`,
      name: 'Synthetic lead viewer',
      kind: 'partner',
      permissions: ['leads.view'],
    });
    await UserRoleModel.create([
      { userId: manager.id, roleId: managerRole._id },
      { userId: viewer.id, roleId: viewerRole._id },
      { userId: otherStaff.id, roleId: viewerRole._id },
      { userId: otherStaff.id, roleId: managerRole._id },
    ]);
    const partnerA = new Types.ObjectId();
    const partnerB = new Types.ObjectId();
    await PartnerUserModel.create([
      { partnerId: partnerA, userId: new Types.ObjectId(staff.id), role: 'staff' },
      {
        partnerId: partnerB,
        userId: new Types.ObjectId(otherStaff.id),
        role: 'staff',
        staffPermissions: ['leads.view', 'leads.manage'],
      },
    ]);
    const actors = new Map([
      [
        manager.id,
        createActor({ userId: manager.id, kind: 'partner' }, { partnerId: partnerA.toHexString() }),
      ],
      [
        viewer.id,
        createActor({ userId: viewer.id, kind: 'partner' }, { partnerId: partnerA.toHexString() }),
      ],
      [
        otherStaff.id,
        createActor(
          { userId: otherStaff.id, kind: 'partner' },
          { partnerId: partnerB.toHexString() },
        ),
      ],
    ]);
    const leadsApi = express();
    leadsApi.use(express.json());
    leadsApi.use((request, response, next) => {
      response.locals.actor = actors.get(request.header('x-lead-actor') ?? '') ?? undefined;
      next();
    });
    leadsApi.use(createPartnerLeadsRouter(new MongoosePermissionResolver(), auditRepository));
    try {
      const denied = await request(leadsApi)
        .post('/leads')
        .set('x-lead-actor', viewer.id)
        .send({ name: 'Synthetic denied lead', mobile: '+919000000001' });
      expect(denied.status).toBe(403);
      const created = await request(leadsApi).post('/leads').set('x-lead-actor', manager.id).send({
        source: 'manual',
        name: 'Synthetic Prospect Name',
        mobile: '+91 90000 00002',
        email: 'prospect@example.test',
        ownerUserId: staff.id,
        nextFollowupAt: '2026-12-10T10:00:00.000Z',
        notes: 'Private synthetic lead note',
      });
      expect(created.status, JSON.stringify(created.body)).toBe(201);
      expect(created.body).toMatchObject({ stage: 'new', ownerUserId: staff.id });
      expect(created.body).not.toHaveProperty('partnerId');
      const invalidOwner = await request(leadsApi)
        .post('/leads')
        .set('x-lead-actor', manager.id)
        .send({
          name: 'Synthetic invalid owner',
          mobile: '+919000000003',
          ownerUserId: otherStaff.id,
        });
      expect(invalidOwner.status).toBe(400);
      const changed = await request(leadsApi)
        .patch(`/leads/${created.body.id}`)
        .set('x-lead-actor', manager.id)
        .send({ stage: 'qualified' });
      expect(changed.body.stage).toBe('qualified');
      expect(
        (await request(leadsApi).get('/leads?stage=qualified').set('x-lead-actor', manager.id)).body
          .items,
      ).toHaveLength(1);
      expect(
        (await request(leadsApi).get('/leads?stage=new').set('x-lead-actor', manager.id)).body
          .items,
      ).toHaveLength(0);
      expect(
        (await request(leadsApi).get('/leads/staff').set('x-lead-actor', manager.id)).body.items,
      ).toEqual([{ id: staff.id, name: expect.any(String) }]);
      const activity = await request(leadsApi)
        .post(`/leads/${created.body.id}/activities`)
        .set('x-lead-actor', manager.id)
        .send({ type: 'call', note: 'Sensitive synthetic call note' });
      expect(activity.status).toBe(201);
      expect(
        (
          await request(leadsApi)
            .get(`/leads/${created.body.id}/activities`)
            .set('x-lead-actor', otherStaff.id)
        ).status,
      ).toBe(404);
      const audit = await auditRepository.find({
        actorUserId: manager.id,
        action: 'lead.activity_added',
        entity: 'lead',
        entityId: created.body.id,
        page: 1,
        pageSize: 10,
      });
      const auditText = JSON.stringify(audit.items);
      expect(auditText).not.toContain('Sensitive synthetic call note');
      expect(auditText).not.toContain('Synthetic Prospect Name');
      expect(auditText).not.toContain('+91 90000 00002');

      await request(leadsApi)
        .post(`/leads/${created.body.id}/convert`)
        .set('x-lead-actor', viewer.id)
        .expect(403);
      await request(leadsApi)
        .post(`/leads/${created.body.id}/convert`)
        .set('x-lead-actor', otherStaff.id)
        .expect(404);
      const conversions = await Promise.all([
        request(leadsApi).post(`/leads/${created.body.id}/convert`).set('x-lead-actor', manager.id),
        request(leadsApi).post(`/leads/${created.body.id}/convert`).set('x-lead-actor', manager.id),
      ]);
      expect(conversions.map((result) => result.status)).toEqual([200, 200]);
      expect(conversions[0]!.body.customer.id).toBe(conversions[1]!.body.customer.id);
      expect(
        await CustomerModel.countDocuments({
          partnerId: partnerA,
          sourceLeadId: new Types.ObjectId(created.body.id),
        }),
      ).toBe(1);
      const convertedLead = await LeadModel.findOne({ _id: created.body.id, partnerId: partnerA })
        .lean()
        .exec();
      expect(convertedLead?.stage).toBe('won');
      expect(String(convertedLead?.customerId)).toBe(conversions[0]!.body.customer.id);
      const duplicateLead = await LeadModel.create({
        partnerId: partnerA,
        source: 'manual',
        name: 'Synthetic Repeat Prospect',
        mobile: '+919000000002',
        stage: 'new',
      });
      const duplicateConversion = await request(leadsApi)
        .post(`/leads/${duplicateLead.id}/convert`)
        .set('x-lead-actor', manager.id)
        .expect(200);
      expect(duplicateConversion.body.customer.id).toBe(conversions[0]!.body.customer.id);
      expect(
        await CustomerModel.countDocuments({ partnerId: partnerA, mobile: '+919000000002' }),
      ).toBe(1);
      const conversionAudit = await auditRepository.find({
        actorUserId: manager.id,
        action: 'lead.converted',
        entity: 'lead',
        entityId: created.body.id,
        page: 1,
        pageSize: 10,
      });
      expect(JSON.stringify(conversionAudit.items)).not.toContain('Synthetic Prospect Name');
      expect(JSON.stringify(conversionAudit.items)).not.toContain('+91 90000 00002');
    } finally {
      const owned = await LeadModel.find({ partnerId: { $in: [partnerA, partnerB] } })
        .select('_id')
        .lean()
        .exec();
      const leadIds = owned.map((lead) => lead._id);
      await LeadActivityModel.deleteMany({ partnerId: { $in: [partnerA, partnerB] } }).exec();
      await LeadModel.deleteMany({ partnerId: { $in: [partnerA, partnerB] } }).exec();
      await CustomerModel.deleteMany({ partnerId: { $in: [partnerA, partnerB] } }).exec();
      await PartnerUserModel.deleteMany({ partnerId: { $in: [partnerA, partnerB] } }).exec();
      await UserRoleModel.deleteMany({ roleId: { $in: [managerRole._id, viewerRole._id] } }).exec();
      await RoleModel.deleteMany({ _id: { $in: [managerRole._id, viewerRole._id] } }).exec();
      await UserModel.deleteMany({
        _id: { $in: [manager.id, viewer.id, staff.id, otherStaff.id] },
      }).exec();
      void leadIds;
    }
  });

  it('creates partner-scoped customer reminders and dispatches private inbox items once on the local due date', async () => {
    const suffix = randomUUID().replaceAll('-', '').slice(0, 12);
    const manager = await createTestUser('partner', `reminder-manager-${suffix}`);
    const viewer = await createTestUser('partner', `reminder-viewer-${suffix}`);
    const role = await RoleModel.create({
      key: `reminder_manager_${suffix}`,
      name: 'Synthetic reminder manager',
      kind: 'partner',
      permissions: ['customers.view', 'customers.manage'],
    });
    const viewRole = await RoleModel.create({
      key: `reminder_viewer_${suffix}`,
      name: 'Synthetic reminder viewer',
      kind: 'partner',
      permissions: ['customers.view'],
    });
    await UserRoleModel.create([
      { userId: manager.id, roleId: role._id },
      { userId: viewer.id, roleId: viewRole._id },
    ]);
    const partner = new Types.ObjectId();
    const otherPartner = new Types.ObjectId();
    await PartnerUserModel.create({
      partnerId: partner,
      userId: new Types.ObjectId(manager.id),
      role: 'owner',
    });
    const customer = await CustomerModel.create({
      partnerId: partner,
      name: 'Synthetic reminder customer',
      mobile: '+919000000777',
      email: 'reminder@example.test',
      status: 'active',
    });
    const otherCustomer = await CustomerModel.create({
      partnerId: otherPartner,
      name: 'Other synthetic customer',
      mobile: '+919000000778',
      status: 'active',
    });
    const managerActor = createActor(
      { userId: manager.id, kind: 'partner' },
      { partnerId: partner.toHexString() },
    );
    const otherActor = createActor(
      { userId: viewer.id, kind: 'partner' },
      { partnerId: otherPartner.toHexString() },
    );
    const actors = new Map([
      [manager.id, managerActor],
      [
        viewer.id,
        createActor({ userId: viewer.id, kind: 'partner' }, { partnerId: partner.toHexString() }),
      ],
      [`other-${viewer.id}`, otherActor],
    ]);
    const api = express();
    api.use(express.json());
    api.use((request, response, next) => {
      response.locals.actor = actors.get(request.header('x-reminder-actor') ?? '') ?? undefined;
      next();
    });
    api.use(createPartnerRemindersRouter(new MongoosePermissionResolver(), auditRepository));
    const localToday = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(
      new Date(),
    );
    const dueOn = new Date(`${localToday}T00:00:00+05:30`);
    try {
      await request(api)
        .post('/reminders')
        .set('x-reminder-actor', viewer.id)
        .send({
          customerId: customer.id,
          kind: 'return_due',
          dueDate: localToday,
          message: 'Synthetic filing follow-up',
        })
        .expect(403);
      await request(api)
        .post('/reminders')
        .set('x-reminder-actor', manager.id)
        .send({
          customerId: otherCustomer.id,
          kind: 'return_due',
          dueDate: localToday,
          message: 'Synthetic follow-up',
        })
        .expect(404);
      const created = await request(api)
        .post('/reminders')
        .set('x-reminder-actor', manager.id)
        .send({
          customerId: customer.id,
          kind: 'return_due',
          dueDate: localToday,
          message: 'Synthetic filing follow-up',
        })
        .expect(201);
      expect(created.body.dueOn).toBe(dueOn.toISOString());
      expect(created.body).not.toHaveProperty('partnerId');
      await request(api)
        .get(`/reminders?from=${localToday}&through=${localToday}`)
        .set('x-reminder-actor', manager.id)
        .expect(200)
        .expect(({ body }) => {
          expect(body.items).toHaveLength(1);
          expect(body.items[0]).toMatchObject({
            customerId: customer.id,
            customerName: customer.name,
          });
        });
      await request(api)
        .get(`/reminders?from=${localToday}&through=${localToday}`)
        .set('x-reminder-actor', `other-${viewer.id}`)
        .expect(200)
        .expect(({ body }) => expect(body.items).toEqual([]));

      const now = new Date();
      expect(loadConfig({}).CRM_CUSTOMER_REMINDER_EMAIL_ENABLED).toBe(false);
      expect(
        await Promise.all([
          dispatchCustomerReminders(now, false),
          dispatchCustomerReminders(now, false),
        ]),
      ).toEqual(expect.arrayContaining([0, 1]));
      expect(await dispatchCustomerReminders(now, false)).toBe(0);
      expect(await ReminderNotificationModel.countDocuments({ reminderId: created.body.id })).toBe(
        1,
      );
      expect(await EmailOutboxModel.countDocuments({ templateKey: 'crm_customer_reminder' })).toBe(
        0,
      );
      const inbox = await request(api)
        .get('/reminders/notifications')
        .set('x-reminder-actor', manager.id)
        .expect(200);
      expect(inbox.body.items[0]).toMatchObject({
        reminderId: created.body.id,
        title: 'Customer reminder due',
        message: 'A customer reminder is due today.',
      });
      expect(JSON.stringify(inbox.body)).not.toContain(customer.name);
      expect(JSON.stringify(inbox.body)).not.toContain('Synthetic filing follow-up');
      const audit = await auditRepository.find({
        actorUserId: manager.id,
        action: 'crm.reminder.created',
        entity: 'reminder',
        entityId: created.body.id,
        page: 1,
        pageSize: 5,
      });
      expect(JSON.stringify(audit.items)).not.toContain('Synthetic filing follow-up');

      const emailReminder = await ReminderModel.create({
        partnerId: partner,
        customerId: customer._id,
        kind: 'email_test',
        dueOn,
        message: 'Synthetic email reminder',
      });
      expect(await dispatchCustomerReminders(now, true)).toBe(1);
      expect(
        await EmailOutboxModel.countDocuments({
          templateKey: 'crm_customer_reminder',
          dedupeKey: `crm-reminder:${String(emailReminder._id)}:${String(customer._id)}`,
        }),
      ).toBe(1);
      await request(api)
        .post('/reminders')
        .set('x-reminder-actor', manager.id)
        .send({
          customerId: customer.id,
          kind: 'invalid-date',
          dueDate: '2026-02-30',
          message: 'Synthetic',
        })
        .expect(400);
      await request(api)
        .post(`/reminders/${created.body.id}/complete`)
        .set('x-reminder-actor', manager.id)
        .expect(200);
    } finally {
      await ReminderNotificationModel.deleteMany({
        partnerId: { $in: [partner, otherPartner] },
      }).exec();
      await ReminderModel.deleteMany({ partnerId: { $in: [partner, otherPartner] } }).exec();
      await CustomerModel.deleteMany({ partnerId: { $in: [partner, otherPartner] } }).exec();
      await PartnerUserModel.deleteMany({ partnerId: { $in: [partner, otherPartner] } }).exec();
      await EmailOutboxModel.deleteMany({ templateKey: 'crm_customer_reminder' }).exec();
      await UserRoleModel.deleteMany({ roleId: { $in: [role._id, viewRole._id] } }).exec();
      await RoleModel.deleteMany({ _id: { $in: [role._id, viewRole._id] } }).exec();
      await UserModel.deleteMany({ _id: { $in: [manager.id, viewer.id] } }).exec();
    }
  });

  it('configures recurrence behind admin permission and processes scoped idempotent reminder and draft handoffs', async () => {
    const database = testConnection.db;
    if (!database) throw new Error('Test database is unavailable');
    await migrateCrmRecurrence(database);
    const suffix = randomUUID().replaceAll('-', '').slice(0, 10);
    const admin = await createTestUser('admin', `recurrence-admin-${suffix}`);
    const partnerUser = await createTestUser('partner', `recurrence-partner-${suffix}`);
    const otherUser = await createTestUser('partner', `recurrence-other-${suffix}`);
    const adminRole = await RoleModel.create({
      key: `recurrence_admin_${suffix}`,
      name: 'Synthetic recurrence settings admin',
      kind: 'admin',
      permissions: ['settings.manage'],
    });
    await UserRoleModel.create({ userId: new Types.ObjectId(admin.id), roleId: adminRole._id });
    const partner = await PartnerModel.create({
      code: `REC-${suffix}`,
      path: `/${suffix}/`,
      tier: 'synthetic',
      status: 'active',
      needsReview: false,
      seatsReserved: 0,
      businessName: 'SYNTHETIC- Partner',
      legalType: 'synthetic',
      address: 'SYNTHETIC',
      pin: '000000',
      state: 'SYNTHETIC',
    });
    const otherPartner = await PartnerModel.create({
      code: `ROTH-${suffix}`,
      path: `/other-${suffix}/`,
      tier: 'synthetic',
      status: 'active',
      needsReview: false,
      seatsReserved: 0,
      businessName: 'SYNTHETIC- Other',
      legalType: 'synthetic',
      address: 'SYNTHETIC',
      pin: '000000',
      state: 'SYNTHETIC',
    });
    await PartnerUserModel.create([
      {
        partnerId: partner._id,
        userId: new Types.ObjectId(partnerUser.id),
        role: 'owner',
        staffPermissions: [],
      },
      {
        partnerId: otherPartner._id,
        userId: new Types.ObjectId(otherUser.id),
        role: 'owner',
        staffPermissions: [],
      },
    ]);
    const category = await ServiceCategoryModel.create({
      key: `synthetic_rec_${suffix}`,
      name: 'SYNTHETIC- category',
      sortOrder: 0,
      active: true,
    });
    const reminderService = await ServiceModel.create({
      categoryId: category._id,
      key: `synthetic_reminder_${suffix}`,
      name: 'SYNTHETIC- reminder service',
      description: 'SYNTHETIC- test only',
      pricePaise: 0,
      gstRateBp: 0,
      tatHours: 1,
      deliverables: [],
      active: true,
      needsReview: false,
      allowedPlanIds: [],
    });
    const draftService = await ServiceModel.create({
      categoryId: category._id,
      key: `synthetic_draft_${suffix}`,
      name: 'SYNTHETIC- draft service',
      description: 'SYNTHETIC- test only',
      pricePaise: 0,
      gstRateBp: 0,
      tatHours: 1,
      deliverables: [],
      active: true,
      needsReview: false,
      allowedPlanIds: [],
    });
    const customer = await CustomerModel.create({
      partnerId: partner._id,
      name: 'SYNTHETIC- recurrence customer',
      mobile: `+9190000${suffix.slice(0, 5)}`,
      status: 'active',
    });
    const otherCustomer = await CustomerModel.create({
      partnerId: otherPartner._id,
      name: 'SYNTHETIC- other customer',
      mobile: `+9180000${suffix.slice(0, 5)}`,
      status: 'active',
    });
    const completedAt = new Date('2026-01-30T18:30:00.000Z');
    const sourceReminderOrder = await OrderModel.create({
      number: `REC-SYN-${suffix}-1`,
      partnerId: partner._id,
      customerId: customer._id,
      serviceId: reminderService._id,
      formVersion: 1,
      formData: {},
      status: 'completed',
      pricePaise: 0,
      gstPaise: 0,
      customerFeePaise: 0,
      documents: [],
      slaPausedTotalSubmittedSec: 0,
      completedAt,
    });
    const sourceDraftOrder = await OrderModel.create({
      number: `REC-SYN-${suffix}-2`,
      partnerId: partner._id,
      customerId: customer._id,
      serviceId: draftService._id,
      formVersion: 1,
      formData: {},
      status: 'completed',
      pricePaise: 0,
      gstPaise: 0,
      customerFeePaise: 0,
      documents: [],
      slaPausedTotalSubmittedSec: 0,
      completedAt,
    });
    const otherOrder = await OrderModel.create({
      number: `REC-SYN-${suffix}-3`,
      partnerId: otherPartner._id,
      customerId: otherCustomer._id,
      serviceId: reminderService._id,
      formVersion: 1,
      formData: {},
      status: 'completed',
      pricePaise: 0,
      gstPaise: 0,
      customerFeePaise: 0,
      documents: [],
      slaPausedTotalSubmittedSec: 0,
      completedAt,
    });
    const actors = new Map([
      [admin.id, createActor({ userId: admin.id, kind: 'admin' })],
      [
        partnerUser.id,
        createActor(
          { userId: partnerUser.id, kind: 'partner' },
          { partnerId: String(partner._id) },
        ),
      ],
    ]);
    const api = express();
    api.use(express.json());
    api.use((request, response, next) => {
      response.locals.actor = actors.get(request.header('x-recurrence-actor') ?? '') ?? undefined;
      next();
    });
    api.use(createAdminRecurrenceRouter(new MongoosePermissionResolver(), auditRepository));
    const repository = new MongooseRecurrenceRepository();
    try {
      expect(loadConfig({}).CRM_RECURRING_SERVICES_ENABLED).toBe(false);
      await repository.processPending(new Date(), false);
      expect(await RecurrenceHandoffModel.countDocuments()).toBe(0);
      await request(api).get('/admin/crm/recurrence').expect(401);
      await request(api)
        .get('/admin/crm/recurrence')
        .set('x-recurrence-actor', partnerUser.id)
        .expect(403);
      await request(api)
        .get('/admin/crm/recurrence')
        .set('x-recurrence-actor', admin.id)
        .expect(200);
      await request(api)
        .put(`/admin/crm/recurrence/${reminderService.id}`)
        .set('x-recurrence-actor', admin.id)
        .send({ recurring: true, handoffMode: 'reminder', leadTimeDays: 3, approved: true })
        .expect(400);
      await request(api)
        .put(`/admin/crm/recurrence/${reminderService.id}`)
        .set('x-recurrence-actor', admin.id)
        .send({
          recurring: true,
          cadence: { unit: 'months', interval: 0 },
          handoffMode: 'reminder',
          leadTimeDays: 3,
          approved: true,
        })
        .expect(400);
      await request(api)
        .put(`/admin/crm/recurrence/${reminderService.id}`)
        .set('x-recurrence-actor', admin.id)
        .send({
          recurring: true,
          cadence: { unit: 'months', interval: 1 },
          handoffMode: 'send_email',
          leadTimeDays: 3,
          approved: true,
        })
        .expect(400);
      const settings = await request(api)
        .put(`/admin/crm/recurrence/${reminderService.id}`)
        .set('x-recurrence-actor', admin.id)
        .send({
          recurring: true,
          cadence: { unit: 'months', interval: 1 },
          handoffMode: 'reminder',
          leadTimeDays: 3,
          approved: true,
          previewFrom: '2026-01-15T18:30:00.000Z',
        })
        .expect(200);
      expect(settings.body.preview).toHaveLength(3);
      await request(api)
        .put(`/admin/crm/recurrence/${draftService.id}`)
        .set('x-recurrence-actor', admin.id)
        .send({
          recurring: true,
          cadence: { unit: 'weeks', interval: 2 },
          handoffMode: 'draft_order',
          leadTimeDays: 0,
          approved: true,
        })
        .expect(200);
      await RecurrenceSettingsModel.updateMany(
        { serviceId: { $in: [reminderService._id, draftService._id] } },
        { $set: { approvedAt: new Date('2026-01-01T00:00:00.000Z') } },
      ).exec();
      expect(await repository.enqueueCompletedOrders()).toBe(3);
      expect(await repository.enqueueCompletedOrders()).toBe(0);
      const pending = await RecurrenceHandoffModel.find({}).lean().exec();
      expect(pending).toHaveLength(3);
      expect(
        pending.every(
          (item) => item.partnerId.equals(partner._id) || item.partnerId.equals(otherPartner._id),
        ),
      ).toBe(true);
      expect(
        (
          await Promise.all([
            repository.processPending(new Date(), true),
            repository.processPending(new Date(), true),
          ])
        ).reduce((sum, count) => sum + count, 0),
      ).toBe(3);
      expect(await RecurrenceHandoffModel.countDocuments({ state: 'completed' })).toBe(3);
      const reminder = await ReminderModel.findOne({ sourceOrderId: sourceReminderOrder._id })
        .lean()
        .exec();
      expect(reminder?.dueOn).toEqual(new Date('2026-02-24T18:30:00.000Z'));
      expect(reminder?.partnerId.equals(partner._id)).toBe(true);
      expect(JSON.stringify(reminder)).not.toContain(customer.name);
      await dispatchCustomerReminders(new Date('2026-02-25T10:00:00.000Z'), false);
      expect(await ReminderNotificationModel.countDocuments({ reminderId: reminder?._id })).toBe(1);
      const inbox = await ReminderNotificationModel.findOne({ reminderId: reminder?._id })
        .lean()
        .exec();
      expect(JSON.stringify(inbox)).not.toContain(customer.name);
      expect(await EmailOutboxModel.countDocuments({ templateKey: 'crm_customer_reminder' })).toBe(
        0,
      );
      const draft = await OrderModel.findOne({ recurrenceSourceOrderId: sourceDraftOrder._id })
        .lean()
        .exec();
      expect(draft).toMatchObject({
        status: 'draft',
        pricePaise: 0,
        gstPaise: 0,
        customerFeePaise: 0,
      });
      expect(draft?.holdEntryId).toBeUndefined();
      expect(draft?.partnerId.equals(partner._id)).toBe(true);
      expect(
        await OrderModel.countDocuments({ recurrenceSourceOrderId: sourceDraftOrder._id }),
      ).toBe(1);
      const submitResult = await new MongooseOrderSubmissionRepository(false).submit(
        createActor(
          { userId: partnerUser.id, kind: 'partner' },
          { partnerId: String(partner._id) },
        ),
        randomUUID(),
        randomUUID(),
      );
      expect(submitResult).toMatchObject({ kind: 'closed' });
      expect(
        await LedgerEntryModel.countDocuments({
          referenceType: 'order',
          referenceId: String(draft?._id),
        }),
      ).toBe(0);
      expect(await OrderModel.findById(otherOrder._id).select('partnerId').lean()).toMatchObject({
        partnerId: otherPartner._id,
      });
      expect(
        await OrderEventModel.countDocuments({
          orderId: sourceDraftOrder._id,
          eventType: 'order_recurring_handoff_created',
        }),
      ).toBe(1);
      const retryOrder = await OrderModel.create({
        number: `REC-SYN-${suffix}-4`,
        partnerId: partner._id,
        customerId: customer._id,
        serviceId: reminderService._id,
        formVersion: 1,
        formData: {},
        status: 'completed',
        pricePaise: 0,
        gstPaise: 0,
        customerFeePaise: 0,
        documents: [],
        slaPausedTotalSubmittedSec: 0,
        completedAt,
      });
      expect(await repository.enqueueCompletedOrders()).toBe(1);
      await RecurrenceSettingsModel.updateOne(
        { serviceId: reminderService._id },
        { $set: { approved: false } },
      ).exec();
      const failedAt = new Date();
      expect(await repository.processPending(failedAt, true)).toBe(0);
      const retryHandoff = await RecurrenceHandoffModel.findOne({ sourceOrderId: retryOrder._id })
        .lean()
        .exec();
      expect(retryHandoff).toMatchObject({
        state: 'pending',
        lastErrorCode: 'RECURRENCE_HANDOFF_FAILED',
        attempts: 1,
      });
      expect(await ReminderModel.countDocuments({ sourceOrderId: retryOrder._id })).toBe(0);
      expect((await OrderModel.findById(retryOrder._id).lean())?.status).toBe('completed');
      await RecurrenceSettingsModel.updateOne(
        { serviceId: reminderService._id },
        { $set: { approved: true, approvedAt: new Date('2026-01-01T00:00:00.000Z') } },
      ).exec();
      expect(
        await repository.processPending(new Date(failedAt.getTime() + 10 * 60_000), true),
      ).toBe(1);
      expect(await ReminderModel.countDocuments({ sourceOrderId: retryOrder._id })).toBe(1);
      expect(
        await RecurrenceHandoffModel.countDocuments({
          sourceOrderId: retryOrder._id,
          state: 'completed',
        }),
      ).toBe(1);
      const blockedReminderOrder = await OrderModel.create({
        number: `REC-SYN-${suffix}-5`,
        partnerId: partner._id,
        customerId: customer._id,
        serviceId: reminderService._id,
        formVersion: 1,
        formData: {},
        status: 'completed',
        pricePaise: 0,
        gstPaise: 0,
        customerFeePaise: 0,
        documents: [],
        slaPausedTotalSubmittedSec: 0,
        completedAt,
      });
      const blockedDraftOrder = await OrderModel.create({
        number: `REC-SYN-${suffix}-6`,
        partnerId: partner._id,
        customerId: customer._id,
        serviceId: draftService._id,
        formVersion: 1,
        formData: {},
        status: 'completed',
        pricePaise: 0,
        gstPaise: 0,
        customerFeePaise: 0,
        documents: [],
        slaPausedTotalSubmittedSec: 0,
        completedAt,
      });
      await RecurrenceHandoffModel.create([
        {
          sourceOrderId: blockedReminderOrder._id,
          partnerId: partner._id,
          serviceId: reminderService._id,
          customerId: customer._id,
          state: 'pending',
          attempts: 0,
          nextAttemptAt: new Date(0),
        },
        {
          sourceOrderId: blockedDraftOrder._id,
          partnerId: partner._id,
          serviceId: draftService._id,
          customerId: customer._id,
          state: 'pending',
          attempts: 0,
          nextAttemptAt: new Date(0),
        },
      ]);
      await ServiceModel.updateMany(
        { _id: { $in: [reminderService._id, draftService._id] } },
        { $set: { active: false, needsReview: true } },
      ).exec();
      const ineligibleAt = new Date();
      expect(await repository.processPending(ineligibleAt, true)).toBe(0);
      expect(
        await ReminderModel.countDocuments({
          sourceOrderId: { $in: [blockedReminderOrder._id, blockedDraftOrder._id] },
        }),
      ).toBe(0);
      expect(
        await OrderModel.countDocuments({
          recurrenceSourceOrderId: { $in: [blockedReminderOrder._id, blockedDraftOrder._id] },
        }),
      ).toBe(0);
      expect(
        await OrderEventModel.countDocuments({
          orderId: { $in: [blockedReminderOrder._id, blockedDraftOrder._id] },
          eventType: 'order_recurring_handoff_created',
        }),
      ).toBe(0);
      await ServiceModel.updateMany(
        { _id: { $in: [reminderService._id, draftService._id] } },
        { $set: { active: true, needsReview: false } },
      ).exec();
      expect(
        await repository.processPending(new Date(ineligibleAt.getTime() + 10 * 60_000), true),
      ).toBe(2);
      expect(await ReminderModel.countDocuments({ sourceOrderId: blockedReminderOrder._id })).toBe(
        1,
      );
      expect(
        await OrderModel.countDocuments({ recurrenceSourceOrderId: blockedDraftOrder._id }),
      ).toBe(1);
      const audit = await auditRepository.find({
        actorUserId: admin.id,
        action: 'crm.recurrence.settings_saved',
        entity: 'recurrence_settings',
        entityId: String(reminderService._id),
        page: 1,
        pageSize: 5,
      });
      expect(JSON.stringify(audit.items)).not.toContain('SYNTHETIC- recurrence customer');
    } finally {
      await ReminderNotificationModel.deleteMany({
        partnerId: { $in: [partner._id, otherPartner._id] },
      }).exec();
      await ReminderModel.deleteMany({
        partnerId: { $in: [partner._id, otherPartner._id] },
      }).exec();
      await RecurrenceHandoffModel.deleteMany({
        partnerId: { $in: [partner._id, otherPartner._id] },
      }).exec();
      await RecurrenceSettingsModel.deleteMany({
        serviceId: { $in: [reminderService._id, draftService._id] },
      }).exec();
      await OrderEventModel.deleteMany({
        orderId: { $in: [sourceReminderOrder._id, sourceDraftOrder._id, otherOrder._id] },
      }).exec();
      await OrderModel.deleteMany({
        _id: { $in: [sourceReminderOrder._id, sourceDraftOrder._id, otherOrder._id] },
      }).exec();
      await OrderModel.deleteOne({ number: `REC-SYN-${suffix}-4` }).exec();
      await OrderModel.deleteMany({
        number: { $in: [`REC-SYN-${suffix}-5`, `REC-SYN-${suffix}-6`] },
      }).exec();
      await CustomerModel.deleteMany({ _id: { $in: [customer._id, otherCustomer._id] } }).exec();
      await PartnerUserModel.deleteMany({
        partnerId: { $in: [partner._id, otherPartner._id] },
      }).exec();
      await PartnerModel.deleteMany({ _id: { $in: [partner._id, otherPartner._id] } }).exec();
      await ServiceModel.deleteMany({
        _id: { $in: [reminderService._id, draftService._id] },
      }).exec();
      await ServiceCategoryModel.deleteOne({ _id: category._id }).exec();
      await UserRoleModel.deleteMany({ roleId: adminRole._id }).exec();
      await RoleModel.deleteOne({ _id: adminRole._id }).exec();
      await UserModel.deleteMany({ _id: { $in: [admin.id, partnerUser.id, otherUser.id] } }).exec();
    }
  });

  it('returns partner-scoped lead funnel and due-this-week dashboard counts', async () => {
    const suffix = randomUUID().replaceAll('-', '').slice(0, 10);
    const user = await createTestUser('partner', `dashboard-${suffix}`);
    const otherUser = await createTestUser('partner', `dashboard-other-${suffix}`);
    const partner = new Types.ObjectId();
    const otherPartner = new Types.ObjectId();
    const customer = await CustomerModel.create({
      partnerId: partner,
      name: 'SYNTHETIC- dashboard customer',
      mobile: `+9170000${suffix.slice(0, 5)}`,
      status: 'active',
    });
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
    const dueOn = new Date(`${today}T12:00:00+05:30`);
    await LeadModel.create([
      {
        partnerId: partner,
        source: 'synthetic',
        name: 'SYNTHETIC- new lead',
        mobile: '+917000000001',
        stage: 'new',
      },
      {
        partnerId: partner,
        source: 'synthetic',
        name: 'SYNTHETIC- qualified lead',
        mobile: '+917000000002',
        stage: 'qualified',
        nextFollowupAt: dueOn,
      },
      {
        partnerId: otherPartner,
        source: 'synthetic',
        name: 'SYNTHETIC- private lead',
        mobile: '+917000000003',
        stage: 'new',
        nextFollowupAt: dueOn,
      },
    ]);
    await ReminderModel.create([
      {
        partnerId: partner,
        customerId: customer._id,
        kind: 'synthetic',
        dueOn,
        message: 'SYNTHETIC- reminder',
      },
      {
        partnerId: otherPartner,
        customerId: customer._id,
        kind: 'synthetic',
        dueOn,
        message: 'SYNTHETIC- private reminder',
      },
    ]);
    const actor = createActor({ userId: user.id, kind: 'partner' }, { partnerId: String(partner) });
    const other = createActor(
      { userId: otherUser.id, kind: 'partner' },
      { partnerId: String(otherPartner) },
    );
    const actors = new Map([
      [user.id, actor],
      [otherUser.id, other],
    ]);
    const api = express();
    api.use((request, response, next) => {
      response.locals.actor = actors.get(request.header('x-dashboard-actor') ?? '') ?? undefined;
      next();
    });
    const permissionResolver = {
      permissionsForUser: async () => new Set(['customers.view', 'leads.view']),
    };
    api.use(
      createPartnerCrmDashboardRouter(permissionResolver, new MongooseCrmDashboardRepository()),
    );
    try {
      await request(api).get('/crm/dashboard').expect(401);
      const summary = await request(api)
        .get('/crm/dashboard')
        .set('x-dashboard-actor', user.id)
        .expect(200);
      expect(summary.body.leadFunnel).toEqual(
        expect.arrayContaining([
          { stage: 'new', count: 1 },
          { stage: 'qualified', count: 1 },
        ]),
      );
      expect(summary.body.dueThisWeek).toMatchObject({
        reminderCount: 1,
        followUpCount: 1,
        total: 2,
      });
      expect(summary.headers['cache-control']).toBe('private, no-store');
      expect(JSON.stringify(summary.body)).not.toContain('SYNTHETIC-');
    } finally {
      await LeadModel.deleteMany({ partnerId: { $in: [partner, otherPartner] } }).exec();
      await ReminderModel.deleteMany({ partnerId: { $in: [partner, otherPartner] } }).exec();
      await CustomerModel.deleteOne({ _id: customer._id }).exec();
      await UserModel.deleteMany({ _id: { $in: [user.id, otherUser.id] } }).exec();
    }
  });

  it('restricts partner staff CRM and customer routes to explicitly granted permissions', async () => {
    const suffix = randomUUID().replaceAll('-', '').slice(0, 10);
    const allowed = await createTestUser('partner', `staff-allowed-${suffix}`);
    const restricted = await createTestUser('partner', `staff-restricted-${suffix}`);
    const role = await RoleModel.create({
      key: `staff_scope_${suffix}`,
      name: 'Synthetic staff scope role',
      kind: 'partner',
      permissions: ['customers.view', 'leads.view'],
    });
    const partnerId = new Types.ObjectId();
    await UserRoleModel.create([
      { userId: allowed.id, roleId: role._id },
      { userId: restricted.id, roleId: role._id },
    ]);
    await PartnerUserModel.create([
      {
        partnerId,
        userId: new Types.ObjectId(allowed.id),
        role: 'staff',
        staffPermissions: ['customers.view', 'leads.view'],
      },
      {
        partnerId,
        userId: new Types.ObjectId(restricted.id),
        role: 'staff',
        staffPermissions: [],
      },
    ]);
    const customer = await CustomerModel.create({
      partnerId,
      name: 'SYNTHETIC- staff scoped customer',
      mobile: `+9160000${suffix.slice(0, 5)}`,
      status: 'active',
    });
    await LeadModel.create({
      partnerId,
      source: 'synthetic',
      name: 'SYNTHETIC- staff scoped lead',
      mobile: '+916000000001',
      stage: 'new',
    });
    const actors = new Map([
      [
        allowed.id,
        createActor({ userId: allowed.id, kind: 'partner' }, { partnerId: String(partnerId) }),
      ],
      [
        restricted.id,
        createActor({ userId: restricted.id, kind: 'partner' }, { partnerId: String(partnerId) }),
      ],
    ]);
    const api = express();
    api.use((request, response, next) => {
      response.locals.actor = actors.get(request.header('x-staff-actor') ?? '') ?? undefined;
      next();
    });
    const permissions = new MongoosePermissionResolver();
    api.use(createPartnerLeadsRouter(permissions, auditRepository));
    api.use(createPartnerCustomersRouter(permissions, auditRepository, '0'.repeat(64)));
    api.use(createPartnerCrmDashboardRouter(permissions));
    try {
      const deniedLeads = await request(api)
        .get('/leads')
        .set('x-staff-actor', restricted.id)
        .expect(403);
      const deniedCustomers = await request(api)
        .get('/customers')
        .set('x-staff-actor', restricted.id)
        .expect(403);
      await request(api).get('/crm/dashboard').set('x-staff-actor', restricted.id).expect(403);
      expect(JSON.stringify(deniedLeads.body)).not.toContain('SYNTHETIC-');
      expect(JSON.stringify(deniedCustomers.body)).not.toContain(customer.name);
      const customerList = await request(api)
        .get('/customers')
        .set('x-staff-actor', allowed.id)
        .expect(200);
      expect(customerList.body.items).toHaveLength(1);
      const leadList = await request(api)
        .get('/leads')
        .set('x-staff-actor', allowed.id)
        .expect(200);
      expect(leadList.body.items).toHaveLength(1);
    } finally {
      await CustomerModel.deleteOne({ _id: customer._id }).exec();
      await LeadModel.deleteMany({ partnerId }).exec();
      await PartnerUserModel.deleteMany({ partnerId }).exec();
      await UserRoleModel.deleteMany({ roleId: role._id }).exec();
      await RoleModel.deleteOne({ _id: role._id }).exec();
      await UserModel.deleteMany({ _id: { $in: [allowed.id, restricted.id] } }).exec();
    }
  });

  it('completes a test-only order lifecycle in each release service category', async () => {
    const database = testConnection.db;
    if (!database) throw new Error('Test database is unavailable');
    await migrateCatalogueOrders(database);
    await migrateOrderQueue(database);
    await migrateBillingModels(database);
    await migrateInvoiceIssueIndexes(database);
    await migrateOrderInvoiceUnique(database);
    const suffix = randomUUID().replaceAll('-', '').slice(0, 10);
    let adminId: string | undefined;
    let partnerUserId: string | undefined;
    let processorRoleId: Types.ObjectId | undefined;
    let partnerId: Types.ObjectId | undefined;
    let planId: Types.ObjectId | undefined;
    let walletId: Types.ObjectId | undefined;
    let customerId: Types.ObjectId | undefined;
    const serviceIds: Types.ObjectId[] = [];
    const orderIds: Types.ObjectId[] = [];
    const formIds: Types.ObjectId[] = [];
    try {
      const admin = await createTestUser('admin', `m608-admin-${suffix}`);
      adminId = admin.id;
      const partner = await createTestUser('partner', `m608-partner-${suffix}`);
      partnerUserId = partner.id;
      const adminActor = createActor({ userId: admin.id, kind: 'admin' });
      const processorRole = await RoleModel.create({
        key: `m608-${suffix}-processor`,
        name: 'SYNTHETIC-M6-08 processor',
        kind: 'admin',
        permissions: ['orders.process'],
      });
      processorRoleId = processorRole._id;
      await UserRoleModel.create({ userId: admin.id, roleId: processorRole._id });
      const plan = await PlanModel.create({
        key: `m608-${suffix}-plan`,
        name: 'SYNTHETIC-M6-08 plan',
        tier: 'retailer',
        priceMinPaise: 1,
        priceMaxPaise: 2,
        idQuota: null,
        gstRateBp: 0,
        features: { synthetic: true },
        active: true,
        needsReview: false,
      });
      planId = plan._id;
      const partnerRecord = await PartnerModel.create({
        code: `M608${suffix}`,
        path: `/m608-${suffix}`,
        tier: 'retailer',
        planId: plan._id,
        status: 'active',
        needsReview: false,
        seatsReserved: 0,
        businessName: 'SYNTHETIC-M6-08 partner',
        legalType: 'synthetic',
        address: 'SYNTHETIC-address',
        pin: '000000',
        state: 'SYNTHETIC-state',
      });
      partnerId = partnerRecord._id;
      const partnerActor = createActor(
        { userId: partner.id, kind: 'partner' },
        { partnerId: String(partnerId) },
      );
      const categories = [
        ['gst-compliance', 'SYNTHETIC-GST compliance'],
        ['income-tax', 'SYNTHETIC-income tax'],
        ['registrations', 'SYNTHETIC-registrations'],
        ['accounting', 'SYNTHETIC-accounting'],
        ['web-design', 'SYNTHETIC-web design'],
        ['bookkeeping', 'SYNTHETIC-bookkeeping'],
      ] as const;
      const deliverable = 'SYNTHETIC-completion artifact';
      const termsByService: Record<string, Record<string, unknown>> = {};
      const wallet = await new MongooseLedgerRepository().createWallet(
        partnerActor,
        String(partnerId),
      );
      walletId = wallet._id;
      await new MongooseLedgerRepository().post(partnerActor, {
        walletId: String(wallet._id),
        type: 'topup',
        amountPaise: categories.length * 10_000,
        referenceType: 'test_fixture',
        referenceId: suffix,
        idempotencyKey: `m608-credit-${suffix}`,
        memo: 'Synthetic test fixture credit',
      });
      const customer = await CustomerModel.create({
        partnerId,
        name: 'SYNTHETIC-customer',
        businessName: 'SYNTHETIC-business',
        mobile: '+910000000608',
        billingAddress: 'SYNTHETIC-address',
        billingState: 'SYNTHETIC-state',
        status: 'active',
      });
      customerId = customer._id;
      await database.collection('settings').deleteMany({
        key: {
          $in: [
            'oa03_service_terms',
            'oa06_order_assignments',
            'oa08_order_operations',
            'invoice_company',
            'plan_terms',
          ],
        },
      });
      await database.collection('settings').insertMany([
        {
          key: 'oa03_service_terms',
          approved: true,
          approvedBy: new Types.ObjectId(admin.id),
          approvedAt: new Date(),
          services: termsByService,
        },
        {
          key: 'oa06_order_assignments',
          approved: true,
          approvedBy: new Types.ObjectId(admin.id),
          approvedAt: new Date(),
        },
        {
          key: 'oa08_order_operations',
          approved: true,
          approvedBy: new Types.ObjectId(admin.id),
          approvedAt: new Date(),
        },
        {
          key: 'invoice_company',
          needsReview: false,
          approvedAt: new Date(),
          value: {
            legalName: 'SYNTHETIC-seller',
            address: 'SYNTHETIC-address',
            state: 'SYNTHETIC-state',
            gstin: 'SYNTHETIC-GSTIN',
            countryCode: 'IN',
          },
        },
        { key: 'plan_terms', needsReview: false, approvedAt: new Date() },
      ]);
      let completed = 0;
      for (const [index, [key, categoryName]] of categories.entries()) {
        const category = await ServiceCategoryModel.create({
          key: `m608-${suffix}-${key}`,
          name: categoryName,
          sortOrder: index,
          active: true,
        });
        const service = await ServiceModel.create({
          categoryId: category._id,
          key: `m608-${suffix}-${key}`,
          name: `${categoryName} service`,
          description: 'SYNTHETIC-test-only release scenario',
          pricePaise: 10_000,
          gstRateBp: 0,
          tatHours: 24,
          deliverables: [deliverable],
          active: true,
          needsReview: false,
          allowedPlanIds: [plan._id],
        });
        serviceIds.push(service._id);
        const form = await ServiceFormModel.create({
          serviceId: service._id,
          version: 1,
          schema: {
            sections: [
              {
                id: 'synthetic',
                title: 'SYNTHETIC-section',
                fields: [{ id: 'synthetic_ref', label: 'SYNTHETIC-reference', type: 'text' }],
              },
            ],
          },
          published: true,
          publishedAt: new Date(),
        });
        formIds.push(form._id);
        await ServiceDocumentModel.create({
          serviceId: service._id,
          docType: 'SYNTHETIC-supporting document',
          required: true,
          helpText: 'SYNTHETIC test-only document requirement',
        });
        termsByService[String(service._id)] = {
          eligible: true,
          pricePaise: 10_000,
          gstRateBp: 0,
          taxTreatment: 'exclusive',
          turnaroundHours: 24,
          requiredDocuments: ['SYNTHETIC-supporting document'],
          deliverables: [deliverable],
          cancellationPolicy: 'SYNTHETIC test fixture',
          refundPolicy: 'SYNTHETIC test fixture',
          completedOrderRefund: 'full_order',
          saleTerms: 'SYNTHETIC test fixture',
          termsVersion: 'SYNTHETIC-v1',
        };
      }
      await database
        .collection('settings')
        .updateOne({ key: 'oa03_service_terms' }, { $set: { services: termsByService } });
      const queue = new MongooseOrderQueueRepository(true);
      const draftFiles = {
        signPut: async (key: string) => `http://storage.test/${key}?upload=1`,
        objectExists: async () => true,
      };
      const drafts = new MongooseOrderDraftRepository(draftFiles);
      const submissions = new MongooseOrderSubmissionRepository(true);
      const files = {
        signPut: async (key: string) => `http://storage.test/${key}?upload=1`,
        signGet: async (key: string) => `http://storage.test/${key}?download=1`,
        objectExists: async () => true,
      };
      const processing = new MongooseOrderProcessingRepository(
        true,
        undefined,
        files,
        undefined,
        new InvoiceService(),
        true,
      );
      for (const [index, [key]] of categories.entries()) {
        const serviceId = serviceIds[index];
        if (!serviceId) throw new Error('Synthetic service fixture missing');
        const draftKey = randomUUID();
        const draft = await drafts.save(partnerActor, {
          draftKey,
          serviceId: String(serviceId),
          customerId: String(customer._id),
          formData: {},
        });
        expect(draft).toBeTruthy();
        const inputUpload = await drafts.createDocumentUpload(partnerActor, draftKey, {
          documentType: 'SYNTHETIC-supporting document',
          fileName: 'SYNTHETIC-input.pdf',
          contentType: 'application/pdf',
          size: 128,
        });
        expect(inputUpload).toMatchObject({ id: expect.any(String), url: expect.any(String) });
        if (!inputUpload?.id) throw new Error('Synthetic input document fixture unavailable');
        expect(await drafts.completeDocumentUpload(partnerActor, draftKey, inputUpload.id)).toBe(
          true,
        );
        expect(
          await submissions.submit(
            partnerActor,
            draftKey,
            `synthetic-m608-submit-${suffix}-${index}`,
          ),
        ).toMatchObject({ kind: 'submitted' });
        const order = await OrderModel.findOne({ partnerId, clientDraftKey: draftKey }).exec();
        if (!order) throw new Error('Synthetic submitted order fixture unavailable');
        orderIds.push(order._id);
        const assigned = await queue.assign(adminActor, String(order._id), admin.id, 'manual');
        expect(assigned.kind).toBe('assigned');
        expect(await queue.assign(adminActor, String(order._id), admin.id, 'manual')).toMatchObject(
          { kind: 'replay' },
        );
        expect(
          await processing.transition(adminActor, String(order._id), { kind: 'start' }),
        ).toMatchObject({ kind: 'updated', order: { status: 'in_process' } });
        const output = await processing.createDocumentUpload(adminActor, String(order._id), {
          purpose: 'output',
          documentType: deliverable,
          fileName: 'SYNTHETIC-output.pdf',
          contentType: 'application/pdf',
          size: 256,
        });
        expect(output).toMatchObject({ id: expect.any(String), url: expect.any(String) });
        if (!output?.id) throw new Error('Synthetic output fixture unavailable');
        expect(
          await processing.completeDocumentUpload(adminActor, String(order._id), output.id),
        ).toBe(true);
        expect(
          await processing.transition(adminActor, String(order._id), {
            kind: 'complete',
            documentIds: [output.id],
          }),
        ).toMatchObject({ kind: 'updated', order: { status: 'completed' } });
        expect(
          await InvoiceModel.countDocuments({ kind: 'order', orderId: order._id }).exec(),
        ).toBe(1);
        expect(
          await LedgerEntryModel.countDocuments({
            walletId: wallet._id,
            referenceId: String(order._id),
            type: 'order_debit',
          }).exec(),
        ).toBe(1);
        completed += 1;
        expect(key).toBeTruthy();
      }
      expect(completed).toBe(6);
    } finally {
      await database.collection('settings').deleteMany({
        key: {
          $in: [
            'oa03_service_terms',
            'oa06_order_assignments',
            'oa08_order_operations',
            'invoice_company',
            'plan_terms',
          ],
        },
      });
      await InvoiceModel.deleteMany({ orderId: { $in: orderIds } }).exec();
      await OrderNotificationModel.deleteMany({ orderId: { $in: orderIds } }).exec();
      await OrderEventModel.deleteMany({ orderId: { $in: orderIds } }).exec();
      await OrderModel.deleteMany({ _id: { $in: orderIds } }).exec();
      if (customerId) await CustomerModel.deleteOne({ _id: customerId }).exec();
      await ServiceDocumentModel.deleteMany({ serviceId: { $in: serviceIds } }).exec();
      await ServiceFormModel.deleteMany({ _id: { $in: formIds } }).exec();
      await ServiceModel.deleteMany({ _id: { $in: serviceIds } }).exec();
      await ServiceCategoryModel.deleteMany({ key: new RegExp(`^m608-${suffix}-`, 'u') }).exec();
      if (walletId) {
        await LedgerEntryModel.deleteMany({ walletId }).exec();
        await WalletModel.deleteOne({ _id: walletId }).exec();
      }
      if (adminId) await UserRoleModel.deleteMany({ userId: new Types.ObjectId(adminId) }).exec();
      if (processorRoleId) await RoleModel.deleteOne({ _id: processorRoleId }).exec();
      if (partnerId) await PartnerModel.deleteOne({ _id: partnerId }).exec();
      if (planId) await PlanModel.deleteOne({ _id: planId }).exec();
      const userIds = [adminId, partnerUserId].filter((id): id is string => Boolean(id));
      if (userIds.length)
        await UserModel.deleteMany({
          _id: { $in: userIds.map((id) => new Types.ObjectId(id)) },
        }).exec();
    }
  });

  it('processes orders transactionally while respecting approval gates and private document ownership', async () => {
    const database = testConnection.db;
    if (!database) throw new Error('Test database is unavailable');
    await migrateCatalogueOrders(database);
    await migrateOrderQueue(database);
    await migrateBillingModels(database);
    await migrateInvoiceIssueIndexes(database);
    await migrateOrderInvoiceUnique(database);
    const suffix = randomUUID().replaceAll('-', '').slice(0, 10);
    const admin = await createTestUser('admin', `processing-admin-${suffix}`);
    const viewer = await createTestUser('admin', `processing-viewer-${suffix}`);
    const partner = await createTestUser('partner', `processing-partner-${suffix}`);
    const otherPartner = await createTestUser('partner', `processing-other-${suffix}`);
    const processorRole = await RoleModel.create({
      key: `processing_processor_${suffix}`,
      name: 'Synthetic order processor',
      kind: 'admin',
      permissions: ['orders.process'],
    });
    const viewerRole = await RoleModel.create({
      key: `processing_viewer_${suffix}`,
      name: 'Synthetic order viewer',
      kind: 'admin',
      permissions: ['orders.view'],
    });
    const partnerRole = await RoleModel.create({
      key: `processing_partner_${suffix}`,
      name: 'Synthetic order partner',
      kind: 'partner',
      permissions: ['orders.create'],
    });
    await UserRoleModel.create([
      { userId: admin.id, roleId: processorRole._id },
      { userId: viewer.id, roleId: viewerRole._id },
      { userId: partner.id, roleId: partnerRole._id },
      { userId: otherPartner.id, roleId: partnerRole._id },
    ]);
    const partnerId = new Types.ObjectId();
    const otherPartnerId = new Types.ObjectId();
    const actors = new Map([
      [admin.id, createActor({ userId: admin.id, kind: 'admin' })],
      [viewer.id, createActor({ userId: viewer.id, kind: 'admin' })],
      [
        partner.id,
        createActor({ userId: partner.id, kind: 'partner' }, { partnerId: String(partnerId) }),
      ],
      [
        otherPartner.id,
        createActor(
          { userId: otherPartner.id, kind: 'partner' },
          { partnerId: String(otherPartnerId) },
        ),
      ],
    ]);
    const processingApi = express();
    processingApi.use(express.json());
    processingApi.use((request, response, next) => {
      response.locals.actor = actors.get(request.header('x-processing-actor') ?? '');
      next();
    });
    const files = {
      signPut: async (key: string) => `http://storage.test/${key}?upload=1`,
      signGet: async (key: string) => `http://storage.test/${key}?download=1`,
      objectExists: async () => true,
    };
    const repository = new MongooseOrderProcessingRepository(
      true,
      undefined,
      files,
      undefined,
      new InvoiceService(),
      true,
      true,
      undefined,
      undefined,
      new MongooseCommissionEngineRepository(true),
    );
    processingApi.use(
      createOrderProcessingRouter(new MongoosePermissionResolver(), auditRepository, repository),
    );

    const serviceId = new Types.ObjectId();
    const categoryId = new Types.ObjectId();
    const parentPartnerId = new Types.ObjectId();
    await ServiceCategoryModel.create({
      _id: categoryId,
      key: `processing-${suffix}`,
      name: 'Synthetic processing category',
      sortOrder: 0,
      active: true,
    });
    await ServiceModel.create({
      _id: serviceId,
      categoryId,
      key: `processing-service-${suffix}`,
      name: 'Synthetic order service',
      description: 'Synthetic service fixture',
      pricePaise: 10_000,
      gstRateBp: 0,
      tatHours: 48,
      active: true,
      needsReview: false,
      allowedPlanIds: [],
    });
    await PartnerModel.create([
      {
        _id: partnerId,
        code: `SYN-COMM-${suffix}`,
        path: `/SYN-COMM-${suffix}/${partnerId}/`,
        parentId: parentPartnerId,
        tier: 'retailer',
        status: 'active',
        needsReview: false,
        seatsReserved: 0,
        businessName: 'Synthetic commission retailer',
        legalType: 'synthetic',
        address: 'Synthetic address',
        pin: '000000',
        state: 'Synthetic state',
      },
      {
        _id: parentPartnerId,
        code: `SYN-UP-${suffix}`,
        path: `/SYN-COMM-${suffix}/`,
        tier: 'distributor',
        status: 'active',
        needsReview: false,
        seatsReserved: 0,
        businessName: 'Synthetic commission upline',
        legalType: 'synthetic',
        address: 'Synthetic address',
        pin: '000000',
        state: 'Synthetic state',
      },
    ]);
    const parentWallet = await WalletModel.create({
      partnerId: parentPartnerId,
      currency: 'INR',
      balancePaise: 0,
      heldPaise: 0,
      lastLedgerSequence: 0,
    });
    const terms = {
      eligible: true,
      pricePaise: 10_000,
      gstRateBp: 0,
      taxTreatment: 'exclusive',
      turnaroundHours: 48,
      requiredDocuments: [],
      deliverables: ['synthetic deliverable'],
      cancellationPolicy: 'synthetic review only',
      refundPolicy: 'synthetic review only',
      completedOrderRefund: 'full_order' as const,
      saleTerms: 'synthetic review only',
      termsVersion: 'synthetic-v1',
    };
    await database.collection('settings').deleteMany({
      key: {
        $in: [
          'oa03_service_terms',
          'oa04_commission_terms',
          'oa06_order_assignments',
          'oa08_order_operations',
        ],
      },
    });

    let expectedHeldPaise = 0;
    const createHeldOrder = async (number: string, status: 'assigned' | 'submitted') => {
      let wallet = await WalletModel.findOne({ partnerId }).lean().exec();
      if (!wallet) {
        wallet = (
          await WalletModel.create({
            partnerId,
            currency: 'INR',
            balancePaise: 50_000,
            heldPaise: 0,
            lastLedgerSequence: 0,
          })
        ).toObject();
      }
      const customer = await CustomerModel.create({
        partnerId,
        name: 'Synthetic invoice recipient',
        businessName: 'Synthetic recipient business',
        mobile: '+910000001010',
        billingAddress: 'Synthetic billing lane',
        billingState: 'Synthetic state',
        status: 'active',
      });
      const order = await OrderModel.create({
        number,
        partnerId,
        customerId: customer._id,
        serviceId,
        formVersion: 1,
        formData: { synthetic: true },
        status,
        pricePaise: 10_000,
        gstPaise: 0,
        customerFeePaise: 0,
        termsVersion: 'synthetic-v1',
        assignedTo: status === 'assigned' ? new Types.ObjectId(admin.id) : undefined,
        slaDueAt: new Date(Date.now() + 48 * 60 * 60 * 1000),
        slaPausedTotalSubmittedSec: 0,
        documents: [],
        ...(status === 'submitted' ? { submittedAt: new Date() } : {}),
      });
      const actor = actors.get(partner.id)!;
      const hold = await new MongooseLedgerRepository().post(actor, {
        walletId: String(wallet._id),
        type: 'hold',
        amountPaise: 0,
        heldDeltaPaise: 10_000,
        referenceType: 'order',
        referenceId: String(order._id),
        idempotencyKey: `processing-hold-${number}`,
        memo: 'Synthetic order hold',
      });
      expectedHeldPaise += 10_000;
      await OrderModel.updateOne(
        { _id: order._id },
        { $set: { holdEntryId: hold.entry._id } },
      ).exec();
      return { order, wallet };
    };

    const closed = await createHeldOrder(`SYN-PROC-${suffix}-CLOSED`, 'assigned');
    const closedStart = await request(processingApi)
      .post(`/admin/orders/${closed.order._id}/start`)
      .set('x-processing-actor', admin.id);
    expect(closedStart.status).toBe(423);
    expect((await OrderModel.findById(closed.order._id).lean().exec())?.status).toBe('assigned');
    expect((await WalletModel.findById(closed.wallet._id).lean().exec())?.heldPaise).toBe(
      expectedHeldPaise,
    );

    await database.collection('settings').insertMany([
      {
        key: 'oa08_order_operations',
        approved: true,
        approvedBy: new Types.ObjectId(admin.id),
        approvedAt: new Date(),
      },
      {
        key: 'oa06_order_assignments',
        approved: true,
        approvedBy: new Types.ObjectId(admin.id),
        approvedAt: new Date(),
      },
      {
        key: 'oa03_service_terms',
        approved: true,
        approvedBy: new Types.ObjectId(admin.id),
        approvedAt: new Date(),
        services: { [String(serviceId)]: terms },
      },
    ]);
    const closedInvoiceOrder = await createHeldOrder(
      `SYN-PROC-${suffix}-CLOSED-INVOICE`,
      'assigned',
    );
    await request(processingApi)
      .post(`/admin/orders/${closedInvoiceOrder.order._id}/start`)
      .set('x-processing-actor', admin.id);
    const closedInvoiceOutputId = new Types.ObjectId();
    await OrderModel.updateOne(
      { _id: closedInvoiceOrder.order._id },
      {
        $push: {
          documents: {
            _id: closedInvoiceOutputId,
            purpose: 'output',
            documentType: 'synthetic deliverable',
            fileKey: `order-records/${closedInvoiceOrder.order._id}/synthetic-output`,
            fileName: 'synthetic-output.pdf',
            contentType: 'application/pdf',
            size: 128,
            status: 'uploaded',
          },
        },
      },
    ).exec();
    const closedIssue = await request(processingApi)
      .post(`/admin/orders/${closedInvoiceOrder.order._id}/complete`)
      .set('x-processing-actor', admin.id)
      .send({ documentIds: [String(closedInvoiceOutputId)] });
    expect(closedIssue.status).toBe(423);
    expect((await OrderModel.findById(closedInvoiceOrder.order._id).lean().exec())?.status).toBe(
      'in_process',
    );
    expect(await InvoiceModel.countDocuments({ orderId: closedInvoiceOrder.order._id })).toBe(0);
    await database.collection('settings').insertMany([
      {
        key: 'invoice_company',
        needsReview: false,
        approvedAt: new Date(),
        value: {
          legalName: 'Synthetic Seller Ltd',
          address: 'Synthetic Seller Address',
          state: 'Synthetic state',
          gstin: 'SYNTHETIC-GSTIN',
          countryCode: 'IN',
        },
      },
      { key: 'plan_terms', needsReview: false, approvedAt: new Date() },
    ]);
    const orderSet = await createHeldOrder(`SYN-PROC-${suffix}-FLOW`, 'assigned');
    const deniedViewer = await request(processingApi)
      .post(`/admin/orders/${orderSet.order._id}/start`)
      .set('x-processing-actor', viewer.id);
    expect(deniedViewer.status).toBe(403);
    const crossPartner = await request(processingApi)
      .post(`/orders/${orderSet.order._id}/cancel`)
      .set('x-processing-actor', otherPartner.id)
      .send({ reason: 'Synthetic cancellation request' });
    expect(crossPartner.status).toBe(404);

    const started = await request(processingApi)
      .post(`/admin/orders/${orderSet.order._id}/start`)
      .set('x-processing-actor', admin.id);
    expect(started.status).toBe(200);
    expect(started.body.order.status).toBe('in_process');
    const query = await request(processingApi)
      .post(`/admin/orders/${orderSet.order._id}/queries`)
      .set('x-processing-actor', admin.id)
      .send({
        reason: 'Synthetic missing information',
        dueAt: new Date(Date.now() + 86_400_000).toISOString(),
      });
    expect(query.status).toBe(200);
    const waiting = await OrderModel.findById(orderSet.order._id).lean().exec();
    const queryId = String(waiting?.queries[0]?._id);
    expect(waiting?.status).toBe('query');
    expect(waiting?.slaPausedTotalSubmittedSec).toBe(0);

    const partnerUpload = await request(processingApi)
      .post(`/orders/${orderSet.order._id}/documents`)
      .set('x-processing-actor', partner.id)
      .send({
        purpose: 'query_answer',
        documentType: 'supporting',
        fileName: 'synthetic.pdf',
        contentType: 'application/pdf',
        size: 128,
      });
    expect(partnerUpload.status).toBe(201);
    expect(JSON.stringify(partnerUpload.body)).not.toContain('fileKey');
    expect(JSON.stringify(partnerUpload.body)).not.toContain('synthetic.pdf');
    const uploadedDocument = await database
      .collection('orders')
      .findOne(
        { _id: orderSet.order._id },
        { projection: { documents: 1, partnerId: 1, status: 1 } },
      );
    expect(uploadedDocument?.documents[0]).toMatchObject({
      purpose: 'query_answer',
      status: 'pending_upload',
    });
    expect(uploadedDocument?.documents[0]?.fileKey).toMatch(/^order-records\//u);
    expect(
      await repository.completeDocumentUpload(
        actors.get(otherPartner.id)!,
        String(orderSet.order._id),
        partnerUpload.body.id,
      ),
    ).toBe(false);
    const queryDocumentCompleted = await repository.completeDocumentUpload(
      actors.get(partner.id)!,
      String(orderSet.order._id),
      partnerUpload.body.id,
    );
    expect(queryDocumentCompleted).toBe(true);
    await new Promise((resolve) => setTimeout(resolve, 5));
    const answered = await request(processingApi)
      .post(`/orders/${orderSet.order._id}/queries/${queryId}/answer`)
      .set('x-processing-actor', partner.id)
      .send({ answer: 'Synthetic response', documentIds: [partnerUpload.body.id] });
    expect(answered.status).toBe(200);
    expect(answered.body.order.status).toBe('in_process');
    const answeredOrder = await OrderModel.findById(orderSet.order._id).lean().exec();
    expect(answeredOrder?.slaDueAt?.getTime()).toBeGreaterThan(orderSet.order.slaDueAt!.getTime());
    expect(answeredOrder?.queries[0]?.documentIds).toHaveLength(1);
    const missingOutput = await request(processingApi)
      .post(`/admin/orders/${orderSet.order._id}/complete`)
      .set('x-processing-actor', admin.id)
      .send({ documentIds: [new Types.ObjectId().toHexString()] });
    expect(missingOutput.status).toBe(422);
    expect((await OrderModel.findById(orderSet.order._id).lean().exec())?.status).toBe(
      'in_process',
    );

    const outputUpload = await request(processingApi)
      .post(`/admin/orders/${orderSet.order._id}/documents`)
      .set('x-processing-actor', admin.id)
      .send({
        purpose: 'output',
        documentType: 'synthetic deliverable',
        fileName: 'synthetic-output.pdf',
        contentType: 'application/pdf',
        size: 256,
      });
    expect(outputUpload.status).toBe(201);
    expect(
      await repository.completeDocumentUpload(
        actors.get(admin.id)!,
        String(orderSet.order._id),
        outputUpload.body.id,
      ),
    ).toBe(true);
    const closedCommissionCompletion = await request(processingApi)
      .post(`/admin/orders/${orderSet.order._id}/complete`)
      .set('x-processing-actor', admin.id)
      .send({ documentIds: [outputUpload.body.id] });
    expect(closedCommissionCompletion.status).toBe(423);
    expect(closedCommissionCompletion.body.code).toBe('COMMISSION_RULES_CLOSED');
    expect((await OrderModel.findById(orderSet.order._id).lean().exec())?.status).toBe(
      'in_process',
    );
    expect(await InvoiceModel.countDocuments({ kind: 'order', orderId: orderSet.order._id })).toBe(
      0,
    );
    expect(
      await LedgerEntryModel.countDocuments({
        walletId: orderSet.wallet._id,
        referenceId: String(orderSet.order._id),
        type: 'order_debit',
      }),
    ).toBe(0);
    const levelZeroRule = await CommissionRuleModel.create({
      scope: 'service',
      serviceId,
      type: 'percent',
      value: 500,
      uplineLevel: 0,
      priority: 0,
      active: true,
    });
    const levelOneRule = await CommissionRuleModel.create({
      scope: 'tier',
      tier: 'distributor',
      type: 'flat',
      value: 250,
      uplineLevel: 1,
      priority: 0,
      active: true,
    });
    await database.collection('settings').insertOne({
      key: 'oa04_commission_terms',
      approved: true,
      approvedBy: new Types.ObjectId(admin.id),
      approvedAt: new Date(),
      commissionableBase: 'service_price_ex_tax',
      activeRuleIds: [levelZeroRule._id, levelOneRule._id],
    });
    const completions = await Promise.all(
      Array.from({ length: 2 }, () =>
        request(processingApi)
          .post(`/admin/orders/${orderSet.order._id}/complete`)
          .set('x-processing-actor', admin.id)
          .send({ documentIds: [outputUpload.body.id] }),
      ),
    );
    expect(completions.map((response) => response.status)).toEqual([200, 200]);
    expect(completions.map((response) => response.body.kind).sort()).toEqual(['replay', 'updated']);
    expect(completions[0]?.body.order.status).toBe('completed');
    expect((await WalletModel.findById(orderSet.wallet._id).lean().exec())?.balancePaise).toBe(
      40_500,
    );
    expect((await WalletModel.findById(parentWallet._id).lean().exec())?.balancePaise).toBe(250);
    const earnedCommissions = await CommissionEntryModel.find({ orderId: orderSet.order._id })
      .sort({ level: 1 })
      .lean()
      .exec();
    expect(earnedCommissions).toMatchObject([
      { partnerId, level: 0, amountPaise: 500, status: 'earned' },
      { partnerId: parentPartnerId, level: 1, amountPaise: 250, status: 'earned' },
    ]);
    expect(earnedCommissions.every((entry) => Boolean(entry.ledgerEntryId))).toBe(true);
    // All synthetic orders share the partner wallet; this completion converts one hold.
    expectedHeldPaise -= 10_000;
    expect((await WalletModel.findById(orderSet.wallet._id).lean().exec())?.heldPaise).toBe(
      expectedHeldPaise,
    );
    const duplicateCompletion = await request(processingApi)
      .post(`/admin/orders/${orderSet.order._id}/complete`)
      .set('x-processing-actor', admin.id)
      .send({ documentIds: [outputUpload.body.id] });
    expect(duplicateCompletion.status).toBe(200);
    expect(duplicateCompletion.body.kind).toBe('replay');
    expect(
      await LedgerEntryModel.countDocuments({
        walletId: orderSet.wallet._id,
        type: 'order_debit',
      }).exec(),
    ).toBe(1);
    expect(await InvoiceModel.countDocuments({ kind: 'order', orderId: orderSet.order._id })).toBe(
      1,
    );

    const rollbackCompletion = await createHeldOrder(
      `SYN-PROC-${suffix}-ROLLBACK-COMPLETE`,
      'assigned',
    );
    await request(processingApi)
      .post(`/admin/orders/${rollbackCompletion.order._id}/start`)
      .set('x-processing-actor', admin.id);
    const rollbackOutputId = new Types.ObjectId();
    await OrderModel.updateOne(
      { _id: rollbackCompletion.order._id },
      {
        $push: {
          documents: {
            _id: rollbackOutputId,
            purpose: 'output',
            documentType: 'synthetic deliverable',
            fileKey: `order-records/${rollbackCompletion.order._id}/synthetic-output`,
            fileName: 'synthetic-output.pdf',
            contentType: 'application/pdf',
            size: 128,
            status: 'uploaded',
          },
        },
      },
    ).exec();
    const rollbackCompleter = new MongooseOrderProcessingRepository(
      true,
      undefined,
      files,
      () => {
        throw new Error('SYNTHETIC_COMPLETE_ROLLBACK');
      },
      new InvoiceService(),
      true,
      true,
      undefined,
      undefined,
      new MongooseCommissionEngineRepository(true),
    );
    await expect(
      rollbackCompleter.transition(actors.get(admin.id)!, String(rollbackCompletion.order._id), {
        kind: 'complete',
        documentIds: [String(rollbackOutputId)],
      }),
    ).rejects.toThrow('SYNTHETIC_COMPLETE_ROLLBACK');
    expect((await OrderModel.findById(rollbackCompletion.order._id).lean().exec())?.status).toBe(
      'in_process',
    );
    expect(await InvoiceModel.countDocuments({ orderId: rollbackCompletion.order._id })).toBe(0);
    expect(
      await LedgerEntryModel.countDocuments({
        walletId: rollbackCompletion.wallet._id,
        referenceId: String(rollbackCompletion.order._id),
        type: 'order_debit',
      }),
    ).toBe(0);
    expect(
      await CommissionEntryModel.countDocuments({ orderId: rollbackCompletion.order._id }),
    ).toBe(0);

    const closedRefund = await new MongooseOrderProcessingRepository(
      true,
      undefined,
      files,
      undefined,
      new InvoiceService(),
      true,
    ).refund(actors.get(admin.id)!, String(orderSet.order._id));
    expect(closedRefund).toMatchObject({ kind: 'closed', code: 'ORDER_REFUNDS_CLOSED' });
    expect((await OrderModel.findById(orderSet.order._id).lean().exec())?.status).toBe('completed');
    expect(
      await LedgerEntryModel.countDocuments({
        walletId: orderSet.wallet._id,
        referenceId: String(orderSet.order._id),
        type: 'refund',
      }),
    ).toBe(0);

    let financeRole = await RoleModel.findOne({ key: 'finance', kind: 'admin' }).exec();
    const createdFinanceRole = !financeRole;
    financeRole ??= await RoleModel.create({
      key: 'finance',
      kind: 'admin',
      name: 'Synthetic Finance Role',
      permissions: ['invoices.manage', 'orders.refund'],
    });
    await UserRoleModel.updateOne(
      { userId: new Types.ObjectId(admin.id), roleId: financeRole._id },
      { $setOnInsert: { userId: new Types.ObjectId(admin.id), roleId: financeRole._id } },
      { upsert: true },
    ).exec();
    await database.collection('settings').insertOne({
      key: 'finance_assignment',
      needsReview: false,
      approvedAt: new Date(),
      assignedUserId: admin.id,
    });
    const deniedRefund = await request(processingApi)
      .post(`/admin/orders/${orderSet.order._id}/refund`)
      .set('x-processing-actor', viewer.id);
    expect(deniedRefund.status).toBe(403);

    const rollbackRefund = new MongooseOrderProcessingRepository(
      true,
      undefined,
      files,
      () => {
        throw new Error('SYNTHETIC_REFUND_ROLLBACK');
      },
      new InvoiceService(),
      true,
      true,
      undefined,
      undefined,
      new MongooseCommissionEngineRepository(true),
    );
    await expect(
      rollbackRefund.refund(actors.get(admin.id)!, String(orderSet.order._id)),
    ).rejects.toThrow('SYNTHETIC_REFUND_ROLLBACK');
    expect((await OrderModel.findById(orderSet.order._id).lean().exec())?.status).toBe('completed');
    const issuedOrderInvoice = await InvoiceModel.findOne({
      kind: 'order',
      orderId: orderSet.order._id,
    })
      .lean()
      .exec();
    expect(issuedOrderInvoice).toMatchObject({ status: 'issued', totalPaise: 10_000 });
    expect(
      await InvoiceModel.countDocuments({
        kind: 'credit_note',
        creditNoteForId: issuedOrderInvoice?._id,
      }),
    ).toBe(0);
    expect(
      await LedgerEntryModel.countDocuments({
        walletId: orderSet.wallet._id,
        referenceId: String(orderSet.order._id),
        type: 'refund',
      }),
    ).toBe(0);
    expect(
      await CommissionEntryModel.countDocuments({
        orderId: orderSet.order._id,
        status: 'earned',
        reversalLedgerEntryId: { $exists: false },
      }),
    ).toBe(2);

    const refundAttempts = await Promise.all([
      request(processingApi)
        .post(`/admin/orders/${orderSet.order._id}/refund`)
        .set('x-processing-actor', admin.id),
      request(processingApi)
        .post(`/admin/orders/${orderSet.order._id}/refund`)
        .set('x-processing-actor', admin.id),
    ]);
    expect(refundAttempts.map((response) => response.status)).toEqual([200, 200]);
    expect(refundAttempts.map((response) => response.body.kind).sort()).toEqual([
      'replay',
      'updated',
    ]);
    expect((await OrderModel.findById(orderSet.order._id).lean().exec())?.status).toBe('refunded');
    const issuedCreditNote = await InvoiceModel.findOne({
      kind: 'credit_note',
      creditNoteForId: issuedOrderInvoice?._id,
    })
      .lean()
      .exec();
    expect(issuedCreditNote).toMatchObject({
      status: 'issued',
      orderId: orderSet.order._id,
      creditNoteForId: issuedOrderInvoice?._id,
      totalPaise: 10_000,
    });
    expect(
      await new MongooseInvoiceRepository().updateDraft(String(issuedCreditNote?._id), {
        buyer: {
          name: 'Synthetic changed buyer',
          address: 'Synthetic changed address',
          state: 'Synthetic changed state',
          countryCode: 'IN',
        },
      }),
    ).toBeNull();
    expect(await InvoiceModel.countDocuments({ kind: 'order', orderId: orderSet.order._id })).toBe(
      1,
    );
    expect(
      await InvoiceModel.countDocuments({
        kind: 'credit_note',
        creditNoteForId: issuedOrderInvoice?._id,
      }),
    ).toBe(1);
    expect(
      await LedgerEntryModel.countDocuments({
        walletId: orderSet.wallet._id,
        referenceId: String(orderSet.order._id),
        type: 'refund',
      }),
    ).toBe(1);
    const reversedCommissions = await CommissionEntryModel.find({ orderId: orderSet.order._id })
      .sort({ level: 1 })
      .lean()
      .exec();
    expect(reversedCommissions).toHaveLength(2);
    expect(reversedCommissions.every((entry) => entry.status === 'reversed')).toBe(true);
    expect(reversedCommissions.every((entry) => Boolean(entry.reversalLedgerEntryId))).toBe(true);
    expect(
      await LedgerEntryModel.countDocuments({
        walletId: { $in: [orderSet.wallet._id, parentWallet._id] },
        type: 'commission_reversal',
        referenceType: 'commission',
      }),
    ).toBe(2);
    expect((await WalletModel.findById(parentWallet._id).lean().exec())?.balancePaise).toBe(0);
    expect((await WalletModel.findById(orderSet.wallet._id).lean().exec())?.balancePaise).toBe(
      50_000,
    );
    const refundedDetails = await new MongooseOrderDetailsRepository(files, true).detail(
      actors.get(partner.id)!,
      String(orderSet.order._id),
    );
    expect(JSON.stringify(refundedDetails)).not.toContain('Synthetic recipient business');
    expect(JSON.stringify(refundedDetails)).not.toContain(String(issuedCreditNote?._id));
    const refundAudit = await auditRepository.find({
      action: 'order.refunded',
      entityId: String(orderSet.order._id),
      page: 1,
      pageSize: 10,
    });
    expect(JSON.stringify(refundAudit.items)).not.toContain('Synthetic billing lane');

    const rejected = await createHeldOrder(`SYN-PROC-${suffix}-REJECT`, 'submitted');
    const heldBeforeRejectedAttempt = (
      await WalletModel.findById(rejected.wallet._id).lean().exec()
    )?.heldPaise;
    const failingRepository = new MongooseOrderProcessingRepository(true, undefined, files, () => {
      throw new Error('SYNTHETIC_PROCESSING_ROLLBACK');
    });
    await expect(
      failingRepository.transition(actors.get(admin.id)!, String(rejected.order._id), {
        kind: 'reject',
        reason: 'Synthetic rejection rollback',
      }),
    ).rejects.toThrow('SYNTHETIC_PROCESSING_ROLLBACK');
    expect((await OrderModel.findById(rejected.order._id).lean().exec())?.status).toBe('submitted');
    expect((await WalletModel.findById(rejected.wallet._id).lean().exec())?.heldPaise).toBe(
      heldBeforeRejectedAttempt,
    );
    expect(
      await OrderEventModel.countDocuments({
        orderId: rejected.order._id,
        eventType: 'order_reject',
      }).exec(),
    ).toBe(0);
    const rejectResponse = await request(processingApi)
      .post(`/admin/orders/${rejected.order._id}/reject`)
      .set('x-processing-actor', admin.id)
      .send({ reason: 'Synthetic rejection' });
    expect(rejectResponse.status).toBe(200);
    expectedHeldPaise -= 10_000;
    expect((await WalletModel.findById(rejected.wallet._id).lean().exec())?.heldPaise).toBe(
      expectedHeldPaise,
    );
    const rejectedRetry = await request(processingApi)
      .post(`/admin/orders/${rejected.order._id}/reject`)
      .set('x-processing-actor', admin.id)
      .send({ reason: 'Synthetic retry' });
    expect(rejectedRetry.body.kind).toBe('replay');
    expect(
      await LedgerEntryModel.countDocuments({
        walletId: rejected.wallet._id,
        referenceId: String(rejected.order._id),
        type: 'hold_release',
      }).exec(),
    ).toBe(1);

    const cancelled = await createHeldOrder(`SYN-PROC-${suffix}-CANCEL`, 'submitted');
    const cancelResponse = await request(processingApi)
      .post(`/orders/${cancelled.order._id}/cancel`)
      .set('x-processing-actor', partner.id)
      .send({ reason: 'Synthetic cancellation' });
    expect(cancelResponse.status).toBe(200);
    expectedHeldPaise -= 10_000;
    expect((await WalletModel.findById(cancelled.wallet._id).lean().exec())?.heldPaise).toBe(
      expectedHeldPaise,
    );
    const cancelledRetry = await request(processingApi)
      .post(`/orders/${cancelled.order._id}/cancel`)
      .set('x-processing-actor', partner.id)
      .send({ reason: 'Synthetic retry' });
    expect(cancelledRetry.body.kind).toBe('replay');
    expect(
      await LedgerEntryModel.countDocuments({
        walletId: cancelled.wallet._id,
        referenceId: String(cancelled.order._id),
        type: 'hold_release',
      }).exec(),
    ).toBe(1);
    const draftOrder = await OrderModel.create({
      number: `SYN-PROC-${suffix}-DRAFT-CANCEL`,
      partnerId,
      customerId: new Types.ObjectId(),
      serviceId,
      formVersion: 1,
      formData: { synthetic: true },
      status: 'draft',
      pricePaise: 10_000,
      gstPaise: 0,
      customerFeePaise: 0,
      slaPausedTotalSubmittedSec: 0,
    });
    const ledgerEntriesBeforeDraftCancel = await LedgerEntryModel.countDocuments({
      partnerId,
    }).exec();
    const draftCancel = await request(processingApi)
      .post(`/orders/${draftOrder._id}/cancel`)
      .set('x-processing-actor', partner.id)
      .send({ reason: 'Synthetic draft cancellation' });
    expect(draftCancel.status).toBe(200);
    expect(await LedgerEntryModel.countDocuments({ partnerId }).exec()).toBe(
      ledgerEntriesBeforeDraftCancel,
    );
    const events = await OrderEventModel.find({ orderId: orderSet.order._id }).lean().exec();
    expect(events.map((event) => event.eventType)).toEqual(
      expect.arrayContaining([
        'order_start',
        'order_query_raised',
        'order_query_answered',
        'order_complete',
      ]),
    );
    const audit = await auditRepository.find({
      entity: 'order',
      entityId: String(orderSet.order._id),
      page: 1,
      required: true,
      min: 0,
      validate: Number.isSafeInteger,
      default: 0,
    });
    expect(JSON.stringify(audit.items)).not.toContain('Synthetic response');
    expect(JSON.stringify(audit.items)).not.toContain('order-records');
    await database.collection('settings').deleteMany({
      key: {
        $in: [
          'oa03_service_terms',
          'oa04_commission_terms',
          'oa06_order_assignments',
          'oa08_order_operations',
        ],
      },
    });
    const orderInvoices = await InvoiceModel.find({ kind: 'order', partnerId })
      .select('_id')
      .lean()
      .exec();
    const orderInvoiceIds = orderInvoices.map(({ _id }) => _id);
    const creditNotes = await InvoiceModel.find({
      kind: 'credit_note',
      creditNoteForId: { $in: orderInvoiceIds },
    })
      .select('_id')
      .lean()
      .exec();
    const invoiceIds = [...orderInvoiceIds, ...creditNotes.map(({ _id }) => _id)];
    await InvoiceLineModel.deleteMany({ invoiceId: { $in: invoiceIds } }).exec();
    await InvoiceModel.deleteMany({ _id: { $in: invoiceIds } }).exec();
    if (invoiceIds.length) {
      const currentFinancialYear = financialYearFor(new Date());
      if (!(await InvoiceModel.exists({ financialYear: currentFinancialYear }))) {
        await InvoiceSequenceModel.deleteOne({ financialYear: currentFinancialYear }).exec();
      }
    }
    await OrderEventModel.deleteMany({ partnerId }).exec();
    await CommissionEntryModel.deleteMany({
      partnerId: { $in: [partnerId, parentPartnerId] },
    }).exec();
    await OrderModel.deleteMany({ partnerId }).exec();
    await LedgerEntryModel.deleteMany({ partnerId }).exec();
    await WalletModel.deleteMany({ partnerId }).exec();
    await LedgerEntryModel.deleteMany({ partnerId: parentPartnerId }).exec();
    await WalletModel.deleteOne({ _id: parentWallet._id }).exec();
    await CommissionRuleModel.deleteMany({
      _id: { $in: [levelZeroRule._id, levelOneRule._id] },
    }).exec();
    await PartnerModel.deleteMany({ _id: { $in: [partnerId, parentPartnerId] } }).exec();
    await UserRoleModel.deleteMany({
      userId: { $in: [admin.id, viewer.id, partner.id, otherPartner.id] },
    }).exec();
    await RoleModel.deleteMany({
      _id: { $in: [processorRole._id, viewerRole._id, partnerRole._id] },
    }).exec();
    if (createdFinanceRole) await RoleModel.deleteOne({ _id: financeRole._id }).exec();
    await UserModel.deleteMany({
      _id: { $in: [admin.id, viewer.id, partner.id, otherPartner.id] },
    }).exec();
  });

  it('serves permissioned partner/admin order details with private, scoped document URLs', async () => {
    const database = testConnection.db;
    if (!database) throw new Error('Test database is unavailable');
    await migrateCatalogueOrders(database);
    await migrateOrderQueue(database);
    const suffix = randomUUID().replaceAll('-', '').slice(0, 10);
    const admin = await createTestUser('admin', `detail-admin-${suffix}`);
    const deniedAdmin = await createTestUser('admin', `detail-denied-${suffix}`);
    const partner = await createTestUser('partner', `detail-partner-${suffix}`);
    const otherPartner = await createTestUser('partner', `detail-other-${suffix}`);
    const adminRole = await RoleModel.create({
      key: `detail_admin_${suffix}`,
      name: 'Synthetic detail admin',
      kind: 'admin',
      permissions: ['orders.view'],
    });
    const partnerRole = await RoleModel.create({
      key: `detail_partner_${suffix}`,
      name: 'Synthetic detail partner',
      kind: 'partner',
      permissions: ['orders.view', 'orders.create'],
    });
    await UserRoleModel.create([
      { userId: admin.id, roleId: adminRole._id },
      { userId: partner.id, roleId: partnerRole._id },
      { userId: otherPartner.id, roleId: partnerRole._id },
    ]);
    const partnerId = new Types.ObjectId();
    const otherPartnerId = new Types.ObjectId();
    const actors = new Map([
      [admin.id, createActor({ userId: admin.id, kind: 'admin' })],
      [deniedAdmin.id, createActor({ userId: deniedAdmin.id, kind: 'admin' })],
      [
        partner.id,
        createActor({ userId: partner.id, kind: 'partner' }, { partnerId: String(partnerId) }),
      ],
      [
        otherPartner.id,
        createActor(
          { userId: otherPartner.id, kind: 'partner' },
          { partnerId: String(otherPartnerId) },
        ),
      ],
    ]);
    let foundKey = '';
    let objectIsPresent = true;
    const repository = new MongooseOrderDetailsRepository(
      {
        signPut: async (key) => `http://storage.test/${key}?upload=1`,
        signGet: async (key) =>
          `https://private.example.test/${key}?X-Amz-Expires=120&signature=synthetic`,
        objectExists: async (key) => {
          foundKey = key;
          return objectIsPresent;
        },
      },
      true,
    );
    const detailsApi = express();
    detailsApi.use(express.json());
    detailsApi.use((request, response, next) => {
      response.locals.actor = actors.get(request.header('x-detail-actor') ?? '');
      next();
    });
    detailsApi.use(createOrderDetailsRouter(new MongoosePermissionResolver(), repository));
    detailsApi.use(
      (
        error: Error,
        _request: express.Request,
        response: express.Response,
        next: express.NextFunction,
      ) => {
        void next;
        response.status(500).json({ code: error.message });
      },
    );
    const serviceId = new Types.ObjectId();
    const documentId = new Types.ObjectId();
    const orderId = new Types.ObjectId();
    const fileKey = `order-records/${orderId}/${randomUUID()}`;
    const order = await OrderModel.create({
      _id: orderId,
      number: `SYN-DETAIL-${suffix}`,
      partnerId,
      customerId: new Types.ObjectId(),
      serviceId,
      formVersion: 1,
      formData: { synthetic: true },
      status: 'query',
      pricePaise: 12_345,
      gstPaise: 2_222,
      customerFeePaise: 0,
      slaPausedTotalSubmittedSec: 0,
      termsVersion: 'synthetic-approved-v1',
      submittedAt: new Date('2026-11-28T10:00:00.000Z'),
      documents: [
        {
          _id: documentId,
          purpose: 'query_answer',
          documentType: 'Synthetic attachment',
          fileKey,
          fileName: 'private-synthetic.pdf',
          contentType: 'application/pdf',
          size: 512,
          status: 'uploaded',
        },
      ],
      queries: [
        {
          raisedBy: new Types.ObjectId(),
          reason: 'Synthetic completed clarification',
          dueAt: new Date('2026-11-29T10:00:00.000Z'),
          openedAt: new Date('2026-11-28T11:00:00.000Z'),
          answer: 'Synthetic response',
          answeredAt: new Date('2026-11-28T12:00:00.000Z'),
          documentIds: [documentId],
        },
        {
          raisedBy: new Types.ObjectId(),
          reason: 'Synthetic open clarification',
          dueAt: new Date('2026-11-30T10:00:00.000Z'),
          openedAt: new Date('2026-11-28T13:00:00.000Z'),
        },
      ],
    });
    await OrderEventModel.create([
      {
        orderId: order._id,
        partnerId,
        actorId: new Types.ObjectId(),
        actorKind: 'partner',
        eventType: 'submitted',
        toStatus: 'submitted',
        details: { privateNote: 'must not escape' },
        createdAt: new Date('2026-11-28T10:00:00.000Z'),
      },
      {
        orderId: order._id,
        partnerId,
        actorId: new Types.ObjectId(),
        actorKind: 'admin',
        eventType: 'order_query_raised',
        fromStatus: 'in_process',
        toStatus: 'query',
        details: { privateNote: 'must not escape' },
        createdAt: new Date('2026-11-28T11:00:00.000Z'),
      },
    ]);
    await database.collection('settings').deleteMany({
      key: { $in: ['oa03_service_terms', 'oa06_order_assignments', 'oa08_order_operations'] },
    });
    const closedDocument = await request(detailsApi)
      .get(`/orders/${order.id}/documents/${documentId}/url`)
      .set('x-detail-actor', partner.id);
    expect(closedDocument.status, JSON.stringify(closedDocument.body)).toBe(423);
    const partnerDetail = await request(detailsApi)
      .get(`/orders/${order.id}`)
      .set('x-detail-actor', partner.id);
    expect(partnerDetail.status).toBe(200);
    expect(partnerDetail.headers['cache-control']).toBe('private, no-store');
    expect(
      partnerDetail.body.timeline.map((event: { eventType: string }) => event.eventType),
    ).toEqual(['submitted', 'order_query_raised']);
    expect(JSON.stringify(partnerDetail.body)).not.toContain('must not escape');
    expect(JSON.stringify(partnerDetail.body)).not.toContain('private-synthetic.pdf');
    expect(JSON.stringify(partnerDetail.body)).not.toContain('fileKey');
    expect(partnerDetail.body.order.queries[0].answer).toBe('Synthetic response');
    expect(partnerDetail.body.order.uploadPurpose).toBeNull();
    const partnerList = await request(detailsApi).get('/orders').set('x-detail-actor', partner.id);
    expect(partnerList.status).toBe(200);
    expect(partnerList.body.items).toContainEqual(
      expect.objectContaining({ id: String(order._id), number: order.number }),
    );
    expect(
      (await request(detailsApi).get(`/orders/${order.id}`).set('x-detail-actor', otherPartner.id))
        .status,
    ).toBe(404);
    expect(
      (await request(detailsApi).get(`/admin/orders/${order.id}`).set('x-detail-actor', partner.id))
        .status,
    ).toBe(403);
    expect(
      (
        await request(detailsApi)
          .get(`/admin/orders/${order.id}`)
          .set('x-detail-actor', deniedAdmin.id)
      ).status,
    ).toBe(403);

    await database.collection('settings').insertMany([
      {
        key: 'oa08_order_operations',
        approved: true,
        approvedBy: new Types.ObjectId(),
        approvedAt: new Date(),
      },
      {
        key: 'oa06_order_assignments',
        approved: true,
        approvedBy: new Types.ObjectId(),
        approvedAt: new Date(),
      },
      {
        key: 'oa03_service_terms',
        approved: true,
        approvedBy: new Types.ObjectId(),
        approvedAt: new Date(),
        services: {
          [String(serviceId)]: { eligible: true, termsVersion: 'synthetic-approved-v1' },
        },
      },
    ]);
    const adminDetail = await request(detailsApi)
      .get(`/admin/orders/${order.id}`)
      .set('x-detail-actor', admin.id);
    expect(adminDetail.status).toBe(200);
    const approvedPartnerDetail = await request(detailsApi)
      .get(`/orders/${order.id}`)
      .set('x-detail-actor', partner.id);
    expect(approvedPartnerDetail.body.order.uploadPurpose).toBe('query_answer');
    const signed = await request(detailsApi)
      .get(`/orders/${order.id}/documents/${documentId}/url`)
      .set('x-detail-actor', partner.id);
    expect(signed.status).toBe(200);
    expect(signed.headers['cache-control']).toBe('private, no-store');
    expect(signed.body.url).toContain('X-Amz-Expires=120');
    expect(foundKey).toBe(fileKey);
    const adminSigned = await request(detailsApi)
      .get(`/admin/orders/${order.id}/documents/${documentId}/url`)
      .set('x-detail-actor', admin.id);
    expect(adminSigned.status).toBe(200);
    expect(adminSigned.headers['cache-control']).toBe('private, no-store');
    objectIsPresent = false;
    expect(
      (
        await request(detailsApi)
          .get(`/orders/${order.id}/documents/${documentId}/url`)
          .set('x-detail-actor', partner.id)
      ).status,
    ).toBe(404);
    await database.collection('settings').deleteMany({
      key: { $in: ['oa03_service_terms', 'oa06_order_assignments', 'oa08_order_operations'] },
    });
    await OrderEventModel.deleteMany({ orderId: order._id }).exec();
    await OrderModel.deleteOne({ _id: order._id }).exec();
    await UserRoleModel.deleteMany({
      userId: { $in: [admin.id, deniedAdmin.id, partner.id, otherPartner.id] },
    }).exec();
    await RoleModel.deleteMany({ _id: { $in: [adminRole._id, partnerRole._id] } }).exec();
    await UserModel.deleteMany({
      _id: { $in: [admin.id, deniedAdmin.id, partner.id, otherPartner.id] },
    }).exec();
  });

  it('rotates hashed customer status links and exposes only approved, shared order outputs', async () => {
    const database = testConnection.db;
    if (!database) throw new Error('Test database is unavailable');
    await migrateCatalogueOrders(database);
    await migrateCustomerStatusLinks(database);
    const suffix = randomUUID().replaceAll('-', '').slice(0, 10);
    const partner = await createTestUser('partner', `status-link-partner-${suffix}`);
    const otherPartner = await createTestUser('partner', `status-link-other-${suffix}`);
    const viewer = await createTestUser('partner', `status-link-viewer-${suffix}`);
    const permittedRole = await RoleModel.create({
      key: `status_link_partner_${suffix}`,
      name: 'Synthetic status link partner',
      kind: 'partner',
      permissions: ['orders.view', 'orders.status_link.manage'],
    });
    const viewerRole = await RoleModel.create({
      key: `status_link_viewer_${suffix}`,
      name: 'Synthetic status link viewer',
      kind: 'partner',
      permissions: ['orders.view'],
    });
    const partnerId = new Types.ObjectId();
    const otherPartnerId = new Types.ObjectId();
    await UserRoleModel.create([
      { userId: partner.id, roleId: permittedRole._id },
      { userId: otherPartner.id, roleId: permittedRole._id },
      { userId: viewer.id, roleId: viewerRole._id },
    ]);
    const actors = new Map([
      [
        partner.id,
        createActor({ userId: partner.id, kind: 'partner' }, { partnerId: String(partnerId) }),
      ],
      [
        otherPartner.id,
        createActor(
          { userId: otherPartner.id, kind: 'partner' },
          { partnerId: String(otherPartnerId) },
        ),
      ],
      [
        viewer.id,
        createActor({ userId: viewer.id, kind: 'partner' }, { partnerId: String(partnerId) }),
      ],
    ]);
    const serviceId = new Types.ObjectId();
    const orderId = new Types.ObjectId();
    const outputId = new Types.ObjectId();
    const unsharedOutputId = new Types.ObjectId();
    const inputId = new Types.ObjectId();
    const outputKey = `order-records/${orderId}/${randomUUID()}`;
    const otherOutputKey = `order-records/${orderId}/${randomUUID()}`;
    let objectExists = true;
    const signedKeys: string[] = [];
    const files = {
      signPut: async (key: string) => `http://storage.test/${key}?upload=1`,
      signGet: async (key: string) => {
        signedKeys.push(key);
        return `https://private.example.test/${key}?X-Amz-Expires=120&signature=synthetic`;
      },
      objectExists: async () => objectExists,
    };
    const linksRepository = new MongooseCustomerStatusLinksRepository(true, 3600, files);
    const statusApi = express();
    statusApi.use(express.json());
    statusApi.use((request, response, next) => {
      response.locals.actor = actors.get(request.header('x-status-actor') ?? '');
      next();
    });
    statusApi.use(
      createCustomerStatusLinksRouter(
        new MongoosePermissionResolver(),
        auditRepository,
        linksRepository,
        'https://portal.example.test',
      ),
    );
    statusApi.use(
      (
        error: Error,
        _request: express.Request,
        response: express.Response,
        next: express.NextFunction,
      ) => {
        void next;
        response.status(500).json({ code: error.message });
      },
    );
    await database.collection('settings').deleteMany({
      key: { $in: ['oa03_service_terms', 'oa06_order_assignments', 'oa08_order_operations'] },
    });
    await OrderModel.create({
      _id: orderId,
      number: `SYN-STATUS-${suffix}`,
      partnerId,
      customerId: new Types.ObjectId(),
      serviceId,
      formVersion: 1,
      formData: { customerEmail: 'private-customer@example.test' },
      status: 'completed',
      pricePaise: 1000,
      gstPaise: 180,
      customerFeePaise: 0,
      slaPausedTotalSubmittedSec: 0,
      termsVersion: 'synthetic-status-v1',
      submittedAt: new Date('2026-11-28T10:00:00.000Z'),
      completedAt: new Date('2026-11-28T11:00:00.000Z'),
      documents: [
        {
          _id: outputId,
          purpose: 'output',
          documentType: 'Synthetic completion certificate',
          fileKey: outputKey,
          fileName: 'secret-output-name.pdf',
          contentType: 'application/pdf',
          size: 2048,
          status: 'uploaded',
        },
        {
          _id: unsharedOutputId,
          purpose: 'output',
          documentType: 'Unshared internal output',
          fileKey: otherOutputKey,
          fileName: 'unshared-private.pdf',
          contentType: 'application/pdf',
          size: 2049,
          status: 'uploaded',
        },
        {
          _id: inputId,
          purpose: 'input',
          documentType: 'Private input',
          fileKey: `order-records/${orderId}/${randomUUID()}`,
          fileName: 'private-input.pdf',
          contentType: 'application/pdf',
          size: 2047,
          status: 'uploaded',
        },
      ],
    });
    await OrderEventModel.create([
      {
        orderId,
        partnerId,
        actorId: new Types.ObjectId(),
        actorKind: 'partner',
        eventType: 'submitted',
        toStatus: 'submitted',
        details: { reason: 'synthetic private reason', email: 'private-customer@example.test' },
        createdAt: new Date('2026-11-28T10:00:00.000Z'),
      },
      {
        orderId,
        partnerId,
        actorId: new Types.ObjectId(),
        actorKind: 'admin',
        eventType: 'order_complete',
        fromStatus: 'in_process',
        toStatus: 'completed',
        details: { reason: 'private completion notes' },
        createdAt: new Date('2026-11-28T11:00:00.000Z'),
      },
    ]);

    const closed = await request(statusApi)
      .post(`/orders/${orderId}/customer-status-link`)
      .set('x-status-actor', partner.id)
      .send({ sharedOutputDocumentIds: [String(outputId)] });
    expect(closed.status).toBe(423);
    expect(await CustomerStatusLinkModel.countDocuments({ orderId })).toBe(0);
    expect(
      (
        await request(statusApi)
          .post(`/orders/${orderId}/customer-status-link`)
          .set('x-status-actor', viewer.id)
          .send({ sharedOutputDocumentIds: [] })
      ).status,
    ).toBe(403);

    await database.collection('settings').insertMany([
      {
        key: 'oa08_order_operations',
        approved: true,
        approvedBy: new Types.ObjectId(),
        approvedAt: new Date(),
      },
      {
        key: 'oa06_order_assignments',
        approved: true,
        approvedBy: new Types.ObjectId(),
        approvedAt: new Date(),
      },
      {
        key: 'oa03_service_terms',
        approved: true,
        approvedBy: new Types.ObjectId(),
        approvedAt: new Date(),
        services: {
          [String(serviceId)]: { eligible: true, termsVersion: 'synthetic-status-v1' },
        },
      },
    ]);
    expect(
      (
        await request(statusApi)
          .post(`/orders/${orderId}/customer-status-link`)
          .set('x-status-actor', partner.id)
          .send({ sharedOutputDocumentIds: [String(inputId)] })
      ).status,
    ).toBe(422);
    const generated = await request(statusApi)
      .post(`/orders/${orderId}/customer-status-link`)
      .set('x-status-actor', partner.id)
      .send({ sharedOutputDocumentIds: [String(outputId)] });
    expect(generated.status).toBe(201);
    expect(generated.headers['cache-control']).toBe('private, no-store');
    expect(generated.headers['referrer-policy']).toBe('no-referrer');
    const token = new URL(generated.body.url).hash.slice(1);
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/u);
    expect(generated.body.url).toContain('/status#');
    const storedLink = await CustomerStatusLinkModel.findOne({ orderId })
      .select('+tokenHash')
      .lean()
      .exec();
    expect(storedLink?.tokenHash).toBe(hashCustomerStatusToken(token));
    expect(JSON.stringify(storedLink)).not.toContain(token);
    expect(JSON.stringify(storedLink)).not.toContain(outputKey);

    const publicView = () => request(statusApi).post('/public/order-status/view').send({ token });
    const visible = await publicView();
    expect(visible.status).toBe(200);
    expect(visible.body.order).toEqual({
      reference: `SYN-STATUS-${suffix}`,
      status: 'completed',
    });
    expect(visible.body.timeline.map((item: { event: string }) => item.event)).toEqual([
      'submitted',
      'completed',
    ]);
    expect(visible.body.outputs).toEqual([
      expect.objectContaining({ id: String(outputId), type: 'Synthetic completion certificate' }),
    ]);
    const publicJson = JSON.stringify(visible.body);
    for (const privateValue of [
      String(partnerId),
      String(inputId),
      String(unsharedOutputId),
      outputKey,
      'secret-output-name.pdf',
      'private-customer@example.test',
      'synthetic private reason',
      'private completion notes',
    ])
      expect(publicJson).not.toContain(privateValue);
    expect(visible.headers['cache-control']).toBe('private, no-store');

    const sharedDownload = await request(statusApi)
      .post(`/public/order-status/documents/${outputId}/url`)
      .send({ token });
    expect(sharedDownload.status).toBe(200);
    expect(sharedDownload.body.expiresInSeconds).toBe(120);
    expect(sharedDownload.body.url).toContain('X-Amz-Expires=120');
    expect(signedKeys).toEqual([outputKey]);
    expect(
      (
        await request(statusApi)
          .post(`/public/order-status/documents/${unsharedOutputId}/url`)
          .send({ token })
      ).body,
    ).toEqual({ code: 'STATUS_NOT_AVAILABLE' });
    objectExists = false;
    expect(
      (
        await request(statusApi)
          .post(`/public/order-status/documents/${outputId}/url`)
          .send({ token })
      ).body,
    ).toEqual({ code: 'STATUS_NOT_AVAILABLE' });
    objectExists = true;

    const otherPartnerView = await request(statusApi)
      .get(`/orders/${orderId}/customer-status-link`)
      .set('x-status-actor', otherPartner.id);
    expect(otherPartnerView.status).toBe(404);
    const management = await request(statusApi)
      .get(`/orders/${orderId}/customer-status-link`)
      .set('x-status-actor', partner.id);
    expect(management.status).toBe(200);
    expect(management.body.link).toMatchObject({
      generation: 1,
      sharedOutputDocumentIds: [String(outputId)],
    });
    expect(JSON.stringify(management.body)).not.toContain(token);

    const rotated = await request(statusApi)
      .post(`/orders/${orderId}/customer-status-link`)
      .set('x-status-actor', partner.id)
      .send({ sharedOutputDocumentIds: [] });
    expect(rotated.status).toBe(201);
    const rotatedToken = new URL(rotated.body.url).hash.slice(1);
    expect((await publicView()).status).toBe(404);
    expect(
      (await request(statusApi).post('/public/order-status/view').send({ token: rotatedToken }))
        .body.outputs,
    ).toEqual([]);
    const revoked = await request(statusApi)
      .post(`/orders/${orderId}/customer-status-link/revoke`)
      .set('x-status-actor', partner.id);
    expect(revoked.status).toBe(200);
    const unavailableRevoked = await request(statusApi)
      .post('/public/order-status/view')
      .send({ token: rotatedToken });
    expect(unavailableRevoked.status).toBe(404);
    expect(unavailableRevoked.body).toEqual({ code: 'STATUS_NOT_AVAILABLE' });

    const firstConcurrent = await request(statusApi)
      .post(`/orders/${orderId}/customer-status-link`)
      .set('x-status-actor', partner.id)
      .send({ sharedOutputDocumentIds: [] });
    const concurrent = await Promise.all([
      request(statusApi)
        .post(`/orders/${orderId}/customer-status-link`)
        .set('x-status-actor', partner.id)
        .send({ sharedOutputDocumentIds: [] }),
      request(statusApi)
        .post(`/orders/${orderId}/customer-status-link`)
        .set('x-status-actor', partner.id)
        .send({ sharedOutputDocumentIds: [] }),
    ]);
    expect(firstConcurrent.status).toBe(201);
    expect(concurrent.map(({ status }) => status)).toEqual([201, 201]);
    expect(await CustomerStatusLinkModel.countDocuments({ orderId })).toBe(1);
    const active = await CustomerStatusLinkModel.findOne({ orderId })
      .select('+tokenHash')
      .lean()
      .exec();
    const candidates = [
      new URL(firstConcurrent.body.url).hash.slice(1),
      ...concurrent.map((result) => new URL(result.body.url).hash.slice(1)),
    ];
    const currentToken = candidates.find(
      (candidate) => hashCustomerStatusToken(candidate) === active?.tokenHash,
    );
    expect(currentToken).toBeDefined();
    for (const candidate of candidates) {
      const response = await request(statusApi)
        .post('/public/order-status/view')
        .send({ token: candidate });
      expect(response.status).toBe(candidate === currentToken ? 200 : 404);
    }
    const auditRows = await auditRepository.find({
      action: 'order.customer_status_link.generated',
      entity: 'order',
      entityId: String(orderId),
      page: 1,
      pageSize: 50,
    });
    expect(auditRows.total).toBeGreaterThanOrEqual(5);
    expect(JSON.stringify(auditRows.items)).not.toContain(currentToken);
    expect(JSON.stringify(auditRows.items)).not.toContain('tokenHash');

    await CustomerStatusLinkModel.updateOne(
      { orderId },
      { $set: { expiresAt: new Date(Date.now() - 1_000) } },
    ).exec();
    const expired = await request(statusApi)
      .post('/public/order-status/view')
      .send({ token: currentToken });
    expect(expired.status).toBe(404);
    expect(expired.body).toEqual({ code: 'STATUS_NOT_AVAILABLE' });

    await database.collection('settings').deleteMany({
      key: { $in: ['oa03_service_terms', 'oa06_order_assignments', 'oa08_order_operations'] },
    });
    await CustomerStatusLinkModel.deleteMany({ orderId }).exec();
    await OrderEventModel.deleteMany({ orderId }).exec();
    await OrderModel.deleteOne({ _id: orderId }).exec();
    await UserRoleModel.deleteMany({
      userId: { $in: [partner.id, otherPartner.id, viewer.id] },
    }).exec();
    await RoleModel.deleteMany({ _id: { $in: [permittedRole._id, viewerRole._id] } }).exec();
    await UserModel.deleteMany({ _id: { $in: [partner.id, otherPartner.id, viewer.id] } }).exec();
  });

  it('filters the admin order queue, assigns eligible processors, and serializes round-robin writes', async () => {
    const database = testConnection.db;
    if (!database) throw new Error('Test database is unavailable');
    await migrateCatalogueOrders(database);
    await migrateOrderQueue(database);
    const suffix = randomUUID().replaceAll('-', '').slice(0, 10);
    const admin = await createTestUser('admin', `queue-admin-${suffix}`);
    const viewer = await createTestUser('admin', `queue-viewer-${suffix}`);
    const processorA = await createTestUser('admin', `queue-processor-a-${suffix}`);
    const processorB = await createTestUser('admin', `queue-processor-b-${suffix}`);
    const partner = await createTestUser('partner', `queue-partner-${suffix}`);
    const adminRole = await RoleModel.create({
      key: `queue_admin_${suffix}`,
      name: 'Synthetic queue admin',
      kind: 'admin',
      permissions: ['orders.view', 'orders.assign'],
    });
    const viewerRole = await RoleModel.create({
      key: `queue_viewer_${suffix}`,
      name: 'Synthetic queue viewer',
      kind: 'admin',
      permissions: ['orders.view'],
    });
    const processorRole = await RoleModel.create({
      key: `queue_processor_${suffix}`,
      name: 'Synthetic processor',
      kind: 'admin',
      permissions: ['orders.process'],
    });
    const partnerRole = await RoleModel.create({
      key: `queue_partner_${suffix}`,
      name: 'Synthetic partner viewer',
      kind: 'partner',
      permissions: ['orders.view', 'orders.assign'],
    });
    await UserRoleModel.create([
      { userId: admin.id, roleId: adminRole._id },
      { userId: viewer.id, roleId: viewerRole._id },
      { userId: processorA.id, roleId: processorRole._id },
      { userId: processorB.id, roleId: processorRole._id },
      { userId: partner.id, roleId: partnerRole._id },
    ]);
    const actors = new Map([
      [admin.id, createActor({ userId: admin.id, kind: 'admin' })],
      [viewer.id, createActor({ userId: viewer.id, kind: 'admin' })],
      [
        partner.id,
        createActor(
          { userId: partner.id, kind: 'partner' },
          { partnerId: new Types.ObjectId().toHexString() },
        ),
      ],
    ]);
    const queueApi = express();
    queueApi.use(express.json());
    queueApi.use((request, response, next) => {
      response.locals.actor = actors.get(request.header('x-queue-actor') ?? '');
      next();
    });
    const repository = new MongooseOrderQueueRepository(true);
    queueApi.use(
      createAdminOrderQueueRouter(new MongoosePermissionResolver(), auditRepository, repository),
    );
    const partnerId = new Types.ObjectId();
    const createOrder = async (number: string) =>
      OrderModel.create({
        number,
        partnerId,
        customerId: new Types.ObjectId(),
        serviceId: new Types.ObjectId(),
        formVersion: 1,
        formData: { synthetic: true },
        status: 'submitted',
        pricePaise: 12_000,
        gstPaise: 2_160,
        customerFeePaise: 0,
        submittedAt: new Date('2026-11-28T00:00:00.000Z'),
        slaDueAt: new Date('2026-11-29T00:00:00.000Z'),
        slaPausedTotalSubmittedSec: 0,
      });
    const [manualOrder, ...roundRobinOrders] = await Promise.all([
      createOrder(`SYN-QUEUE-${suffix}-MANUAL`),
      ...Array.from({ length: 4 }, (_, index) => createOrder(`SYN-QUEUE-${suffix}-RR-${index}`)),
    ]);
    if (!manualOrder) throw new Error('Synthetic queue fixture missing');
    const closedAssignment = await request(queueApi)
      .post(`/admin/orders/${manualOrder._id}/assign`)
      .set('x-queue-actor', admin.id)
      .send({ userId: processorA.id });
    expect(closedAssignment.status).toBe(423);
    expect((await OrderModel.findById(manualOrder._id).lean().exec())?.assignedTo).toBeUndefined();
    const closedQueue = await request(queueApi)
      .get('/admin/orders?status=submitted')
      .set('x-queue-actor', viewer.id);
    expect(closedQueue.body.processors).toEqual([]);
    await database.collection('settings').insertOne({
      key: 'oa06_order_assignments',
      approved: true,
      approvedBy: new Types.ObjectId(admin.id),
      approvedAt: new Date(),
    });
    const queryOpenedAt = new Date(Date.now() - 60 * 60 * 1000);
    await OrderModel.updateOne(
      { _id: manualOrder._id },
      {
        $set: {
          queries: [
            {
              raisedBy: new Types.ObjectId(admin.id),
              reason: 'Synthetic missing field',
              dueAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
              openedAt: queryOpenedAt,
            },
          ],
        },
      },
    ).exec();

    const viewerList = await request(queueApi)
      .get('/admin/orders?status=submitted&assignedTo=unassigned')
      .set('x-queue-actor', viewer.id);
    expect(viewerList.status).toBe(200);
    expect(viewerList.body.items).toHaveLength(5);
    const queryPausedOrder = viewerList.body.items.find(
      (item: { id: string }) => item.id === String(manualOrder._id),
    );
    expect(queryPausedOrder.queryOpen).toBe(true);
    expect(new Date(queryPausedOrder.slaDueAt).getTime()).toBeGreaterThan(
      new Date('2026-11-29T00:00:00.000Z').getTime(),
    );
    expect(viewerList.body.processors).toEqual(
      expect.arrayContaining([
        { id: processorA.id, name: expect.any(String) },
        { id: processorB.id, name: expect.any(String) },
      ]),
    );
    const deniedAssign = await request(queueApi)
      .post(`/admin/orders/${manualOrder._id}/assign`)
      .set('x-queue-actor', viewer.id)
      .send({ userId: processorA.id });
    expect(deniedAssign.status).toBe(403);
    const partnerDenied = await request(queueApi)
      .get('/admin/orders')
      .set('x-queue-actor', partner.id);
    expect(partnerDenied.status).toBe(403);
    const invalidProcessor = await request(queueApi)
      .post(`/admin/orders/${manualOrder._id}/assign`)
      .set('x-queue-actor', admin.id)
      .send({ userId: viewer.id });
    expect(invalidProcessor.status).toBe(422);

    const manuallyAssigned = await request(queueApi)
      .post(`/admin/orders/${manualOrder._id}/assign`)
      .set('x-queue-actor', admin.id)
      .send({ userId: processorA.id });
    expect(manuallyAssigned.status).toBe(200);
    expect(manuallyAssigned.body.item.assignedTo).toBe(processorA.id);
    const filtered = await request(queueApi)
      .get('/admin/orders?status=submitted&assignedTo=unassigned&page=1&pageSize=2')
      .set('x-queue-actor', viewer.id);
    expect(filtered.body).toMatchObject({ page: 1, pageSize: 2, total: 4 });
    expect(filtered.body.items).toHaveLength(2);

    const assigned = await Promise.all(
      roundRobinOrders.map((order) =>
        request(queueApi)
          .post(`/admin/orders/${order!._id}/assign-round-robin`)
          .set('x-queue-actor', admin.id),
      ),
    );
    expect(assigned.every((response) => response.status === 200)).toBe(true);
    const rrAssignees = await OrderModel.find({
      _id: { $in: roundRobinOrders.map((order) => order!._id) },
    })
      .select('assignedTo')
      .lean()
      .exec();
    expect(rrAssignees).toHaveLength(4);
    const rrCandidateIds = (viewerList.body.processors as Array<{ id: string }>).map(
      (processor) => processor.id,
    );
    expect(rrAssignees.every((order) => rrCandidateIds.includes(String(order.assignedTo)))).toBe(
      true,
    );
    const rrCounts = rrCandidateIds.map(
      (id) => rrAssignees.filter((order) => String(order.assignedTo) === id).length,
    );
    expect(rrCounts.length).toBeGreaterThanOrEqual(2);
    expect(Math.max(...rrCounts) - Math.min(...rrCounts)).toBeLessThanOrEqual(1);
    expect(
      await OrderEventModel.countDocuments({
        eventType: 'assigned',
        orderId: { $in: [manualOrder._id, ...roundRobinOrders.map((order) => order!._id)] },
      }),
    ).toBe(5);
    const audit = await auditRepository.find({
      entity: 'order',
      entityId: String(manualOrder._id),
      page: 1,
      pageSize: 10,
    });
    expect(audit.items.some((entry) => entry.action === 'order.assignment.manual')).toBe(true);
    expect(JSON.stringify(audit.items)).not.toContain('queue-processor-a');
    await expect(
      repository.list(
        createActor(
          { userId: partner.id, kind: 'partner' },
          { partnerId: partnerId.toHexString() },
        ),
        { page: 1, pageSize: 25 },
      ),
    ).rejects.toThrow('ADMIN_ACTOR_REQUIRED');
    await OrderModel.deleteMany({
      _id: { $in: [manualOrder._id, ...roundRobinOrders.map((order) => order!._id)] },
    }).exec();
    await OrderEventModel.deleteMany({
      orderId: { $in: [manualOrder._id, ...roundRobinOrders.map((order) => order!._id)] },
    }).exec();
    await UserRoleModel.deleteMany({
      roleId: { $in: [adminRole._id, viewerRole._id, processorRole._id, partnerRole._id] },
    }).exec();
    await RoleModel.deleteMany({
      _id: { $in: [adminRole._id, viewerRole._id, processorRole._id, partnerRole._id] },
    }).exec();
    await UserModel.deleteMany({
      _id: { $in: [admin.id, viewer.id, processorA.id, processorB.id, partner.id] },
    }).exec();
  });

  it('applies the M5-01 catalogue, customer, and order schema migration idempotently', async () => {
    const database = testConnection.db;
    if (!database) throw new Error('Test database is unavailable');
    await migrateCatalogueOrders(database);
    await migrateCatalogueOrders(database);
    await migrateOrderDraftIdempotency(database);
    await migrateOrderSubmitIdempotency(database);
    for (const name of [
      'service_categories',
      'services',
      'service_forms',
      'service_documents',
      'customers',
      'orders',
      'order_events',
    ])
      expect(await database.listCollections({ name }).hasNext()).toBe(true);
    const orderIndexes = await database.collection('orders').indexes();
    expect(orderIndexes.map(({ name }) => name)).toContain('orders_assignee_status_created');
    expect(orderIndexes.map(({ name }) => name)).toContain('orders_partner_draft_key_unique');
    const eventIndexes = await database.collection('order_events').indexes();
    expect(eventIndexes.map(({ name }) => name)).toContain('order_events_order_timeline');
  });

  it('keeps order drafts permissioned, partner-scoped, price-safe, private and idempotent', async () => {
    const database = testConnection.db;
    if (!database) throw new Error('Test database is unavailable');
    await migrateCatalogueOrders(database);
    await migrateOrderDraftIdempotency(database);
    await migrateOrderSubmitIdempotency(database);
    const suffix = randomUUID().replaceAll('-', '').slice(0, 10);
    const ownerA = await createTestUser('partner', `draft-owner-a-${suffix}`);
    const ownerB = await createTestUser('partner', `draft-owner-b-${suffix}`);
    const viewer = await createTestUser('partner', `draft-viewer-${suffix}`);
    const createRole = await RoleModel.create({
      key: `draft_creator_${suffix}`,
      name: 'Synthetic order draft creator',
      kind: 'partner',
      permissions: ['orders.create'],
    });
    const viewRole = await RoleModel.create({
      key: `draft_viewer_${suffix}`,
      name: 'Synthetic order draft viewer',
      kind: 'partner',
      permissions: ['orders.view'],
    });
    await UserRoleModel.create([
      { userId: ownerA.id, roleId: createRole._id },
      { userId: ownerB.id, roleId: createRole._id },
      { userId: viewer.id, roleId: viewRole._id },
    ]);
    const plan = await PlanModel.create({
      key: `draft_plan_${suffix}`,
      name: 'Synthetic draft plan',
      tier: 'retailer',
      priceMinPaise: 1,
      priceMaxPaise: 2,
      idQuota: null,
      gstRateBp: 0,
      features: { synthetic: true },
      active: true,
      needsReview: false,
    });
    const partnerA = await PartnerModel.create({
      code: `DRAFTA${suffix}`,
      path: `/${suffix}`,
      tier: 'retailer',
      planId: plan._id,
      status: 'active',
      needsReview: false,
      seatsReserved: 0,
      businessName: 'Synthetic partner A',
      legalType: 'synthetic',
      address: 'Synthetic address',
      pin: '000000',
      state: 'Synthetic state',
    });
    const partnerB = await PartnerModel.create({
      code: `DRAFTB${suffix}`,
      path: `/${suffix}b`,
      tier: 'retailer',
      planId: plan._id,
      status: 'active',
      needsReview: false,
      seatsReserved: 0,
      businessName: 'Synthetic partner B',
      legalType: 'synthetic',
      address: 'Synthetic address',
      pin: '000000',
      state: 'Synthetic state',
    });
    const category = await ServiceCategoryModel.create({
      key: `draft_${suffix}`,
      name: 'Synthetic category',
      sortOrder: 0,
      active: true,
    });
    const service = await ServiceModel.create({
      categoryId: category._id,
      key: `draft_service_${suffix}`,
      name: 'Synthetic reviewed service',
      description: 'Synthetic test fixture only',
      pricePaise: 12_345,
      gstRateBp: 1_800,
      tatHours: 24,
      active: true,
      needsReview: false,
      allowedPlanIds: [plan._id],
    });
    await ServiceFormModel.create({
      serviceId: service._id,
      version: 1,
      published: true,
      schema: {
        sections: [
          {
            id: 'identity',
            title: 'Synthetic identity',
            fields: [{ id: 'case_ref', label: 'Case reference', type: 'text', required: false }],
          },
        ],
      },
    });
    const requiredDoc = await ServiceDocumentModel.create({
      serviceId: service._id,
      docType: 'identity_copy',
      required: true,
      helpText: 'Synthetic test requirement',
    });
    const customer = await CustomerModel.create({
      partnerId: partnerA._id,
      name: 'Synthetic customer A',
      mobile: '+910000000001',
      status: 'active',
    });
    const partnerCustomer = await CustomerModel.create({
      partnerId: partnerB._id,
      name: 'Synthetic customer B',
      mobile: '+910000000002',
      status: 'active',
    });
    const actors = new Map([
      [
        ownerA.id,
        createActor({ userId: ownerA.id, kind: 'partner' }, { partnerId: String(partnerA._id) }),
      ],
      [
        ownerB.id,
        createActor({ userId: ownerB.id, kind: 'partner' }, { partnerId: String(partnerB._id) }),
      ],
      [
        viewer.id,
        createActor({ userId: viewer.id, kind: 'partner' }, { partnerId: String(partnerA._id) }),
      ],
    ]);
    const draftsApi = express();
    draftsApi.use(express.json());
    draftsApi.use((request, response, next) => {
      response.locals.actor = actors.get(request.header('x-draft-actor') ?? '') ?? undefined;
      next();
    });
    const repository = new MongooseOrderDraftRepository({
      signPut: async (key) => `https://private.example.test/${key}?signed=synthetic`,
      objectExists: async () => true,
    });
    draftsApi.use(
      createPartnerOrderDraftsRouter(new MongoosePermissionResolver(), auditRepository, repository),
    );

    const forbidden = await request(draftsApi)
      .get('/orders/drafts/options')
      .set('x-draft-actor', viewer.id);
    expect(forbidden.status).toBe(403);
    expect(
      (await request(draftsApi).get('/orders/drafts/options').set('x-draft-actor', ownerA.id)).body,
    ).toMatchObject({
      services: [
        {
          id: String(service._id),
          pricePaise: 12_345,
          gstRateBp: 1_800,
          gstPaise: 2_222,
          totalPaise: 14_567,
          documents: [{ id: String(requiredDoc._id), required: true }],
        },
      ],
      customers: [{ id: String(customer._id) }],
    });
    const draftKey = randomUUID();
    const payload = {
      draftKey,
      serviceId: String(service._id),
      customerId: String(customer._id),
      formData: { case_ref: 'SYNTHETIC-REF' },
    };
    const [saved, retry] = await Promise.all([
      request(draftsApi).post('/orders/drafts').set('x-draft-actor', ownerA.id).send(payload),
      request(draftsApi).post('/orders/drafts').set('x-draft-actor', ownerA.id).send(payload),
    ]);
    expect(saved.status, `${JSON.stringify(saved.body)} ${saved.text}`).toBe(200);
    expect(retry.status, `${JSON.stringify(retry.body)} ${retry.text}`).toBe(200);
    expect(saved.body.id).toBe(retry.body.id);
    expect(saved.body.documents).toEqual([]);
    expect(JSON.stringify(saved.body)).not.toContain('private.example.test');
    const replay = await request(draftsApi)
      .put(`/orders/drafts/${draftKey}`)
      .set('x-draft-actor', ownerA.id)
      .send(payload);
    expect(replay.body.formData.case_ref).toBe('SYNTHETIC-REF');
    const crossActor = await request(draftsApi)
      .get(`/orders/drafts/${draftKey}`)
      .set('x-draft-actor', ownerB.id);
    expect(crossActor.status).toBe(404);
    expect(
      (await request(draftsApi).get(`/orders/drafts/${draftKey}`).set('x-draft-actor', viewer.id))
        .status,
    ).toBe(403);
    const upload = await request(draftsApi)
      .post(`/orders/drafts/${draftKey}/documents`)
      .set('x-draft-actor', ownerA.id)
      .send({
        documentType: 'identity_copy',
        fileName: 'synthetic.pdf',
        contentType: 'application/pdf',
        size: 12,
      });
    expect(upload.body).toMatchObject({
      url: expect.stringContaining('signed=synthetic'),
      expiresInSeconds: 600,
    });
    const documentId = upload.body.id as string;
    expect(documentId).toMatch(/^[a-f\d]{24}$/iu);
    expect(upload.body.fileKey).toBeUndefined();
    const ownerDraftResponse = await request(draftsApi)
      .get(`/orders/drafts/${draftKey}`)
      .set('x-draft-actor', ownerA.id);
    expect(JSON.stringify(ownerDraftResponse.body)).not.toContain('private.example.test');
    expect(JSON.stringify(ownerDraftResponse.body)).not.toContain('order-drafts/');
    expect(
      (
        await request(draftsApi)
          .post(`/orders/drafts/${draftKey}/documents/${documentId}/complete`)
          .set('x-draft-actor', ownerB.id)
      ).status,
    ).toBe(404);
    expect(
      (
        await request(draftsApi)
          .post(`/orders/drafts/${draftKey}/documents/${documentId}/complete`)
          .set('x-draft-actor', ownerA.id)
      ).status,
    ).toBe(204);
    const ownerActor = actors.get(ownerA.id);
    if (!ownerActor) throw new Error('Synthetic owner Actor missing');
    const submissionEngine = new MongooseOrderSubmissionRepository(true);
    await migrateWalletLedger(database);
    await database.collection('settings').deleteOne({ key: 'oa03_service_terms' });
    expect(
      await submissionEngine.submit(ownerActor, draftKey, 'synthetic-missing-terms-key-01'),
    ).toMatchObject({ kind: 'closed', code: 'ORDER_SUBMISSION_UNAPPROVED' });
    await database.collection('settings').insertOne({
      key: 'oa03_service_terms',
      approved: false,
      approvedAt: null,
      approvedBy: null,
      services: {},
    });
    expect(
      await submissionEngine.submit(ownerActor, draftKey, 'synthetic-unapproved-terms-key'),
    ).toMatchObject({ kind: 'closed', code: 'ORDER_SUBMISSION_UNAPPROVED' });
    expect(await OrderModel.findOne({ clientDraftKey: draftKey }).lean().exec()).toMatchObject({
      status: 'draft',
    });
    expect(await OrderEventModel.countDocuments({ partnerId: partnerA._id }).exec()).toBe(0);
    expect(
      await LedgerEntryModel.countDocuments({ partnerId: partnerA._id, referenceType: 'order' }),
    ).toBe(0);

    const ledger = new MongooseLedgerRepository();
    const wallet = await ledger.createWallet(ownerActor);
    await ledger.post(ownerActor, {
      walletId: String(wallet._id),
      type: 'topup',
      amountPaise: 50_000,
      referenceType: 'synthetic_test_funding',
      referenceId: randomUUID(),
      idempotencyKey: `synthetic-test-funding-${randomUUID()}`,
      memo: 'Synthetic test funding only',
    });
    await database.collection('settings').updateOne(
      { key: 'oa03_service_terms' },
      {
        $set: {
          approved: true,
          approvedAt: new Date(),
          approvedBy: new Types.ObjectId(ownerA.id),
          services: {
            [String(service._id)]: {
              eligible: true,
              pricePaise: 12_001,
              gstRateBp: 1_801,
              taxTreatment: 'exclusive',
              turnaroundHours: 48,
              requiredDocuments: ['identity_copy'],
              deliverables: ['Synthetic test deliverable'],
              cancellationPolicy: 'Synthetic test cancellation policy',
              refundPolicy: 'Synthetic test refund policy',
              saleTerms: 'Synthetic test sale terms',
              termsVersion: 'synthetic-v1',
            },
          },
        },
      },
    );
    const submissionApi = express();
    submissionApi.use(express.json());
    submissionApi.use((request, response, next) => {
      response.locals.actor = actors.get(request.header('x-draft-actor') ?? '') ?? undefined;
      next();
    });
    submissionApi.use(
      createPartnerOrderDraftsRouter(
        new MongoosePermissionResolver(),
        auditRepository,
        repository,
        submissionEngine,
      ),
    );
    const submitted = await request(submissionApi)
      .post(`/orders/drafts/${draftKey}/submit`)
      .set('x-draft-actor', ownerA.id)
      .set('Idempotency-Key', 'synthetic-submit-approved-key-01');
    expect(submitted.status).toBe(201);
    expect(submitted.body).toMatchObject({
      status: 'submitted',
      pricePaise: 12_001,
      gstPaise: 2_161,
      termsVersion: 'synthetic-v1',
    });
    expect(
      new Date(submitted.body.slaDueAt).getTime() - new Date(submitted.body.submittedAt).getTime(),
    ).toBe(48 * 60 * 60 * 1000);
    expect(JSON.stringify(submitted.body)).not.toContain('order-drafts/');
    const submittedReplay = await request(submissionApi)
      .post(`/orders/drafts/${draftKey}/submit`)
      .set('x-draft-actor', ownerA.id)
      .set('Idempotency-Key', 'synthetic-submit-approved-key-01');
    expect(submittedReplay.status).toBe(200);
    expect(submittedReplay.body._id).toBe(submitted.body._id);
    expect(
      (
        await request(submissionApi)
          .post(`/orders/drafts/${draftKey}/submit`)
          .set('x-draft-actor', viewer.id)
          .set('Idempotency-Key', 'synthetic-viewer-submit-key')
      ).status,
    ).toBe(403);
    expect(
      (
        await request(submissionApi)
          .post(`/orders/drafts/${draftKey}/submit`)
          .set('x-draft-actor', ownerB.id)
          .set('Idempotency-Key', 'synthetic-cross-actor-submit-key')
      ).status,
    ).toBe(404);
    const submitAudit = await auditRepository.find({
      actorUserId: ownerA.id,
      action: 'order.submitted',
      entity: 'order',
      page: 1,
      pageSize: 10,
    });
    expect(submitAudit.total).toBe(1);
    expect(JSON.stringify(submitAudit.items)).not.toContain('SYNTHETIC-REF');
    expect(await OrderEventModel.countDocuments({ partnerId: partnerA._id }).exec()).toBe(1);
    expect(
      await LedgerEntryModel.countDocuments({
        partnerId: partnerA._id,
        referenceType: 'order',
        type: 'hold',
      }).exec(),
    ).toBe(1);
    const preparePrivateDocument = async (actor: NonNullable<typeof ownerActor>, key: string) => {
      const saved = await repository.save(actor, {
        draftKey: key,
        serviceId: String(service._id),
        customerId:
          actor.partnerId === String(partnerA._id)
            ? String(customer._id)
            : String(partnerCustomer._id),
        formData: { case_ref: 'SYNTHETIC-REF' },
      });
      if (!saved) throw new Error('Synthetic order draft was rejected');
      const uploadResult = await repository.createDocumentUpload(actor, key, {
        documentType: 'identity_copy',
        fileName: 'synthetic.pdf',
        contentType: 'application/pdf',
        size: 12,
      });
      if (!uploadResult) throw new Error('Synthetic private upload was rejected');
      if (!(await repository.completeDocumentUpload(actor, key, uploadResult.id)))
        throw new Error('Synthetic private upload did not complete');
    };

    const rollbackDraftKey = randomUUID();
    await preparePrivateDocument(ownerActor, rollbackDraftKey);
    const rollbackEngine = new MongooseOrderSubmissionRepository(true, ledger, () => {
      throw new Error('SYNTHETIC_FORCED_ROLLBACK');
    });
    const beforeRollbackEvents = await OrderEventModel.countDocuments({ partnerId: partnerA._id });
    const beforeRollbackHolds = await LedgerEntryModel.countDocuments({
      partnerId: partnerA._id,
      referenceType: 'order',
      type: 'hold',
    });
    await expect(
      rollbackEngine.submit(ownerActor, rollbackDraftKey, 'synthetic-rollback-submit-key'),
    ).rejects.toThrow('SYNTHETIC_FORCED_ROLLBACK');
    expect(
      await OrderModel.findOne({ clientDraftKey: rollbackDraftKey }).lean().exec(),
    ).toMatchObject({
      status: 'draft',
      number: expect.stringMatching(/^DRAFT-/u),
    });
    expect(await OrderEventModel.countDocuments({ partnerId: partnerA._id })).toBe(
      beforeRollbackEvents,
    );
    expect(
      await LedgerEntryModel.countDocuments({
        partnerId: partnerA._id,
        referenceType: 'order',
        type: 'hold',
      }),
    ).toBe(beforeRollbackHolds);

    const concurrentDraftKey = randomUUID();
    await preparePrivateDocument(ownerActor, concurrentDraftKey);
    const concurrentResults = await Promise.all([
      submissionEngine.submit(ownerActor, concurrentDraftKey, 'synthetic-concurrent-submit-key'),
      submissionEngine.submit(ownerActor, concurrentDraftKey, 'synthetic-concurrent-submit-key'),
    ]);
    expect(concurrentResults.map(({ kind }) => kind).sort()).toEqual(['replay', 'submitted']);
    expect(await OrderEventModel.countDocuments({ partnerId: partnerA._id })).toBe(2);
    expect(
      await LedgerEntryModel.countDocuments({
        partnerId: partnerA._id,
        referenceType: 'order',
        type: 'hold',
      }),
    ).toBe(2);

    const ownerBActor = actors.get(ownerB.id);
    if (!ownerBActor) throw new Error('Synthetic second partner Actor missing');
    const underfundedDraftKey = randomUUID();
    const underfundedDraft = await repository.save(ownerBActor, {
      draftKey: underfundedDraftKey,
      serviceId: String(service._id),
      customerId: String(partnerCustomer._id),
      formData: { case_ref: 'SYNTHETIC-REF' },
    });
    expect(underfundedDraft).toBeTruthy();
    await ledger.createWallet(ownerBActor);
    const missingDocument = await request(submissionApi)
      .post(`/orders/drafts/${underfundedDraftKey}/submit`)
      .set('x-draft-actor', ownerB.id)
      .set('Idempotency-Key', 'synthetic-missing-document-key');
    expect(missingDocument.status).toBe(400);
    expect(missingDocument.body.code).toBe('ORDER_INVALID');
    await preparePrivateDocument(ownerBActor, underfundedDraftKey);
    const insufficient = await request(submissionApi)
      .post(`/orders/drafts/${underfundedDraftKey}/submit`)
      .set('x-draft-actor', ownerB.id)
      .set('Idempotency-Key', 'synthetic-insufficient-funds-key');
    expect(insufficient.status).toBe(409);
    expect(insufficient.body.code).toBe('WALLET_INSUFFICIENT');
    expect(
      await OrderModel.findOne({ clientDraftKey: underfundedDraftKey }).lean().exec(),
    ).toMatchObject({ status: 'draft' });
    expect(await OrderEventModel.countDocuments({ partnerId: partnerB._id })).toBe(0);
    expect(
      await LedgerEntryModel.countDocuments({
        partnerId: partnerB._id,
        referenceType: 'order',
      }),
    ).toBe(0);

    const savedDraft = await OrderModel.findOne({ clientDraftKey: draftKey })
      .select('+documents.fileKey')
      .lean()
      .exec();
    expect(savedDraft?.status).toBe('submitted');
    expect(savedDraft?.documents[0]?.status).toBe('uploaded');
    await ServiceModel.updateOne({ _id: service._id }, { $set: { active: false } }).exec();
    expect(
      (await request(draftsApi).get('/orders/drafts/options').set('x-draft-actor', ownerA.id)).body
        .services,
    ).toEqual([]);
    expect(
      (
        await request(draftsApi)
          .post('/orders/drafts')
          .set('x-draft-actor', ownerA.id)
          .send({ ...payload, draftKey: randomUUID() })
      ).status,
    ).toBe(409);
    const draftAudit = await auditRepository.find({
      action: 'order.draft.created',
      entityId: draftKey,
      page: 1,
      pageSize: 10,
    });
    expect(draftAudit.total).toBeGreaterThan(0);
    expect(JSON.stringify(draftAudit.items)).not.toContain('SYNTHETIC-REF');
    expect(listRouteDeclarations(app).some(({ path }) => path === '/orders/:id/submit')).toBe(
      false,
    );
    const beforeClosedSubmit = {
      orders: await OrderModel.countDocuments({ clientDraftKey: draftKey }).exec(),
      events: await OrderEventModel.countDocuments({ partnerId: partnerA }).exec(),
      ledger: await LedgerEntryModel.countDocuments({
        partnerId: partnerA,
        referenceType: 'order',
      }).exec(),
    };
    const closedSubmit = await request(draftsApi)
      .post(`/orders/drafts/${draftKey}/submit`)
      .set('x-draft-actor', ownerA.id)
      .set('Idempotency-Key', 'synthetic-submit-key-0001');
    expect(closedSubmit.status).toBe(423);
    expect(closedSubmit.body.code).toBe('ORDER_SUBMISSION_CLOSED');
    expect({
      orders: await OrderModel.countDocuments({ clientDraftKey: draftKey }).exec(),
      events: await OrderEventModel.countDocuments({ partnerId: partnerA }).exec(),
      ledger: await LedgerEntryModel.countDocuments({
        partnerId: partnerA,
        referenceType: 'order',
      }).exec(),
    }).toEqual(beforeClosedSubmit);

    await OrderModel.deleteMany({
      clientDraftKey: {
        $in: [draftKey, rollbackDraftKey, concurrentDraftKey, underfundedDraftKey],
      },
    }).exec();
    await OrderEventModel.deleteMany({ partnerId: partnerA._id }).exec();
    await OrderEventModel.deleteMany({ partnerId: partnerB._id }).exec();
    await LedgerEntryModel.deleteMany({ partnerId: partnerA._id }).exec();
    await LedgerEntryModel.deleteMany({ partnerId: partnerB._id }).exec();
    await WalletModel.deleteMany({ partnerId: partnerA._id }).exec();
    await WalletModel.deleteMany({ partnerId: partnerB._id }).exec();
    await database.collection('settings').deleteOne({ key: 'oa03_service_terms' });
    await CustomerModel.deleteMany({ _id: { $in: [customer._id, partnerCustomer._id] } }).exec();
    await ServiceDocumentModel.deleteOne({ _id: requiredDoc._id }).exec();
    await ServiceFormModel.deleteOne({ serviceId: service._id }).exec();
    await ServiceModel.deleteOne({ _id: service._id }).exec();
    await ServiceCategoryModel.deleteOne({ _id: category._id }).exec();
    await PartnerModel.deleteMany({ _id: { $in: [partnerA._id, partnerB._id] } }).exec();
    await PlanModel.deleteOne({ _id: plan._id }).exec();
    await UserRoleModel.deleteMany({ roleId: { $in: [createRole._id, viewRole._id] } }).exec();
    await RoleModel.deleteMany({ _id: { $in: [createRole._id, viewRole._id] } }).exec();
    await UserModel.deleteMany({ _id: { $in: [ownerA.id, ownerB.id, viewer.id] } }).exec();
  });

  it('keeps M5-02 catalogue admin writes permissioned, audited, and disabled for ordering', async () => {
    const database = testConnection.db;
    if (!database) throw new Error('Test database is unavailable');
    await migrateCatalogueOrders(database);
    await migrateCatalogueReleases(database);
    await migrateCatalogueReleaseChain(database);
    const priorService = await ServiceModel.create({
      categoryId: new Types.ObjectId(),
      key: `legacy_active_${randomUUID().slice(0, 8)}`,
      name: 'Synthetic prior service',
      description: 'Synthetic migration fixture',
      pricePaise: 123,
      gstRateBp: 0,
      tatHours: 1,
      allowedPlanIds: [],
      active: true,
      needsReview: false,
    });
    await migrateCatalogueReviewGate(database);
    await migrateCatalogueReviewGate(database);
    expect(await ServiceModel.findById(priorService._id).lean().exec()).toMatchObject({
      active: false,
      needsReview: true,
    });
    await ServiceModel.deleteOne({ _id: priorService._id }).exec();
    const suffix = randomUUID().replaceAll('-', '').slice(0, 10);
    const admin = await createTestUser('admin', `catalogue-admin-${suffix}`);
    const viewer = await createTestUser('admin', `catalogue-viewer-${suffix}`);
    const partner = await createTestUser('partner', `catalogue-partner-${suffix}`);
    const adminRole = await RoleModel.create({
      key: `catalogue_admin_${suffix}`,
      name: 'Synthetic catalogue admin',
      kind: 'admin',
      permissions: ['services.view', 'services.manage'],
    });
    const partnerRole = await RoleModel.create({
      key: `catalogue_partner_${suffix}`,
      name: 'Synthetic catalogue partner',
      kind: 'partner',
      permissions: ['services.view', 'services.manage'],
    });
    const viewerRole = await RoleModel.create({
      key: `catalogue_viewer_${suffix}`,
      name: 'Synthetic catalogue viewer',
      kind: 'admin',
      permissions: ['services.view'],
    });
    await UserRoleModel.create([
      { userId: admin.id, roleId: adminRole.id },
      { userId: viewer.id, roleId: viewerRole.id },
      { userId: partner.id, roleId: partnerRole.id },
    ]);
    const catalogueApi = express();
    catalogueApi.use(express.json());
    catalogueApi.use((request, response, next) => {
      const kind = request.header('x-actor-kind');
      const isAdmin = kind !== 'partner';
      response.locals.actor = createActor({
        userId: kind === 'partner' ? partner.id : kind === 'viewer' ? viewer.id : admin.id,
        kind: isAdmin ? 'admin' : 'partner',
      });
      next();
    });
    catalogueApi.use(createAdminCatalogueRouter(new MongoosePermissionResolver(), auditRepository));
    catalogueApi.use(
      createAdminServiceFormsRouter(new MongoosePermissionResolver(), auditRepository),
    );

    const plan = await PlanModel.create({
      key: `catalogue_plan_${suffix}`,
      name: 'Synthetic visibility plan',
      tier: 'retailer',
      priceMinPaise: 0,
      priceMaxPaise: 0,
      idQuota: 1,
      gstRateBp: 0,
      active: false,
      needsReview: true,
    });
    const partnerList = await request(catalogueApi)
      .get('/admin/services')
      .set('x-actor-kind', 'partner');
    expect(partnerList.status).toBe(403);
    expect(
      (
        await request(catalogueApi)
          .post('/admin/categories')
          .set('x-actor-kind', 'viewer')
          .send({
            key: `viewer_denied_${suffix}`,
            name: 'Denied synthetic category',
            sortOrder: 1,
          })
      ).status,
    ).toBe(403);
    const category = await request(catalogueApi)
      .post('/admin/categories')
      .set('x-actor-kind', 'admin')
      .send({ key: `synthetic_${suffix}`, name: 'Synthetic category', sortOrder: 1 });
    expect(category.status).toBe(201);
    expect(category.body.active).toBe(true);
    const categoryUpdated = await request(catalogueApi)
      .patch(`/admin/categories/${category.body.id}`)
      .set('x-actor-kind', 'admin')
      .send({ name: 'Synthetic category revised' });
    expect(categoryUpdated.status).toBe(200);
    const invalidAmount = await request(catalogueApi)
      .post('/admin/services')
      .set('x-actor-kind', 'admin')
      .send({
        categoryId: category.body.id,
        key: `invalid_${suffix}`,
        name: 'Synthetic invalid',
        description: 'Synthetic fixture',
        pricePaise: 12.5,
        gstRateBp: 1_800,
        tatHours: 48,
        allowedPlanIds: [String(plan._id)],
      });
    expect(invalidAmount.status).toBe(400);
    const invalidTax = await request(catalogueApi)
      .post('/admin/services')
      .set('x-actor-kind', 'admin')
      .send({
        categoryId: category.body.id,
        key: `invalid_tax_${suffix}`,
        name: 'Synthetic invalid tax',
        description: 'Synthetic fixture',
        pricePaise: 12_500,
        gstRateBp: 100_001,
        tatHours: 48,
        allowedPlanIds: [String(plan._id)],
      });
    expect(invalidTax.status).toBe(400);
    const serviceInput = {
      categoryId: category.body.id,
      key: `synthetic_service_${suffix}`,
      name: 'Synthetic reviewed service',
      description: 'Synthetic fixture only',
      pricePaise: 12_345,
      gstRateBp: 1_800,
      tatHours: 48,
      allowedPlanIds: [String(plan._id)],
    };
    const created = await request(catalogueApi)
      .post('/admin/services')
      .set('x-actor-kind', 'admin')
      .send(serviceInput);
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    expect(created.body).toMatchObject({
      active: false,
      needsReview: true,
      allowedPlanIds: [String(plan._id)],
    });
    const sampleSchema = {
      sections: [
        {
          id: 'basic_info',
          title: 'Basic information',
          fields: [
            {
              id: 'legal_name',
              type: 'text',
              label: 'Synthetic legal name',
              required: true,
              validation: { min: 2, max: 120 },
            },
            {
              id: 'entity_type',
              type: 'select',
              label: 'Synthetic entity type',
              options: ['Synthetic A', 'Synthetic B'],
            },
            {
              id: 'multiple_services',
              type: 'multi_select',
              label: 'Synthetic choices',
              options: ['A', 'B'],
            },
            { id: 'accept', type: 'checkbox', label: 'Synthetic acceptance' },
            { id: 'start_date', type: 'date', label: 'Synthetic date' },
            {
              id: 'notes',
              type: 'textarea',
              label: 'Synthetic notes',
              visibleWhen: { fieldId: 'accept', equals: true },
            },
            { id: 'contact_address', type: 'address', label: 'Synthetic address' },
            { id: 'proof_file', type: 'file', label: 'Synthetic file', accept: ['.pdf'] },
            {
              id: 'count',
              type: 'number',
              label: 'Synthetic number',
              validation: { min: 1, max: 9, pattern: '^\\d+$' },
            },
            {
              id: 'items',
              type: 'repeatable_group',
              label: 'Synthetic group',
              minItems: 1,
              maxItems: 3,
              fields: [{ id: 'item_name', type: 'text', label: 'Synthetic item' }],
            },
          ],
        },
      ],
    };
    const formDraft = await request(catalogueApi)
      .post(`/admin/services/${created.body.id}/forms`)
      .set('x-actor-kind', 'admin')
      .send({ schema: sampleSchema });
    expect(formDraft.status, JSON.stringify(formDraft.body)).toBe(201);
    expect(formDraft.body).toMatchObject({ version: 1, published: false, schema: sampleSchema });
    const formPublish = await request(catalogueApi)
      .post(`/admin/services/${created.body.id}/forms`)
      .set('x-actor-kind', 'admin')
      .send({ schema: sampleSchema, published: true });
    expect(formPublish.status, JSON.stringify(formPublish.body)).toBe(201);
    expect(formPublish.body).toMatchObject({ version: 2, published: true });
    expect(
      (await ServiceFormModel.findOne({ serviceId: created.body.id, version: 2 }).lean().exec())
        ?.publishedAt,
    ).toBeTruthy();
    const deniedFormPublish = await request(catalogueApi)
      .post(`/admin/services/${created.body.id}/forms`)
      .set('x-actor-kind', 'viewer')
      .send({ schema: sampleSchema, published: true });
    expect(deniedFormPublish.status).toBe(403);
    const badConditional = structuredClone(sampleSchema);
    badConditional.sections[0]!.fields[5]!.visibleWhen = { fieldId: 'unknown', equals: true };
    expect(
      (
        await request(catalogueApi)
          .post(`/admin/services/${created.body.id}/forms`)
          .set('x-actor-kind', 'admin')
          .send({ schema: badConditional })
      ).status,
    ).toBe(400);
    const formAudit = await auditRepository.find({
      action: 'catalogue.form.published',
      entityId: created.body.id,
      page: 1,
      pageSize: 10,
    });
    expect(formAudit.total).toBe(1);

    const releaseCategoryKey = `synthetic-release-category-${suffix}`;
    const releaseServiceKey = `synthetic-release-service-${suffix}`;
    const competingCategoryKey = `synthetic-competing-category-${suffix}`;
    const competingServiceKey = `synthetic-competing-service-${suffix}`;
    const releaseDocument = {
      category: { key: releaseCategoryKey, name: 'Synthetic release category', sortOrder: 40 },
      services: [
        {
          key: releaseServiceKey,
          name: 'Synthetic release-only service',
          description: 'Fixture data for the release workflow test.',
          pricePaise: 12_345,
          gstRateBp: 1_800,
          tatHours: 48,
          form: sampleSchema,
          documents: [],
        },
      ],
    };
    const releasePayload = {
      files: [{ fileName: `${releaseServiceKey}.yaml`, source: JSON.stringify(releaseDocument) }],
    };
    const deniedPreview = await request(catalogueApi)
      .post('/admin/catalogue/releases/preview')
      .set('x-actor-kind', 'viewer')
      .send(releasePayload);
    expect(deniedPreview.status).toBe(403);
    const previewRelease = await request(catalogueApi)
      .post('/admin/catalogue/releases/preview')
      .set('x-actor-kind', 'admin')
      .send(releasePayload);
    expect(previewRelease.status, JSON.stringify(previewRelease.body)).toBe(200);
    expect(previewRelease.body).toMatchObject({
      mode: 'dry-run',
      files: 1,
      diff: {
        added: [expect.stringMatching(`^category:${releaseCategoryKey}$`), releaseServiceKey],
        changed: [],
        removed: [],
      },
    });
    expect(await ServiceCategoryModel.countDocuments({ key: releaseCategoryKey }).exec()).toBe(0);
    const competingDocument = {
      category: { key: competingCategoryKey, name: 'SYNTHETIC- competing category', sortOrder: 41 },
      services: [
        {
          ...releaseDocument.services[0],
          key: competingServiceKey,
          name: 'SYNTHETIC- competing service',
        },
      ],
    };
    const competingSource = JSON.stringify(competingDocument);
    const competingRelease = await new CatalogueImportService(
      new MongooseCatalogueImportRepository(),
    ).runFiles([{ fileName: 'synthetic-competing.yml', source: competingSource }], {
      mode: 'apply',
    });
    const staleAcknowledgement = await request(catalogueApi)
      .post('/admin/catalogue/releases/apply')
      .set('x-actor-kind', 'admin')
      .send({
        ...releasePayload,
        expectedReleaseHash: previewRelease.body.releaseHash,
        expectedBaseHash: previewRelease.body.diff.baseHash,
      });
    expect(staleAcknowledgement.status).toBe(409);
    expect(staleAcknowledgement.body.code).toBe('CATALOGUE_RELEASE_CONFLICT');
    expect(await ServiceModel.countDocuments({ key: releaseServiceKey }).exec()).toBe(0);
    const confirmedPreview = await request(catalogueApi)
      .post('/admin/catalogue/releases/preview')
      .set('x-actor-kind', 'admin')
      .send(releasePayload);
    expect(confirmedPreview.status).toBe(200);
    const appliedRelease = await request(catalogueApi)
      .post('/admin/catalogue/releases/apply')
      .set('x-actor-kind', 'admin')
      .send({
        ...releasePayload,
        expectedReleaseHash: confirmedPreview.body.releaseHash,
        expectedBaseHash: confirmedPreview.body.diff.baseHash,
      });
    expect(appliedRelease.status, JSON.stringify(appliedRelease.body)).toBe(200);
    expect(appliedRelease.body).toMatchObject({
      mode: 'apply',
      applied: { applied: true, noOp: false },
    });
    expect(await ServiceModel.findOne({ key: releaseServiceKey }).lean().exec()).toMatchObject({
      active: false,
      needsReview: true,
      allowedPlanIds: [],
    });
    const releaseHistory = await request(catalogueApi)
      .get('/admin/catalogue/releases')
      .set('x-actor-kind', 'admin');
    expect(releaseHistory.body.items).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          contentHash: previewRelease.body.releaseHash,
          services: [{ key: releaseServiceKey, status: 'review-required' }],
        }),
      ]),
    );
    expect(
      await auditRepository.find({
        action: 'catalogue.release.applied',
        entityId: 'pending',
        page: 1,
        pageSize: 10,
      }),
    ).toMatchObject({ total: 1 });
    const invalidPlan = await request(catalogueApi)
      .patch(`/admin/services/${created.body.id}`)
      .set('x-actor-kind', 'admin')
      .send({ allowedPlanIds: [new Types.ObjectId().toHexString()] });
    expect(invalidPlan.status).toBe(400);
    const activationAttempt = await request(catalogueApi)
      .patch(`/admin/services/${created.body.id}`)
      .set('x-actor-kind', 'admin')
      .send({ active: true, needsReview: false });
    expect(activationAttempt.status).toBe(400);
    const oldActivationFlag = process.env.CATALOGUE_ACTIVATION_ENABLED;
    try {
      delete process.env.CATALOGUE_ACTIVATION_ENABLED;
      const disabledActivation = await request(catalogueApi)
        .post(`/admin/services/${created.body.id}/activate`)
        .set('x-actor-kind', 'admin');
      expect(disabledActivation.status).toBe(423);
      expect(disabledActivation.body.code).toBe('CATALOGUE_ACTIVATION_CLOSED');
    } finally {
      if (oldActivationFlag === undefined) delete process.env.CATALOGUE_ACTIVATION_ENABLED;
      else process.env.CATALOGUE_ACTIVATION_ENABLED = oldActivationFlag;
    }
    const updated = await request(catalogueApi)
      .patch(`/admin/services/${created.body.id}`)
      .set('x-actor-kind', 'admin')
      .send({ pricePaise: 22_000 });
    expect(updated.status).toBe(200);
    expect(updated.body).toMatchObject({ active: false, needsReview: true, pricePaise: 22_000 });
    const db = database;
    await db.collection('settings').insertOne({
      key: 'oa03_service_terms',
      approved: true,
      approvedAt: new Date(),
      approvedBy: new Types.ObjectId(admin.id),
      services: {
        [created.body.id]: {
          eligible: true,
          allowedPlanKeys: [plan.key],
          pricePaise: 22_000,
          gstRateBp: 1_800,
          taxTreatment: 'exclusive',
          turnaroundHours: 48,
          requiredDocuments: [],
          deliverables: ['synthetic-output'],
          cancellationPolicy: 'Synthetic test policy.',
          refundPolicy: 'Synthetic test policy.',
          saleTerms: 'Synthetic test terms.',
          termsVersion: 'synthetic-test-v1',
        },
      },
    });
    await db.collection('settings').insertOne({
      key: 'plan_terms',
      approved: true,
      needsReview: false,
      approvedAt: new Date(),
    });
    await PlanModel.updateOne(
      { _id: plan._id },
      { $set: { active: true, needsReview: false } },
    ).exec();
    const oldActivationFlagForSuccess = process.env.CATALOGUE_ACTIVATION_ENABLED;
    try {
      process.env.CATALOGUE_ACTIVATION_ENABLED = 'true';
      const missingPlanApprover = await request(catalogueApi)
        .post(`/admin/services/${created.body.id}/activate`)
        .set('x-actor-kind', 'admin');
      expect(missingPlanApprover.status).toBe(423);
      expect(missingPlanApprover.body.code).toBe('CATALOGUE_ACTIVATION_UNAPPROVED');
      expect(await ServiceModel.findById(created.body.id).lean().exec()).toMatchObject({
        active: false,
        needsReview: true,
      });
      await db
        .collection('settings')
        .updateOne({ key: 'plan_terms' }, { $set: { approvedBy: new Types.ObjectId(admin.id) } });
      const missingDeliverablesMatch = await request(catalogueApi)
        .post(`/admin/services/${created.body.id}/activate`)
        .set('x-actor-kind', 'admin');
      expect(missingDeliverablesMatch.status).toBe(423);
      expect(missingDeliverablesMatch.body.code).toBe('CATALOGUE_ACTIVATION_DELIVERABLES_MISMATCH');
      expect(await ServiceModel.findById(created.body.id).lean().exec()).toMatchObject({
        active: false,
        needsReview: true,
      });
      const checklistReport = await request(catalogueApi)
        .get('/admin/catalogue/review-report')
        .set('x-actor-kind', 'viewer');
      expect(checklistReport.body.items).toContainEqual(
        expect.objectContaining({
          id: created.body.id,
          orderable: false,
          placeholders: expect.objectContaining({
            price: false,
            turnaround: false,
            documentList: false,
            deliverables: true,
          }),
        }),
      );
      await ServiceModel.updateOne(
        { _id: created.body.id },
        { $set: { deliverables: ['synthetic-output'] } },
      ).exec();
      const activatedService = await request(catalogueApi)
        .post(`/admin/services/${created.body.id}/activate`)
        .set('x-actor-kind', 'admin');
      expect(activatedService.status, JSON.stringify(activatedService.body)).toBe(200);
      expect(activatedService.body).toMatchObject({ active: true, needsReview: false });
      const approvedReport = await request(catalogueApi)
        .get('/admin/catalogue/review-report')
        .set('x-actor-kind', 'viewer');
      expect(approvedReport.body.items).not.toContainEqual(
        expect.objectContaining({ id: created.body.id }),
      );
      await db
        .collection('settings')
        .updateOne({ key: 'oa03_service_terms' }, { $unset: { approvedBy: 1 } });
      const malformedEnvelopeReport = await request(catalogueApi)
        .get('/admin/catalogue/review-report')
        .set('x-actor-kind', 'viewer');
      expect(malformedEnvelopeReport.body.items).toContainEqual(
        expect.objectContaining({ id: created.body.id, orderable: false, needsReview: true }),
      );
    } finally {
      if (oldActivationFlagForSuccess === undefined)
        delete process.env.CATALOGUE_ACTIVATION_ENABLED;
      else process.env.CATALOGUE_ACTIVATION_ENABLED = oldActivationFlagForSuccess;
      await db
        .collection('settings')
        .deleteMany({ key: { $in: ['oa03_service_terms', 'plan_terms'] } });
    }
    const list = await request(catalogueApi).get('/admin/services').set('x-actor-kind', 'admin');
    expect(list.body.plans).toContainEqual(expect.objectContaining({ id: String(plan._id) }));
    const partnerReviewReport = await request(catalogueApi)
      .get('/admin/catalogue/review-report')
      .set('x-actor-kind', 'partner');
    expect(partnerReviewReport.status).toBe(403);
    const reviewReport = await request(catalogueApi)
      .get('/admin/catalogue/review-report')
      .set('x-actor-kind', 'viewer');
    expect(reviewReport.body.items).toContainEqual(
      expect.objectContaining({
        id: created.body.id,
        status: 'review-required',
        placeholders: expect.objectContaining({
          price: true,
          turnaround: true,
          documentList: true,
          deliverables: true,
        }),
      }),
    );
    expect(
      reviewReport.body.items.find((item: { id: string }) => item.id === created.body.id),
    ).not.toHaveProperty('pricePaise');
    const blockedCategoryDisable = await request(catalogueApi)
      .patch(`/admin/categories/${category.body.id}`)
      .set('x-actor-kind', 'admin')
      .send({ active: false });
    expect(blockedCategoryDisable.status).toBe(409);
    const archived = await request(catalogueApi)
      .post(`/admin/services/${created.body.id}/archive`)
      .set('x-actor-kind', 'admin');
    expect(archived.body).toMatchObject({ active: false, needsReview: true });
    const importedReleaseService = await ServiceModel.findOne({ key: releaseServiceKey })
      .lean()
      .exec();
    if (importedReleaseService) {
      await ServiceFormModel.deleteMany({ serviceId: importedReleaseService._id }).exec();
      await ServiceDocumentModel.deleteMany({ serviceId: importedReleaseService._id }).exec();
      await ServiceModel.deleteOne({ _id: importedReleaseService._id }).exec();
    }
    await ServiceCategoryModel.deleteOne({ key: releaseCategoryKey }).exec();
    await CatalogueReleaseModel.deleteOne({ contentHash: previewRelease.body.releaseHash }).exec();
    await CatalogueReleaseModel.deleteOne({
      contentHash: confirmedPreview.body.releaseHash,
    }).exec();
    const competingImportedService = await ServiceModel.findOne({ key: competingServiceKey })
      .lean()
      .exec();
    if (competingImportedService) {
      await ServiceFormModel.deleteMany({ serviceId: competingImportedService._id }).exec();
      await ServiceDocumentModel.deleteMany({ serviceId: competingImportedService._id }).exec();
      await ServiceModel.deleteOne({ _id: competingImportedService._id }).exec();
    }
    await ServiceCategoryModel.deleteOne({ key: competingCategoryKey }).exec();
    await CatalogueReleaseModel.deleteOne({ contentHash: competingRelease.releaseHash }).exec();
    const serviceAudit = await auditRepository.find({
      action: 'catalogue.service.updated',
      entityId: created.body.id,
      page: 1,
      pageSize: 10,
    });
    expect(serviceAudit.total).toBe(1);
    const mountedRoutes = listRouteDeclarations(app);
    expect(mountedRoutes.some(({ path }) => path === '/services')).toBe(false);
    expect(mountedRoutes.some(({ path }) => path === '/orders')).toBe(true);
    expect(mountedRoutes).toContainEqual(
      expect.objectContaining({
        method: 'GET',
        path: '/orders/:id',
        access: { kind: 'permission', permission: 'orders.view' },
      }),
    );
    expect(mountedRoutes).toContainEqual(
      expect.objectContaining({
        method: 'GET',
        path: '/admin/orders/:id/documents/:documentId/url',
        access: { kind: 'permission', permission: 'orders.view' },
      }),
    );
    expect(mountedRoutes.some(({ path }) => path === '/admin/services/:id/forms')).toBe(true);
    expect(mountedRoutes.some(({ path }) => path === '/services/:id/forms')).toBe(false);
    expect(
      (
        await request(catalogueApi)
          .post('/admin/services')
          .set('x-actor-kind', 'partner')
          .send(serviceInput)
      ).status,
    ).toBe(403);

    await UserRoleModel.deleteMany({
      roleId: { $in: [adminRole._id, viewerRole._id, partnerRole._id] },
    }).exec();
    await RoleModel.deleteMany({
      _id: { $in: [adminRole._id, viewerRole._id, partnerRole._id] },
    }).exec();
    await ServiceCategoryModel.deleteMany({ _id: category.body.id }).exec();
    await ServiceModel.deleteMany({ _id: created.body.id }).exec();
    await ServiceFormModel.deleteMany({ serviceId: created.body.id }).exec();
    await PlanModel.deleteOne({ _id: plan._id }).exec();
    await UserModel.deleteMany({ _id: { $in: [admin.id, viewer.id, partner.id] } }).exec();
  });

  it('scopes customer CRUD by Actor, warns about duplicates, and keeps PAN encrypted', async () => {
    const importDatabase = testConnection.db;
    if (!importDatabase) throw new Error('Test database is unavailable');
    await migrateCustomerImportIdempotency(importDatabase);
    const suffix = randomUUID().replaceAll('-', '').slice(0, 10);
    const ownerA = await createTestUser('partner', `customer-owner-a-${suffix}`);
    const ownerB = await createTestUser('partner', `customer-owner-b-${suffix}`);
    const viewer = await createTestUser('partner', `customer-viewer-${suffix}`);
    const managerRole = await RoleModel.create({
      key: `customer_manager_${suffix}`,
      name: 'Synthetic customer manager',
      kind: 'partner',
      permissions: ['customers.view', 'customers.manage'],
    });
    const viewerRole = await RoleModel.create({
      key: `customer_viewer_${suffix}`,
      name: 'Synthetic customer viewer',
      kind: 'partner',
      permissions: ['customers.view'],
    });
    await UserRoleModel.create([
      { userId: ownerA.id, roleId: managerRole.id },
      { userId: ownerB.id, roleId: managerRole.id },
      { userId: viewer.id, roleId: viewerRole.id },
    ]);
    const partnerA = new Types.ObjectId();
    const partnerB = new Types.ObjectId();
    const actors = new Map([
      [
        ownerA.id,
        createActor({ userId: ownerA.id, kind: 'partner' }, { partnerId: partnerA.toHexString() }),
      ],
      [
        ownerB.id,
        createActor({ userId: ownerB.id, kind: 'partner' }, { partnerId: partnerB.toHexString() }),
      ],
      [
        viewer.id,
        createActor(
          { userId: viewer.id, kind: 'partner' },
          { partnerId: new Types.ObjectId().toHexString() },
        ),
      ],
    ]);
    const customerApi = express();
    customerApi.use(express.json());
    customerApi.use((request, response, next) => {
      response.locals.actor = actors.get(request.header('x-customer-actor') ?? '') ?? undefined;
      next();
    });
    customerApi.use(
      createPartnerCustomersRouter(
        new MongoosePermissionResolver(),
        auditRepository,
        '0'.repeat(64),
      ),
    );
    const validCustomer = {
      name: 'Synthetic Customer One',
      mobile: '+91 000 111 2222',
      email: 'synthetic.one@example.test',
      businessName: 'Synthetic Business',
      gstin: 'SYNTH-GST-01',
      businesses: [
        { name: 'Synthetic Business One', gstin: 'SYNTH-GST-01' },
        { name: 'Synthetic Business Two', gstin: 'SYNTH-GST-02' },
      ],
      pan: 'SYNTHETIC-PAN-1234',
      notes: 'Synthetic test fixture',
    };
    const permissionDenied = await request(customerApi)
      .post('/customers')
      .set('x-customer-actor', viewer.id)
      .send(validCustomer);
    expect(permissionDenied.status).toBe(403);
    const first = await request(customerApi)
      .post('/customers')
      .set('x-customer-actor', ownerA.id)
      .send(validCustomer);
    expect(first.status, JSON.stringify(first.body)).toBe(201);
    expect(first.body).toMatchObject({
      panPresent: true,
      status: 'active',
      mobile: '+910001112222',
    });
    expect(first.body).not.toHaveProperty('pan');
    expect(first.body).not.toHaveProperty('panEnc');
    expect(first.body.businesses).toHaveLength(2);
    const stored = await CustomerModel.findById(first.body.id).select('+panEnc').lean().exec();
    expect(stored?.panEnc).toBeTruthy();
    expect(stored?.panEnc).not.toContain('SYNTHETIC-PAN-1234');
    const mobileDuplicate = await request(customerApi)
      .post('/customers')
      .set('x-customer-actor', ownerA.id)
      .send({ ...validCustomer, name: 'Synthetic duplicate mobile', duplicateAcknowledged: false });
    expect(mobileDuplicate.status).toBe(409);
    expect(mobileDuplicate.body).toEqual({
      code: 'POSSIBLE_DUPLICATE',
      details: { matchedFields: ['mobile', 'gstin'] },
    });
    const second = await request(customerApi)
      .post('/customers')
      .set('x-customer-actor', ownerA.id)
      .send({
        ...validCustomer,
        name: 'Synthetic duplicate confirmed',
        duplicateAcknowledged: true,
      });
    expect(second.status).toBe(201);
    const gstinDuplicate = await request(customerApi)
      .post('/customers')
      .set('x-customer-actor', ownerA.id)
      .send({
        ...validCustomer,
        name: 'GST duplicate',
        mobile: '+91 000 333 4444',
        duplicateAcknowledged: false,
      });
    expect(gstinDuplicate.status).toBe(409);
    expect(gstinDuplicate.body.details.matchedFields).toEqual(['gstin']);
    const scopedList = await request(customerApi)
      .get('/customers')
      .set('x-customer-actor', ownerA.id);
    expect(scopedList.body.items).toHaveLength(2);
    const isolatedList = await request(customerApi)
      .get('/customers')
      .set('x-customer-actor', ownerB.id);
    expect(isolatedList.body.items).toHaveLength(0);
    expect(
      (
        await request(customerApi)
          .get(`/customers/${first.body.id}`)
          .set('x-customer-actor', ownerB.id)
      ).status,
    ).toBe(404);
    const historyCategory = await ServiceCategoryModel.create({
      key: `synthetic_customer_history_${suffix}`,
      name: 'Synthetic history category',
      sortOrder: 1,
      active: false,
    });
    const historyService = await ServiceModel.create({
      categoryId: historyCategory._id,
      key: `synthetic_customer_history_${suffix}`,
      name: 'Synthetic history service',
      description: 'Test only',
      pricePaise: 100,
      gstRateBp: 0,
      tatHours: 24,
      deliverables: [],
      active: false,
      needsReview: true,
      allowedPlanIds: [],
    });
    const historyOrder = await OrderModel.create({
      number: `SYN-CUSTOMER-HISTORY-${suffix}`,
      partnerId: partnerA,
      customerId: new Types.ObjectId(first.body.id),
      serviceId: historyService._id,
      formVersion: 1,
      formData: {},
      status: 'completed',
      pricePaise: 100,
      gstPaise: 0,
      slaPausedTotalSubmittedSec: 0,
    });
    const detail = await request(customerApi)
      .get(`/customers/${first.body.id}`)
      .set('x-customer-actor', ownerA.id);
    expect(detail.body.id).toBe(first.body.id);
    expect(detail.body.businesses).toEqual(
      expect.arrayContaining([expect.objectContaining({ name: 'Synthetic Business One' })]),
    );
    expect(detail.body.serviceHistory).toEqual([
      expect.objectContaining({
        orderRef: historyOrder.number,
        serviceName: 'Synthetic history service',
        status: 'completed',
      }),
    ]);
    const tooManyBusinesses = await request(customerApi)
      .patch(`/customers/${first.body.id}`)
      .set('x-customer-actor', ownerA.id)
      .send({
        businesses: Array.from({ length: 21 }, (_, index) => ({ name: `Synthetic ${index}` })),
      });
    expect(tooManyBusinesses.status).toBe(400);
    const exportResponse = await request(customerApi)
      .get('/customers/export')
      .set('x-customer-actor', ownerB.id);
    expect(exportResponse.status).toBe(200);
    expect(exportResponse.text.split(/\r?\n/u)).toHaveLength(1);
    expect(exportResponse.text).not.toContain('SYNTHETIC-PAN-1234');
    const csvInput =
      'name,mobile,email,businessName,gstin,notes\nSynthetic Import,+910009998888,,Synthetic Co,SYNTH-GST-99,\nSynthetic Invalid,invalid,,Bad,,\n';
    const importDenied = await request(customerApi)
      .post('/customers/import/preview')
      .set('x-customer-actor', viewer.id)
      .send({ csv: csvInput });
    expect(importDenied.status).toBe(403);
    const preview = await request(customerApi)
      .post('/customers/import/preview')
      .set('x-customer-actor', ownerB.id)
      .type('text/csv')
      .send(csvInput);
    expect(preview.status).toBe(200);
    expect(preview.body.accepted).toHaveLength(1);
    expect(preview.body.issues).toEqual([{ row: 3, field: 'mobile', code: 'INVALID' }]);
    const imported = await request(customerApi)
      .post('/customers/import')
      .set('x-customer-actor', ownerB.id)
      .type('text/csv')
      .send(csvInput);
    expect(imported.status).toBe(201);
    expect(imported.body.importedCount).toBe(1);
    const repeatedImport = await request(customerApi)
      .post('/customers/import')
      .set('x-customer-actor', ownerB.id)
      .send({ csv: csvInput });
    expect(repeatedImport.status).toBe(201);
    expect(repeatedImport.body.importedCount).toBe(1);
    const concurrentCsv =
      'name,mobile,email,businessName,gstin,notes\nConcurrent Import,+919000000001,,,,\n';
    const concurrentImports = await Promise.all(
      Array.from({ length: 2 }, () =>
        request(customerApi)
          .post('/customers/import')
          .set('x-customer-actor', ownerB.id)
          .type('text/csv')
          .send(concurrentCsv),
      ),
    );
    expect(concurrentImports.map((result) => result.status)).toEqual([201, 201]);
    expect(
      await CustomerModel.countDocuments({ partnerId: partnerB, mobile: '+919000000001' }),
    ).toBe(1);
    const importAudit = await auditRepository.find({
      actorUserId: ownerB.id,
      action: 'customer.csv_imported',
      entity: 'customer_import',
      page: 1,
      pageSize: 10,
    });
    expect(importAudit.total).toBe(4);
    expect(JSON.stringify(importAudit.items)).not.toContain('Synthetic Import');
    expect(JSON.stringify(importAudit.items)).not.toContain('+910009998888');
    const bulkCsv = [
      'name,mobile,email,businessName,gstin,notes',
      ...Array.from(
        { length: 5_000 },
        (_, index) => `SYNTHETIC-BULK-${index},+919000${String(index).padStart(7, '0')},,,,`,
      ),
    ].join('\n');
    const bulkImport = await request(customerApi)
      .post('/customers/import')
      .set('x-customer-actor', ownerB.id)
      .type('text/csv')
      .send(bulkCsv);
    expect(bulkImport.status, JSON.stringify(bulkImport.body)).toBe(201);
    expect(bulkImport.body.importedCount).toBe(5_000);
    expect(await CustomerModel.countDocuments({ partnerId: partnerB })).toBe(5_002);
    const updateDuplicate = await request(customerApi)
      .patch(`/customers/${second.body.id}`)
      .set('x-customer-actor', ownerA.id)
      .send({ mobile: '+91 000 333 4444' });
    expect(updateDuplicate.status).toBe(409);
    const changed = await request(customerApi)
      .patch(`/customers/${second.body.id}`)
      .set('x-customer-actor', ownerA.id)
      .send({ name: 'Revised synthetic name', notes: 'Revised synthetic note' });
    expect(changed.status).toBe(200);
    const audit = await auditRepository.find({
      action: 'customer.created',
      entity: 'customer',
      entityId: first.body.id,
      page: 1,
      pageSize: 10,
    });
    expect(audit.total).toBe(1);
    const auditText = JSON.stringify(audit.items[0]);
    expect(auditText).not.toContain(validCustomer.email);
    expect(auditText).not.toContain(validCustomer.mobile);
    expect(auditText).not.toContain(validCustomer.gstin);
    expect(auditText).not.toContain(validCustomer.name);
    const deactivated = await request(customerApi)
      .post(`/customers/${first.body.id}/deactivate`)
      .set('x-customer-actor', ownerA.id);
    expect(deactivated.body.status).toBe('inactive');
    expect(await CustomerModel.countDocuments({ _id: first.body.id })).toBe(1);
    await OrderModel.deleteMany({ partnerId: { $in: [partnerA, partnerB] } }).exec();
    await CustomerModel.deleteMany({ partnerId: { $in: [partnerA, partnerB] } }).exec();
    await ServiceModel.deleteOne({ _id: historyService._id }).exec();
    await ServiceCategoryModel.deleteOne({ _id: historyCategory._id }).exec();
    await UserRoleModel.deleteMany({ roleId: { $in: [managerRole._id, viewerRole._id] } }).exec();
    await RoleModel.deleteMany({ _id: { $in: [managerRole._id, viewerRole._id] } }).exec();
    await UserModel.deleteMany({ _id: { $in: [ownerA.id, ownerB.id, viewer.id] } }).exec();
  });

  it('serves health and preserves a valid request ID', async () => {
    const response = await request(app).get('/api/health').set('x-request-id', 'test-request-01');

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ status: 'ok' });
    expect(response.headers['x-request-id']).toBe('test-request-01');
  });

  it('posts gapless idempotent ledger entries through a restricted Mongo role and scopes reads to the Actor', async () => {
    const database = testConnection.db;
    if (!database) throw new Error('Test database is unavailable');
    await migrateWalletLedger(database);
    await migrateWalletLedger(database);
    await migrateWalletHolds(database);
    await migrateWalletHolds(database);
    const suffix = randomUUID().replaceAll('-', '');
    const role = `ledgerAppender_${suffix}`;
    const username = `ledgerWriter_${suffix}`;
    const password = `synthetic-ledger-${suffix}`;
    await database.command({
      createRole: role,
      privileges: [
        {
          resource: { db: database.databaseName, collection: 'wallets' },
          actions: ['find', 'insert', 'update', 'createIndex'],
        },
        {
          resource: { db: database.databaseName, collection: 'ledger_entries' },
          actions: ['find', 'insert', 'createIndex'],
        },
      ],
      roles: [],
    });
    await database.command({
      createUser: username,
      pwd: password,
      roles: [{ role, db: database.databaseName }],
    });
    const restrictedUrl = new URL(databaseUrl);
    restrictedUrl.username = username;
    restrictedUrl.password = password;
    restrictedUrl.searchParams.set('authSource', database.databaseName);
    const restrictedConnection = await mongoose
      .createConnection(restrictedUrl.toString(), { serverSelectionTimeoutMS: 5_000 })
      .asPromise();
    try {
      const models = walletModelsFor(restrictedConnection);
      const repository = new MongooseLedgerRepository(models);
      const partnerA = new Types.ObjectId();
      const partnerB = new Types.ObjectId();
      const actorA = createActor(
        { userId: new Types.ObjectId().toString(), kind: 'partner' },
        { partnerId: String(partnerA) },
      );
      const actorB = createActor(
        { userId: new Types.ObjectId().toString(), kind: 'partner' },
        { partnerId: String(partnerB) },
      );
      const walletA = await repository.createWallet(actorA);
      const firstInput = {
        walletId: String(walletA._id),
        type: 'topup' as const,
        amountPaise: 1_000,
        referenceType: 'synthetic_test',
        referenceId: 'ledger-first-001',
        idempotencyKey: 'synthetic-ledger-key-0001',
        memo: 'Synthetic credit',
      };
      const first = await repository.post(actorA, firstInput);
      const replay = await repository.post(actorA, firstInput);
      expect(first).toMatchObject({
        replayed: false,
        entry: { sequence: 1, balanceAfterPaise: 1_000 },
      });
      expect(replay).toMatchObject({ replayed: true, entry: { _id: first.entry._id } });
      await expect(repository.post(actorA, { ...firstInput, amountPaise: 2_000 })).rejects.toThrow(
        'IDEMPOTENCY_KEY_REUSED',
      );

      await Promise.all(
        Array.from({ length: 12 }, (_, index) =>
          repository.post(actorA, {
            ...firstInput,
            amountPaise: 50,
            referenceId: `ledger-concurrent-${index + 1}`,
            idempotencyKey: `synthetic-ledger-concurrent-${String(index + 1).padStart(4, '0')}`,
          }),
        ),
      );
      const ledger = new LedgerService(repository);
      const holdInput = {
        walletId: String(walletA._id),
        amountPaise: 600,
        referenceType: 'synthetic_order',
        referenceId: 'order-hold-001',
        idempotencyKey: 'synthetic-hold-key-000001',
        memo: 'Synthetic order reservation',
      };
      const held = await ledger.hold(actorA, holdInput);
      const heldReplay = await ledger.hold(actorA, holdInput);
      expect(held.replayed).toBe(false);
      expect(heldReplay).toMatchObject({ replayed: true, entry: { _id: held.entry._id } });
      expect(await ledger.availableBalance(actorA, String(walletA._id))).toBe(1_000);
      await expect(
        ledger.hold(actorA, {
          ...holdInput,
          amountPaise: 1_001,
          idempotencyKey: 'synthetic-hold-key-overdraw',
        }),
      ).rejects.toThrow('INSUFFICIENT_AVAILABLE_BALANCE');
      const release = await ledger.releaseHold(actorA, {
        ...holdInput,
        amountPaise: 100,
        idempotencyKey: 'synthetic-release-key-0001',
        memo: 'Synthetic partial release',
      });
      expect(release.entry.heldDeltaPaise).toBe(-100);
      const converted = await ledger.convertHoldToDebit(actorA, {
        ...holdInput,
        amountPaise: -200,
        idempotencyKey: 'synthetic-convert-key-0001',
        memo: 'Synthetic order debit',
      });
      expect(converted.entry).toMatchObject({ amountPaise: -200, heldDeltaPaise: -200 });
      expect(await ledger.availableBalance(actorA, String(walletA._id))).toBe(1_100);

      const entries = await repository.listEntries(actorA, String(walletA._id));
      expect(entries.map(({ sequence }) => sequence)).toEqual(
        Array.from({ length: 16 }, (_, index) => index + 1),
      );
      expect((await repository.findWallet(actorA, String(walletA._id)))?.balancePaise).toBe(1_400);
      expect((await repository.findWallet(actorA, String(walletA._id)))?.heldPaise).toBe(300);
      expect(await repository.reconcile(actorA, String(walletA._id))).toMatchObject({
        expectedBalancePaise: 1_400,
        cachedBalancePaise: 1_400,
        expectedHeldPaise: 300,
        cachedHeldPaise: 300,
        expectedSequence: 16,
        entryCount: 16,
        matches: true,
      });

      const walletB = await repository.createWallet(actorB);
      expect(await repository.findWallet(actorA, String(walletB._id))).toBeNull();
      await expect(repository.listEntries(actorA, String(walletB._id))).rejects.toThrow(
        'WALLET_NOT_FOUND',
      );
      await expect(
        repository.post(actorA, {
          ...firstInput,
          walletId: String(walletB._id),
          referenceId: 'cross-scope-attempt',
          idempotencyKey: 'synthetic-cross-scope-key-01',
        }),
      ).rejects.toThrow('WALLET_NOT_FOUND');

      await expect(
        models.ledgerEntries
          .updateOne({ _id: first.entry._id }, { $set: { memo: 'changed' } })
          .exec(),
      ).rejects.toMatchObject({ code: 13 });
      await expect(
        models.ledgerEntries.deleteOne({ _id: first.entry._id }).exec(),
      ).rejects.toMatchObject({
        code: 13,
      });
    } finally {
      await restrictedConnection.close();
      await database.command({ dropUser: username }).catch(() => undefined);
      await database.command({ dropRole: role }).catch(() => undefined);
    }
  });

  it('accepts partner top-up requests with a private uploaded proof and strict Actor ownership', async () => {
    const database = testConnection.db;
    if (!database) throw new Error('Test database is unavailable');
    await migrateTopupRequests(database);
    await migrateTopupRequests(database);
    let uploaded = false;
    const service = new PartnerTopupService(new MongooseTopupRepository(), {
      signPut: async (key) => `http://storage.test/${key}?upload=1`,
      objectExists: async () => uploaded,
    });
    const partnerId = new Types.ObjectId().toString();
    const otherPartnerId = new Types.ObjectId().toString();
    const actor = createActor(
      { userId: new Types.ObjectId().toString(), kind: 'partner' },
      { partnerId },
    );
    const otherActor = createActor(
      { userId: new Types.ObjectId().toString(), kind: 'partner' },
      { partnerId: otherPartnerId },
    );
    const started = await service.start(actor, {
      amountPaise: 5_000,
      paidOn: new Date('2026-11-26T00:00:00.000Z'),
      reference: 'synthetic-bank-ref-001',
      contentType: 'application/pdf',
      size: 2_048,
    });
    expect(started.uploadUrl).toContain('storage.test/topups/');
    await expect(service.complete(actor, started.request.id)).rejects.toThrow(
      'TOPUP_REQUEST_NOT_FOUND',
    );
    uploaded = true;
    await service.complete(actor, started.request.id);
    await expect(service.complete(otherActor, started.request.id)).rejects.toThrow(
      'TOPUP_REQUEST_NOT_FOUND',
    );
    expect(await service.list(actor)).toMatchObject([
      {
        _id: expect.any(Types.ObjectId),
        partnerId: new Types.ObjectId(partnerId),
        amountPaise: 5_000,
        proofStatus: 'uploaded',
        status: 'pending',
      },
    ]);
    expect(JSON.stringify(await service.list(actor))).not.toContain('proofFileKey');
    expect(await service.list(otherActor)).toEqual([]);
    await expect(
      service.start(actor, {
        amountPaise: 1,
        paidOn: new Date('2026-11-26T00:00:00.000Z'),
        reference: 'synthetic-bank-ref-001',
        contentType: 'image/png',
        size: 10,
      }),
    ).rejects.toMatchObject({ code: 11000 });
    await expect(
      service.start(actor, {
        amountPaise: 0,
        paidOn: new Date('2026-11-26T00:00:00.000Z'),
        reference: 'synthetic-invalid-ref-001',
        contentType: 'application/pdf',
        size: 10,
      }),
    ).rejects.toThrow('INVALID_TOPUP_REQUEST');
    await TopupRequestModel.deleteOne({ _id: new Types.ObjectId(started.request.id) }).exec();
  });

  it('keeps top-up finance review gated and credits or rejects once with transactional notifications', async () => {
    const database = testConnection.db;
    if (!database) throw new Error('Test database is unavailable');
    await migrateTopupRequests(database);
    await migrateTopupReviewTemplates(database);
    await TopupRequestModel.deleteMany({}).exec();
    if (!(await database.listCollections({ name: 'email_outbox' }).hasNext()))
      await database.createCollection('email_outbox');
    await database.collection('settings').deleteOne({ key: 'finance_assignment' });
    const partner = await PartnerModel.create({
      code: `TOPUP-${randomUUID().slice(0, 8).toUpperCase()}`,
      path: '/TOPUP/',
      tier: 'retailer',
      status: 'active',
      needsReview: false,
      businessName: 'Synthetic Top-up Partner',
      legalType: 'synthetic',
      address: 'Synthetic',
      pin: '000000',
      state: 'XX',
    });
    const owner = await UserModel.create({
      email: `topup-${randomUUID()}@example.test`,
      name: 'Synthetic Owner',
      passwordHash: 'synthetic-hash',
      kind: 'partner',
      status: 'active',
    });
    await PartnerUserModel.create({
      partnerId: partner._id,
      userId: owner._id,
      role: 'owner',
      staffPermissions: [],
    });
    const partnerActor = createActor(
      { userId: String(owner._id), kind: 'partner' },
      { partnerId: String(partner._id) },
    );
    const adminActor = createActor({ userId: new Types.ObjectId().toString(), kind: 'admin' });
    const uploaded = true;
    const files = {
      signPut: async (key: string) => `http://storage.test/${key}?upload=1`,
      signGet: async (key: string) => `http://storage.test/${key}?download=1`,
      objectExists: async () => uploaded,
    };
    const partnerService = new PartnerTopupService(new MongooseTopupRepository(), files);
    const approvalService = new AdminTopupReviewService(files, { enabledFor: async () => true });
    const disabledService = new AdminTopupReviewService(files);
    await expect(disabledService.list(adminActor)).rejects.toThrow('TOPUP_REVIEW_DISABLED');

    const approvedRequest = await partnerService.start(partnerActor, {
      amountPaise: 8_750,
      paidOn: new Date('2026-11-27T00:00:00.000Z'),
      reference: 'synthetic-review-approved-001',
      contentType: 'application/pdf',
      size: 100,
    });
    await partnerService.complete(partnerActor, approvedRequest.request.id);
    expect(await approvalService.list(adminActor)).toHaveLength(1);
    const approvalResults = await Promise.all(
      Array.from({ length: 6 }, () =>
        approvalService.review(adminActor, approvedRequest.request.id, 'approve'),
      ),
    );
    expect(approvalResults.filter((result) => !result.replayed)).toHaveLength(1);
    expect(approvalResults.every((result) => result.status === 'approved')).toBe(true);
    const approvedRecord = await TopupRequestModel.findById(approvedRequest.request.id)
      .lean()
      .exec();
    const wallet = await WalletModel.findOne({ partnerId: partner._id }).lean().exec();
    expect(approvedRecord?.ledgerEntryId).toBeTruthy();
    expect(wallet).toMatchObject({ balancePaise: 8_750, heldPaise: 0, lastLedgerSequence: 1 });
    expect(await LedgerEntryModel.countDocuments({ walletId: wallet?._id })).toBe(1);
    expect(
      await new MongooseLedgerRepository().reconcile(adminActor, String(wallet?._id)),
    ).toMatchObject({ matches: true, expectedBalancePaise: 8_750 });
    const approvalMail = await EmailOutboxModel.find({ templateKey: 'wallet_topup_approved' })
      .lean()
      .exec();
    expect(approvalMail).toHaveLength(1);
    expect(JSON.stringify(approvalMail[0]?.data)).not.toContain('Synthetic Owner');
    expect(JSON.stringify(approvalMail[0]?.data)).not.toContain('synthetic-review-approved-001');

    const rejectedRequest = await partnerService.start(partnerActor, {
      amountPaise: 1_200,
      paidOn: new Date('2026-11-27T00:00:00.000Z'),
      reference: 'synthetic-review-rejected-001',
      contentType: 'image/png',
      size: 100,
    });
    await partnerService.complete(partnerActor, rejectedRequest.request.id);
    await expect(
      approvalService.review(adminActor, rejectedRequest.request.id, 'reject'),
    ).rejects.toThrow('REJECTION_REASON_REQUIRED');
    const rejected = await approvalService.review(
      adminActor,
      rejectedRequest.request.id,
      'reject',
      'Synthetic verification declined',
    );
    expect(rejected).toMatchObject({ status: 'rejected', replayed: false });
    expect(
      await approvalService.review(
        adminActor,
        rejectedRequest.request.id,
        'reject',
        'Synthetic verification declined',
      ),
    ).toMatchObject({ status: 'rejected', replayed: true });
    expect((await WalletModel.findById(wallet?._id).lean().exec())?.balancePaise).toBe(8_750);
    expect(await EmailOutboxModel.countDocuments({ templateKey: 'wallet_topup_rejected' })).toBe(1);
    expect(uploaded).toBe(true);
    await EmailOutboxModel.deleteMany({ to: owner.email }).exec();
    await LedgerEntryModel.deleteMany({ partnerId: partner._id }).exec();
    await WalletModel.deleteOne({ partnerId: partner._id }).exec();
    await TopupRequestModel.deleteMany({ partnerId: partner._id }).exec();
    await PartnerUserModel.deleteMany({ partnerId: partner._id }).exec();
    await PartnerModel.deleteOne({ _id: partner._id }).exec();
    await UserModel.deleteOne({ _id: owner._id }).exec();
  });

  it('requires reasoned, authorized, audited and idempotent wallet adjustments', async () => {
    const adminActor = createActor({ userId: new Types.ObjectId().toString(), kind: 'admin' });
    const partnerId = new Types.ObjectId().toString();
    const ledger = new MongooseLedgerRepository();
    const wallet = await ledger.createWallet(adminActor, partnerId);
    const disabled = new AdminWalletAdjustmentService(ledger, { enabledFor: async () => false });
    await expect(
      disabled.adjust(adminActor, {
        partnerId,
        amountPaise: 1_000,
        reason: 'Synthetic test adjustment',
        idempotencyKey: 'synthetic-wallet-adjust-disabled',
      }),
    ).rejects.toThrow('WALLET_ADJUSTMENTS_DISABLED');
    const service = new AdminWalletAdjustmentService(
      ledger,
      { enabledFor: async () => true },
      auditRepository,
    );
    await expect(
      service.adjust(adminActor, {
        partnerId,
        amountPaise: -1,
        reason: 'Synthetic debit without funds',
        idempotencyKey: 'synthetic-wallet-adjust-no-funds',
      }),
    ).rejects.toThrow('INSUFFICIENT_AVAILABLE_BALANCE');
    const creditInput = {
      partnerId,
      amountPaise: 5_000,
      reason: 'Synthetic reconciliation credit',
      idempotencyKey: 'synthetic-wallet-adjust-credit-0001',
    };
    const credit = await service.adjust(adminActor, creditInput);
    expect(credit).toMatchObject({ sequence: 1, replayed: false });
    expect(await service.adjust(adminActor, creditInput)).toMatchObject({
      sequence: 1,
      replayed: true,
    });
    await expect(
      service.adjust(adminActor, { ...creditInput, amountPaise: 5_001 }),
    ).rejects.toThrow('IDEMPOTENCY_KEY_REUSED');
    const debit = await service.adjust(adminActor, {
      partnerId,
      amountPaise: -1_250,
      reason: 'Synthetic correction debit',
      idempotencyKey: 'synthetic-wallet-adjust-debit-0001',
    });
    expect(debit).toMatchObject({ sequence: 2, replayed: false });
    expect(await ledger.findWallet(adminActor, String(wallet._id))).toMatchObject({
      balancePaise: 3_750,
    });
    expect(await ledger.reconcile(adminActor, String(wallet._id))).toMatchObject({
      matches: true,
      expectedBalancePaise: 3_750,
    });
    const auditRows = await auditConnection?.db
      ?.collection('audit_log')
      .find({ action: 'wallet.adjustment.posted', entityId: String(wallet._id) })
      .toArray();
    expect(auditRows).toHaveLength(2);
    expect(JSON.stringify(auditRows)).not.toContain('Synthetic reconciliation credit');
  });

  it('returns an Actor-scoped wallet statement with filters and private CSV/PDF exports', async () => {
    const partnerId = new Types.ObjectId().toString();
    const ownerId = new Types.ObjectId().toString();
    const actor = createActor({ userId: ownerId, kind: 'partner' }, { partnerId });
    const admin = createActor({ userId: new Types.ObjectId().toString(), kind: 'admin' });
    const repository = new MongooseLedgerRepository();
    const initialExplorer = await repository.adminExplorer(admin, { page: 1, pageSize: 1 });
    const wallet = await repository.createWallet(admin, partnerId);
    await repository.post(admin, {
      walletId: String(wallet._id),
      type: 'topup',
      amountPaise: 10_000,
      referenceType: 'synthetic',
      referenceId: 'statement-opening',
      idempotencyKey: `statement-credit-${randomUUID()}`,
      memo: 'Synthetic opening credit',
    });
    await repository.post(admin, {
      walletId: String(wallet._id),
      type: 'hold',
      amountPaise: 0,
      heldDeltaPaise: 2_500,
      referenceType: 'synthetic',
      referenceId: 'statement-hold',
      idempotencyKey: `statement-hold-${randomUUID()}`,
      memo: 'Synthetic hold',
    });
    const service = new PartnerWalletStatementService(repository);
    const statement = await service.get(actor);
    expect(statement).toMatchObject({
      balancePaise: 10_000,
      heldPaise: 2_500,
      availablePaise: 7_500,
      periodDeltaPaise: 10_000,
      lowBalanceThresholdPaise: null,
      lowBalanceAlert: null,
    });
    expect(await service.setLowBalanceThreshold(actor, 7_500)).toMatchObject({
      thresholdPaise: 7_500,
      availablePaise: 7_500,
      alert: { thresholdPaise: 7_500, availablePaise: 7_500 },
    });
    expect(await service.get(actor)).toMatchObject({
      availablePaise: 7_500,
      lowBalanceAlert: { thresholdPaise: 7_500, availablePaise: 7_500 },
    });
    expect(await service.setLowBalanceThreshold(actor, null)).toMatchObject({
      thresholdPaise: null,
      alert: null,
    });
    await expect(service.setLowBalanceThreshold(admin, 7_500)).rejects.toThrow('FORBIDDEN');
    const otherActor = createActor(
      { userId: new Types.ObjectId().toString(), kind: 'partner' },
      { partnerId: new Types.ObjectId().toString() },
    );
    await expect(service.setLowBalanceThreshold(otherActor, 7_500)).rejects.toThrow(
      'WALLET_NOT_FOUND',
    );
    const filtered = await service.get(actor, { from: new Date(Date.now() + 60_000) });
    expect(filtered.entries).toHaveLength(0);
    expect(filtered.openingBalancePaise).toBe(10_000);
    expect(await service.csv(actor)).toContain('"Synthetic opening credit"');
    expect((await service.pdf(actor)).subarray(0, 8).toString()).toBe('%PDF-1.4');
    const explorer = await repository.adminExplorer(admin, {
      partnerId,
      type: 'topup',
      page: 1,
      pageSize: 10,
    });
    expect(explorer).toMatchObject({
      total: 1,
      walletFloat: {
        balancePaise: initialExplorer.walletFloat.balancePaise + 10_000,
        heldPaise: initialExplorer.walletFloat.heldPaise + 2_500,
        availablePaise: initialExplorer.walletFloat.availablePaise + 7_500,
      },
    });
    expect(explorer.items[0]).not.toHaveProperty('idempotencyKeyHash');
    await expect(repository.adminExplorer(actor, { page: 1, pageSize: 10 })).rejects.toThrow(
      'FORBIDDEN',
    );
    await expect(service.get(otherActor)).rejects.toThrow('WALLET_NOT_FOUND');
    await LedgerEntryModel.deleteMany({ walletId: wallet._id }).exec();
    await WalletModel.deleteOne({ _id: wallet._id }).exec();
  });

  it('reconciles wallet caches nightly and raises one generic admin alert until repaired', async () => {
    const database = testConnection.db;
    if (!database) throw new Error('Test database is unavailable');
    await migrateWalletReconciliation(database);
    await migrateWalletReconciliation(database);
    const admin = createActor({ userId: new Types.ObjectId().toString(), kind: 'admin' });
    const partnerId = new Types.ObjectId().toString();
    const repository = new MongooseLedgerRepository();
    const wallet = await repository.createWallet(admin, partnerId);
    await repository.post(admin, {
      walletId: String(wallet._id),
      type: 'topup',
      amountPaise: 1_000,
      referenceType: 'synthetic',
      referenceId: 'reconciliation-test',
      idempotencyKey: `reconciliation-${randomUUID()}`,
      memo: 'Synthetic reconciliation fixture',
    });
    await WalletModel.updateOne({ _id: wallet._id }, { $set: { balancePaise: 900 } }).exec();
    const alerts = new MongooseWalletReconciliationRepository(repository);
    const [first, second] = await Promise.all([
      alerts.run(admin, new Date('2026-11-28T00:00:00.000Z')),
      alerts.run(admin, new Date('2026-11-28T00:00:01.000Z')),
    ]);
    expect(first.mismatches + second.mismatches).toBe(2);
    const open = await alerts.openAlerts(admin);
    expect(open).toHaveLength(1);
    expect(open[0]).toMatchObject({ cachedBalancePaise: 900, ledgerBalancePaise: 1_000 });
    expect(JSON.stringify(open)).not.toContain('Synthetic reconciliation fixture');
    expect(await WalletReconciliationAlertModel.countDocuments({ walletId: wallet._id })).toBe(1);
    await WalletModel.updateOne({ _id: wallet._id }, { $set: { balancePaise: 1_000 } }).exec();
    expect(await alerts.run(admin)).toMatchObject({ mismatches: 0, resolved: 1 });
    expect(await alerts.openAlerts(admin)).toHaveLength(0);
    expect(
      await WalletReconciliationAlertModel.findOne({ walletId: wallet._id }).lean().exec(),
    ).toMatchObject({ status: 'resolved' });
    await LedgerEntryModel.deleteMany({ walletId: wallet._id }).exec();
    await WalletReconciliationAlertModel.deleteOne({ walletId: wallet._id }).exec();
    await WalletModel.deleteOne({ _id: wallet._id }).exec();
  });

  it('migrates billing indexes and allocates gapless invoice numbers concurrently by financial year', async () => {
    const database = testConnection.db;
    if (!database) throw new Error('Test database is unavailable');
    await migrateBillingModels(database);
    await migrateBillingModels(database);
    await migratePaymentReferenceIndex(database);
    await migratePaymentReferenceIndex(database);
    await migrateInvoiceIssueIndexes(database);
    await migrateInvoiceIssueIndexes(database);
    const invoiceIndexes = await database.collection('invoices').indexes();
    expect(invoiceIndexes.map(({ name }) => name)).toContain('invoices_fy_number_unique');
    expect(invoiceIndexes.map(({ name }) => name)).toContain('invoices_credit_note_origin_unique');
    expect((await database.collection('payments').indexes()).map(({ name }) => name)).toContain(
      'payments_reference_method_unique',
    );
    expect(financialYearFor(new Date('2026-03-31T23:59:59.000Z'))).toBe('2025-26');
    expect(financialYearFor(new Date('2026-04-01T00:00:00.000Z'))).toBe('2026-27');

    const numbering = new MongooseInvoiceNumberRepository();
    const syntheticInvoice = {
      kind: 'plan' as const,
      subtotalPaise: 10_000,
      taxPaise: 1_800,
      totalPaise: 11_800,
      status: 'issued' as const,
      issuedAt: new Date('2026-04-01T12:00:00.000Z'),
    };
    const issued = await Promise.all(
      Array.from({ length: 20 }, () =>
        numbering.createNumberedInvoice(syntheticInvoice, new Date('2026-04-01T12:00:00.000Z')),
      ),
    );
    const numbers = issued.map(({ invoiceNumber }) => invoiceNumber).sort((a, b) => a - b);
    expect(numbers).toEqual(Array.from({ length: 20 }, (_, index) => index + 1));
    expect(new Set(issued.map(({ financialYear }) => financialYear))).toEqual(new Set(['2026-27']));
    expect(await InvoiceModel.countDocuments({ financialYear: '2026-27' })).toBe(20);
    expect(await InvoiceSequenceModel.findOne({ financialYear: '2026-27' }).lean()).toMatchObject({
      lastNumber: 20,
    });
    await expect(
      numbering.createNumberedInvoice(
        { ...syntheticInvoice, subtotalPaise: -1 },
        new Date('2026-04-01T12:00:00.000Z'),
      ),
    ).rejects.toThrow();
    expect(await InvoiceSequenceModel.findOne({ financialYear: '2026-27' }).lean()).toMatchObject({
      lastNumber: 20,
    });
    expect(
      (
        await numbering.createNumberedInvoice(
          syntheticInvoice,
          new Date('2026-04-01T12:00:00.000Z'),
        )
      ).invoiceNumber,
    ).toBe(21);
    const invoice = await InvoiceModel.findOne({ financialYear: '2026-27' }).lean().exec();
    if (!invoice) throw new Error('Synthetic invoice was not stored');
    const payment = {
      invoiceId: invoice._id,
      amountPaise: 11_800,
      method: 'bank_transfer',
      reference: 'synthetic-payment-reference',
      recordedBy: new Types.ObjectId(),
      paidAt: new Date('2026-04-01T12:00:00.000Z'),
    };
    await PaymentModel.create(payment);
    await expect(PaymentModel.create(payment)).rejects.toMatchObject({ code: 11000 });
    await PaymentModel.create({ ...payment, method: 'cash' });
    expect(PlanModel.collection.name).toBe('plans');
    expect(InvoiceLineModel.collection.name).toBe('invoice_lines');
    expect(PaymentModel.collection.name).toBe('payments');
  });

  it('keeps invoice issuance fail-closed, calculates synthetic GST, renders PDFs, and drafts one credit note', async () => {
    const database = testConnection.db;
    if (!database) throw new Error('Test database is unavailable');
    await migrateBillingModels(database);
    await migrateInvoiceIssueIndexes(database);
    const repository = new MongooseInvoiceRepository();
    const unconfigured = new InvoiceService(
      repository,
      new MongooseInvoiceNumberRepository(),
      new UnconfiguredInvoiceSettingsProvider(),
    );
    const buyer = {
      name: 'Synthetic buyer',
      address: 'Example address',
      state: 'Synthetic State A',
      gstin: 'SYNTHETIC-BUYER-GSTIN',
    };
    const line = {
      description: 'Synthetic plan fee',
      quantity: 1,
      unitPaise: 10_000,
      gstRateBp: 1_800,
    };
    const draft = await unconfigured.createDraft({ kind: 'plan', buyer, lines: [line] });
    expect(draft.invoice).toMatchObject({
      status: 'draft',
      subtotalPaise: 10_000,
      taxPaise: 0,
      totalPaise: 10_000,
    });
    expect(draft.invoice).not.toHaveProperty('financialYear');
    expect(draft.invoice).not.toHaveProperty('invoiceNumber');
    await expect(unconfigured.issueDraft(String(draft.invoice._id))).rejects.toThrow(
      'INVOICE_ISSUANCE_DISABLED',
    );
    const sequencesBeforeDisabledIssue = await InvoiceSequenceModel.find().lean().exec();
    expect(await InvoiceSequenceModel.find().lean().exec()).toEqual(sequencesBeforeDisabledIssue);
    expect(await new MongooseInvoiceSettingsProvider().getInvoiceCompanySettings()).toBeNull();

    expect(calculateInvoiceLines([line], true)).toMatchObject({
      subtotalPaise: 10_000,
      taxPaise: 1_800,
      totalPaise: 11_800,
      lines: [{ subtotalPaise: 10_000, cgstPaise: 900, sgstPaise: 900, igstPaise: 0 }],
    });
    expect(calculateInvoiceLines([line], false)).toMatchObject({
      subtotalPaise: 10_000,
      taxPaise: 1_800,
      totalPaise: 11_800,
      lines: [{ subtotalPaise: 10_000, cgstPaise: 0, sgstPaise: 0, igstPaise: 1_800 }],
    });
    expect(
      calculateInvoiceLines([{ ...line, unitPaise: 1, gstRateBp: 5_000 }], true),
    ).toMatchObject({
      taxPaise: 1,
      lines: [{ cgstPaise: 0, sgstPaise: 1, igstPaise: 0 }],
    });
    expect(amountInWordsINR(123_456_789)).toBe(
      'Rupees Twelve Lakh Thirty Four Thousand Five Hundred Sixty Seven and Paise Eighty Nine Only',
    );
    expect(amountInWordsINR(0)).toBe('Rupees Zero and Paise Zero Only');
    expect(() => amountInWordsINR(-1)).toThrow(RangeError);

    const syntheticApprovedSettings: InvoiceCompanySettings = {
      reviewStatus: 'approved',
      planTermsApproved: true,
      legalName: 'Synthetic Test Company',
      address: 'Synthetic company address',
      state: 'Synthetic State A',
      gstin: 'SYNTHETIC-SELLER-GSTIN',
      countryCode: 'IN',
    };
    const configuredForTest = new InvoiceService(
      repository,
      new MongooseInvoiceNumberRepository(),
      {
        getInvoiceCompanySettings: async () => syntheticApprovedSettings,
      },
    );
    const sameState = await configuredForTest.createDraft({ kind: 'plan', buyer, lines: [line] });
    const syntheticIssueDate = new Date('2037-04-01T12:00:00.000Z');
    const sameStateIssued = await configuredForTest.issueDraft(
      String(sameState.invoice._id),
      syntheticIssueDate,
    );
    expect(sameStateIssued.invoice).toMatchObject({
      status: 'issued',
      financialYear: '2037-38',
      invoiceNumber: 1,
      subtotalPaise: 10_000,
      taxPaise: 1_800,
      cgstPaise: 900,
      sgstPaise: 900,
      igstPaise: 0,
      totalPaise: 11_800,
    });
    expect(sameStateIssued.pdf.subarray(0, 8).toString('ascii')).toBe('%PDF-1.4');
    expect(sameStateIssued.pdf.toString('ascii')).toContain('Synthetic Test Company');
    expect(sameStateIssued.pdf.toString('ascii')).toContain('Synthetic buyer');
    expect(sameStateIssued.pdf.toString('ascii')).toContain('Rupees One Hundred Eighteen');
    expect(sameStateIssued.pdf.toString('ascii')).toContain('%%EOF');
    expect(sameStateIssued.pdf.toString('ascii')).not.toContain('SYNTHETIC-BUYER-GSTIN');
    expect(await repository.updateDraft(String(sameState.invoice._id), { buyer })).toBeNull();
    await expect(configuredForTest.issueDraft(String(sameState.invoice._id))).rejects.toThrow(
      'INVOICE_NOT_DRAFT',
    );

    const otherState = await configuredForTest.createDraft({
      kind: 'plan',
      buyer: { ...buyer, state: 'Synthetic State B' },
      lines: [line],
    });
    const otherStateIssued = await configuredForTest.issueDraft(
      String(otherState.invoice._id),
      syntheticIssueDate,
    );
    expect(otherStateIssued.invoice).toMatchObject({
      invoiceNumber: 2,
      cgstPaise: 0,
      sgstPaise: 0,
      igstPaise: 1_800,
    });
    const creditNote = await configuredForTest.createCreditNoteDraft(
      String(sameStateIssued.invoice._id),
    );
    expect(creditNote).toMatchObject({
      kind: 'credit_note',
      status: 'draft',
      creditNoteForId: sameStateIssued.invoice._id,
      subtotalPaise: 10_000,
    });
    expect(creditNote).not.toHaveProperty('invoiceNumber');
    await expect(
      configuredForTest.createCreditNoteDraft(String(sameStateIssued.invoice._id)),
    ).rejects.toThrow('CREDIT_NOTE_ALREADY_EXISTS');
    const concurrentDrafts = await Promise.all(
      Array.from({ length: 8 }, () =>
        configuredForTest.createDraft({ kind: 'plan', buyer, lines: [line] }),
      ),
    );
    const concurrentIssues = await Promise.all(
      concurrentDrafts.map(({ invoice }) =>
        configuredForTest.issueDraft(String(invoice._id), syntheticIssueDate),
      ),
    );
    expect(
      concurrentIssues.map(({ invoice }) => invoice.invoiceNumber).sort((a, b) => a! - b!),
    ).toEqual(Array.from({ length: 8 }, (_, index) => index + 3));
    expect(await InvoiceSequenceModel.findOne({ financialYear: '2037-38' }).lean()).toMatchObject({
      lastNumber: 10,
    });
  });

  it('records manual plan payments privately, atomically, and idempotently behind finance and settings gates', async () => {
    const database = testConnection.db;
    if (!database) throw new Error('Test database is unavailable');
    await migrateBillingModels(database);
    await migrateManualPayments(database);
    await migrateManualPayments(database);
    const billingRoutes = listRouteDeclarations(app);
    expect(billingRoutes.some(({ path }) => /payment/iu.test(path))).toBe(false);
    expect(
      billingRoutes.some(({ method, path }) => method === 'GET' && path === '/invoices/:id/pdf'),
    ).toBe(true);
    await seedRoles();
    const financeRole = await RoleModel.findOne({ key: 'finance', kind: 'admin' }).exec();
    const reviewerRole = await RoleModel.findOne({ key: 'kyc_reviewer', kind: 'admin' }).exec();
    if (!financeRole || !reviewerRole) throw new Error('Seeded finance roles are unavailable');
    const finance = await createTestUser('admin', 'payment-finance');
    const financeSecond = await createTestUser('admin', 'payment-finance-second');
    const reviewer = await createTestUser('admin', 'payment-reviewer');
    await UserRoleModel.create([
      { userId: finance.id, roleId: financeRole._id },
      { userId: financeSecond.id, roleId: financeRole._id },
      { userId: reviewer.id, roleId: reviewerRole._id },
    ]);
    const financeActor = createActor({ userId: finance.id, kind: 'admin' });
    const secondFinanceActor = createActor({ userId: financeSecond.id, kind: 'admin' });
    const reviewerActor = createActor({ userId: reviewer.id, kind: 'admin' });
    const syntheticSettings: InvoiceCompanySettings = {
      reviewStatus: 'approved',
      planTermsApproved: true,
      legalName: 'Synthetic Test Company',
      address: 'Synthetic company address',
      state: 'Synthetic State A',
      gstin: 'SYNTHETIC-SELLER-GSTIN',
      countryCode: 'IN',
    };
    const uploadedKeys = new Set<string>();
    const signedGetKeys = new Set<string>();
    const files = {
      signPut: async (key: string) => `http://storage.test/${key}?upload=1`,
      signGet: async (key: string) => {
        signedGetKeys.add(key);
        return `http://storage.test/${key}?download=1`;
      },
      objectExists: async (key: string) => uploadedKeys.has(key),
    };
    const repository = new MongoosePaymentsRepository();
    const configured = new PaymentsService(
      repository,
      { getInvoiceCompanySettings: async () => syntheticSettings },
      new MongoosePermissionResolver(),
      files,
      auditRepository,
    );
    const disabled = new PaymentsService(
      repository,
      new UnconfiguredInvoiceSettingsProvider(),
      new MongoosePermissionResolver(),
      files,
      auditRepository,
    );
    const makeInvoice = async () =>
      InvoiceModel.create({
        kind: 'plan',
        subtotalPaise: 10_000,
        taxPaise: 1_800,
        cgstPaise: 900,
        sgstPaise: 900,
        igstPaise: 0,
        totalPaise: 11_800,
        status: 'issued',
        financialYear: '2038-39',
        invoiceNumber:
          1 +
          (await InvoiceModel.countDocuments({
            financialYear: '2038-39',
          }).exec()),
      });

    const blockedInvoice = await makeInvoice();
    await expect(
      disabled.prepareProofUpload(financeActor, {
        invoiceId: String(blockedInvoice._id),
        contentType: 'application/pdf',
        size: 1200,
      }),
    ).rejects.toThrow('PAYMENTS_DISABLED');
    expect(await PaymentProofModel.countDocuments()).toBe(0);
    await expect(
      configured.prepareProofUpload(reviewerActor, {
        invoiceId: String(blockedInvoice._id),
        contentType: 'application/pdf',
        size: 1200,
      }),
    ).rejects.toThrow('FORBIDDEN');
    await expect(
      configured.prepareProofUpload(
        createActor(
          { userId: finance.id, kind: 'partner' },
          { partnerId: new Types.ObjectId().toString() },
        ),
        {
          invoiceId: String(blockedInvoice._id),
          contentType: 'application/pdf',
          size: 1200,
        },
      ),
    ).rejects.toThrow('FORBIDDEN');

    const invoice = await makeInvoice();
    const wrongAmountProof = await configured.prepareProofUpload(financeActor, {
      invoiceId: String(invoice._id),
      contentType: 'application/pdf',
      size: 1200,
    });
    await expect(
      configured.completeProofUpload(secondFinanceActor, wrongAmountProof.proofId),
    ).rejects.toThrow('PAYMENT_PROOF_NOT_FOUND');
    await expect(
      configured.completeProofUpload(financeActor, wrongAmountProof.proofId),
    ).rejects.toThrow('PAYMENT_PROOF_NOT_FOUND');
    uploadedKeys.add(new URL(wrongAmountProof.uploadUrl).pathname.slice(1));
    await configured.completeProofUpload(financeActor, wrongAmountProof.proofId);
    await expect(
      configured.record(financeActor, {
        invoiceId: String(invoice._id),
        amountPaise: 11_799,
        method: 'bank_transfer',
        reference: 'synthetic-ref-001',
        proofId: wrongAmountProof.proofId,
        idempotencyKey: 'payment-idempotency-001',
      }),
    ).rejects.toThrow('INVOICE_NOT_PAYABLE');
    expect((await InvoiceModel.findById(invoice._id).lean().exec())?.status).toBe('issued');

    const input = {
      invoiceId: String(invoice._id),
      amountPaise: 11_800,
      method: 'bank_transfer',
      reference: 'synthetic-ref-001',
      proofId: wrongAmountProof.proofId,
      idempotencyKey: 'payment-idempotency-001',
      paidAt: new Date('2038-04-02T10:00:00.000Z'),
    };
    await expect(disabled.record(financeActor, input)).rejects.toThrow('PAYMENTS_DISABLED');
    expect((await InvoiceModel.findById(invoice._id).lean().exec())?.status).toBe('issued');
    const recorded = await Promise.all([
      configured.record(financeActor, input),
      configured.record(financeActor, input),
    ]);
    expect(recorded.map(({ replayed }) => replayed).sort()).toEqual([false, true]);
    expect(recorded[0]?.paymentId).toBe(recorded[1]?.paymentId);
    expect((await InvoiceModel.findById(invoice._id).lean().exec())?.status).toBe('paid');
    expect(await PaymentModel.countDocuments({ invoiceId: invoice._id })).toBe(1);
    expect((await PaymentProofModel.findById(wrongAmountProof.proofId).lean().exec())?.status).toBe(
      'attached',
    );
    await expect(
      configured.record(financeActor, { ...input, reference: 'changed-reference' }),
    ).rejects.toThrow('IDEMPOTENCY_KEY_REUSED');
    const proofUrl = await configured.proofDownloadUrl(financeActor, recorded[0]!.paymentId);
    expect(proofUrl).toContain('payments/');
    expect(signedGetKeys.size).toBe(1);
    await expect(
      configured.proofDownloadUrl(reviewerActor, recorded[0]!.paymentId),
    ).rejects.toThrow('FORBIDDEN');
    const paymentAudit = await auditRepository.find({
      action: 'invoice.payment.recorded',
      entityId: recorded[0]!.paymentId,
      page: 1,
      pageSize: 10,
    });
    expect(paymentAudit.total).toBe(1);
    expect(JSON.stringify(paymentAudit.items)).not.toContain('synthetic-ref-001');
    expect(JSON.stringify(paymentAudit.items)).not.toContain('payments/');

    const duplicateInvoice = await makeInvoice();
    const duplicateProof = await configured.prepareProofUpload(financeActor, {
      invoiceId: String(duplicateInvoice._id),
      contentType: 'application/pdf',
      size: 1200,
    });
    uploadedKeys.add(new URL(duplicateProof.uploadUrl).pathname.slice(1));
    await configured.completeProofUpload(financeActor, duplicateProof.proofId);
    await expect(
      configured.record(financeActor, {
        ...input,
        invoiceId: String(duplicateInvoice._id),
        proofId: duplicateProof.proofId,
        idempotencyKey: 'payment-idempotency-002',
      }),
    ).rejects.toThrow('PAYMENT_REFERENCE_ALREADY_USED');
    expect((await InvoiceModel.findById(duplicateInvoice._id).lean().exec())?.status).toBe(
      'issued',
    );
  });

  it('seeds private draft plan placeholders idempotently and guards admin plan CRUD', async () => {
    await migrateBillingModels(testConnection.db!);
    await seedPlaceholderPlans();
    await seedPlaceholderPlans();
    expect(await PlanModel.countDocuments()).toBe(3);
    const retailer = await PlanModel.findOne({ key: 'retailer' }).lean().exec();
    expect(retailer).toMatchObject({
      name: 'Retailer (draft)',
      active: false,
      needsReview: true,
      priceMinPaise: 0,
      priceMaxPaise: 0,
      idQuota: null,
    });

    const editedRetailer = await PlanModel.updateOne(
      { key: 'retailer' },
      { $set: { priceMinPaise: 1234 } },
    ).exec();
    expect(editedRetailer.modifiedCount).toBe(1);
    await seedPlaceholderPlans();
    expect((await PlanModel.findOne({ key: 'retailer' }).lean().exec())?.priceMinPaise).toBe(1234);

    const admin = await createTestUser('admin', 'plans-admin');
    const partner = await createTestUser('partner', 'plans-partner');
    const adminRole = await RoleModel.create({
      key: 'synthetic_plans_admin',
      name: 'Synthetic Plans Admin',
      kind: 'admin',
      permissions: ['plans.view', 'plans.manage', 'applications.review'],
    });
    const partnerRole = await RoleModel.create({
      key: 'synthetic_plans_partner',
      name: 'Synthetic Plans Partner',
      kind: 'partner',
      permissions: ['plans.view', 'plans.manage'],
    });
    await UserRoleModel.create([
      { userId: admin.id, roleId: adminRole.id },
      { userId: partner.id, roleId: partnerRole.id },
    ]);
    const plansApi = express();
    plansApi.use(express.json());
    plansApi.use((request, response, next) => {
      const isAdmin = request.header('x-actor-kind') === 'admin';
      response.locals.actor = createActor({
        userId: isAdmin ? admin.id : partner.id,
        kind: isAdmin ? 'admin' : 'partner',
      });
      next();
    });
    plansApi.use(createPlansRouter(new MongoosePermissionResolver(), auditRepository));
    plansApi.use(
      createAdminApplicationsRouter(
        new AdminApplicationsService(
          new MongooseAdminApplicationsRepository(),
          auditRepository,
          {} as never,
          {} as never,
        ),
        new MongoosePermissionResolver(),
      ),
    );

    const publicPlans = await request(plansApi).get('/plans');
    expect(publicPlans.status).toBe(200);
    expect(publicPlans.body.items).toEqual([]);
    const anonymouslyMountedPlans = await request(app).get('/api/v1/plans');
    expect(anonymouslyMountedPlans.status).toBe(200);
    expect(anonymouslyMountedPlans.body.items).toEqual([]);
    const list = await request(plansApi).get('/admin/plans').set('x-actor-kind', 'admin');
    expect(list.status).toBe(200);
    expect(list.body.items).toHaveLength(3);
    const partnerDenied = await request(plansApi)
      .get('/admin/plans')
      .set('x-actor-kind', 'partner');
    expect(partnerDenied.status).toBe(403);
    const created = await request(plansApi).post('/admin/plans').set('x-actor-kind', 'admin').send({
      key: 'synthetic_extra',
      name: 'Synthetic extra (draft)',
      tier: 'retailer',
      priceMinPaise: 0,
      priceMaxPaise: 0,
      idQuota: null,
      gstRateBp: 0,
    });
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    expect(created.body).toMatchObject({ active: false, needsReview: true });
    const updated = await request(plansApi)
      .patch(`/admin/plans/${created.body.id}`)
      .set('x-actor-kind', 'admin')
      .send({ priceMinPaise: 10, priceMaxPaise: 50, idQuota: 5 });
    expect(updated.status).toBe(200);
    expect(updated.body).toMatchObject({
      priceMinPaise: 10,
      priceMaxPaise: 50,
      idQuota: 5,
      active: false,
      needsReview: true,
    });
    const applicant = await PartnerApplicationModel.create({
      applicantName: 'Synthetic Applicant',
      email: 'quote@example.invalid',
      mobile: '0000000000',
      businessName: 'Synthetic Quote Applicant',
      city: 'Example City',
      state: 'Example State',
      pin: '000000',
      status: 'submitted',
      emailVerifiedAt: new Date(),
    });
    const unverifiedApplicant = await PartnerApplicationModel.create({
      applicantName: 'Unverified Applicant',
      email: 'unverified@example.invalid',
      mobile: '0000000000',
      businessName: 'Synthetic Unverified Applicant',
      city: 'Example City',
      state: 'Example State',
      pin: '000000',
      status: 'submitted',
    });
    const quotePath = `/admin/applications/${applicant.id}/quote`;
    const quoteInput = { planId: created.body.id, pricePaise: 10 };
    const quote = (key: string, input = quoteInput, path = quotePath, actor = 'admin') =>
      request(plansApi)
        .post(path)
        .set('x-actor-kind', actor)
        .set('Idempotency-Key', key)
        .send(input);
    expect((await quote('')).status).toBe(400);
    expect((await quote('synthetic-quote-key-01', quoteInput, quotePath, 'partner')).status).toBe(
      403,
    );
    expect((await quote('synthetic-quote-key-02', { ...quoteInput, pricePaise: 9 })).status).toBe(
      400,
    );
    expect((await quote('synthetic-quote-key-03', { ...quoteInput, pricePaise: 51 })).status).toBe(
      400,
    );
    expect(
      (
        await quote(
          'synthetic-quote-key-04',
          quoteInput,
          `/admin/applications/${unverifiedApplicant.id}/quote`,
        )
      ).status,
    ).toBe(404);
    expect(
      (
        await quote('synthetic-quote-key-05', {
          ...quoteInput,
          planId: new Types.ObjectId().toHexString(),
        })
      ).status,
    ).toBe(404);
    const quoteCreated = await quote('synthetic-quote-key-06');
    expect(quoteCreated.status, JSON.stringify(quoteCreated.body)).toBe(201);
    expect(quoteCreated.body).toMatchObject({
      quote: { applicationId: applicant.id, planId: created.body.id, pricePaise: 10 },
      idempotentReplay: false,
      reviewRequired: true,
    });
    const quoteReplay = await quote('synthetic-quote-key-06');
    expect(quoteReplay.status).toBe(200);
    expect(quoteReplay.body).toMatchObject({
      quote: quoteCreated.body.quote,
      idempotentReplay: true,
      reviewRequired: true,
    });
    expect((await quote('synthetic-quote-key-07')).status).toBe(409);
    const savedQuote = await PartnerApplicationModel.findById(applicant.id)
      .select('+quoteIdempotencyKeyHash')
      .lean()
      .exec();
    expect(savedQuote).toMatchObject({
      planId: new Types.ObjectId(created.body.id),
      quotedPricePaise: 10,
    });
    expect(savedQuote?.quoteIdempotencyKeyHash).not.toContain('synthetic-quote-key-06');
    const quoteAudit = await auditRepository.find({
      action: 'partner_application.quoted',
      entityId: applicant.id,
      page: 1,
      pageSize: 10,
    });
    expect(quoteAudit.total).toBe(1);
    expect(quoteAudit.items[0]?.after).toMatchObject({
      quoted: true,
      planId: created.body.id,
      pricePaise: 10,
    });
    expect(quoteAudit.items[0]?.after).not.toHaveProperty('applicantName');
    const upperBoundaryApplicant = await PartnerApplicationModel.create({
      applicantName: 'Synthetic Boundary Applicant',
      email: 'boundary@example.invalid',
      mobile: '0000000000',
      businessName: 'Synthetic Boundary Applicant',
      city: 'Example City',
      state: 'Example State',
      pin: '000000',
      status: 'needs_info',
      emailVerifiedAt: new Date(),
    });
    const upperBoundaryQuote = await quote(
      'synthetic-quote-key-08',
      { ...quoteInput, pricePaise: 50 },
      `/admin/applications/${upperBoundaryApplicant.id}/quote`,
    );
    expect(upperBoundaryQuote.status).toBe(201);
    const activated = await request(plansApi)
      .patch(`/admin/plans/${created.body.id}`)
      .set('x-actor-kind', 'admin')
      .send({ active: true, needsReview: false });
    expect(activated.status).toBe(400);
    const invalidBand = await request(plansApi)
      .patch(`/admin/plans/${created.body.id}`)
      .set('x-actor-kind', 'admin')
      .send({ priceMinPaise: 500 });
    expect(invalidBand.status).toBe(400);
    const planAudit = await auditRepository.find({
      action: 'billing.plan.updated',
      entityId: created.body.id,
      page: 1,
      pageSize: 10,
    });
    expect(planAudit.total).toBe(1);
    expect(planAudit.items[0]?.after).toMatchObject({
      priceMinPaise: 10,
      priceMaxPaise: 50,
      idQuota: 5,
    });
    const archived = await request(plansApi)
      .delete(`/admin/plans/${created.body.id}`)
      .set('x-actor-kind', 'admin');
    expect(archived.status).toBe(200);
    expect(archived.body).toMatchObject({ active: false, needsReview: true });
    expect(archived.body.archivedAt).toEqual(expect.any(String));
    expect(await PlanModel.countDocuments({ _id: created.body.id })).toBe(1);
    expect((await request(plansApi).get('/plans')).body.items).toEqual([]);
    await UserRoleModel.deleteMany({ roleId: { $in: [adminRole._id, partnerRole._id] } }).exec();
    await RoleModel.deleteMany({ _id: { $in: [adminRole._id, partnerRole._id] } }).exec();
  });

  it('declares access metadata on every registered API route', () => {
    const declarations = listRouteDeclarations(app);
    expect(declarations.length).toBeGreaterThan(0);
    expect(declarations.map(({ path }) => path)).toContain('/admin/login');
    expect(declarations.every((route) => route.access !== undefined)).toBe(true);
    expect(
      declarations.find(
        ({ method, path }) => method === 'PATCH' && path === '/wallet/low-balance-threshold',
      )?.access,
    ).toEqual({ kind: 'permission', permission: 'wallet.view' });
    const adminBusinessRoutes = declarations.filter(
      ({ path }) =>
        path.startsWith('/admin/') && path !== '/admin/login' && !path.startsWith('/admin/2fa/'),
    );
    expect(adminBusinessRoutes.length).toBeGreaterThan(0);
    expect(
      adminBusinessRoutes
        .filter((route) => route.access?.kind !== 'permission')
        .map(({ method, path, access }) => `${method} ${path} ${JSON.stringify(access)}`),
    ).toEqual([]);
  });

  it('seeds roles idempotently and denies a permission to a lower role', async () => {
    await seedRoles();
    await seedRoles();
    const seeded = await RoleModel.countDocuments({
      key: {
        $in: [
          'super_admin',
          'kyc_reviewer',
          'finance',
          'processor',
          'support',
          'content_manager',
          'sales',
          'master_distributor',
          'distributor',
          'retailer',
          'partner_staff',
        ],
      },
    });
    expect(seeded).toBe(11);
    const seededDocuments = await RoleModel.find().lean().exec();
    expect(
      seededDocuments.every((role) =>
        role.permissions.every((key) => permissionKeys.includes(key)),
      ),
    ).toBe(true);
    const partnerRole = await RoleModel.findOne({ key: 'partner_staff' }).exec();
    const adminRole = await RoleModel.findOne({ key: 'super_admin' }).exec();
    const payoutRoles = await RoleModel.find({
      key: { $in: ['master_distributor', 'distributor', 'retailer', 'partner_staff'] },
    })
      .lean()
      .exec();
    expect(partnerRole).not.toBeNull();
    expect(adminRole?.permissions).toContain('users.manage');
    for (const role of payoutRoles.filter((item) => item.key !== 'partner_staff')) {
      expect(role.permissions).toContain('payouts.view');
      expect(role.permissions).toContain('payouts.manage');
      expect(role.permissions).toContain('commissions.view');
    }
    expect(payoutRoles.find((item) => item.key === 'partner_staff')?.permissions).not.toContain(
      'payouts.manage',
    );

    const partner = await createTestUser('partner', 'permission-partner');
    const admin = await createTestUser('admin', 'permission-admin');
    await UserRoleModel.create({ userId: partner.id, roleId: partnerRole!._id });
    await UserRoleModel.create({ userId: admin.id, roleId: adminRole!._id });
    const resolver = new MongoosePermissionResolver();
    const guarded = express();
    guarded.use((request, response, next) => {
      response.locals.actor =
        request.header('x-user-kind') === 'admin'
          ? { userId: admin.id, kind: 'admin' }
          : { userId: partner.id, kind: 'partner' };
      next();
    });
    registerPermissionRoute(
      guarded,
      'get',
      '/protected',
      'users.manage',
      resolver,
      (_request, response) => response.json({ allowed: true }),
    );

    const denied = await request(guarded).get('/protected');
    expect(denied.status).toBe(403);
    const allowed = await request(guarded).get('/protected').set('x-user-kind', 'admin');
    expect(allowed.status).toBe(200);
  });

  it('returns the standard not-found error shape with a request ID', async () => {
    const response = await request(app).get('/api/missing');

    expect(response.status).toBe(404);
    expect(response.body).toMatchObject({ code: 'NOT_FOUND', message: 'Route not found' });
    expect(response.body.requestId).toEqual(expect.any(String));
    expect(response.headers['x-request-id']).toBe(response.body.requestId);
  });

  it('allows audit inserts but rejects updates and deletes using the database writer role', async () => {
    if (!auditConnection) throw new Error('Audit writer connection is unavailable');
    const AuditLog = createAuditLogModel(auditConnection);
    const entry = await AuditLog.create({
      action: 'test.created',
      entity: 'synthetic',
      entityId: 'synthetic-001',
    });

    await expect(
      AuditLog.updateOne({ _id: entry._id }, { $set: { action: 'changed' } }),
    ).rejects.toMatchObject({ code: 13 });
    await expect(AuditLog.deleteOne({ _id: entry._id })).rejects.toMatchObject({ code: 13 });
    await expect(AuditLog.findById(entry._id).lean()).resolves.toMatchObject({
      action: 'test.created',
    });
  });

  it('records redacted before/after snapshots and permission-filters the audit endpoint', async () => {
    await seedRoles();
    const superAdminRole = await RoleModel.findOne({ key: 'super_admin' }).exec();
    const partnerRole = await RoleModel.findOne({ key: 'partner_staff' }).exec();
    if (!superAdminRole || !partnerRole) throw new Error('Seeded roles are unavailable');
    const admin = await createTestUser('admin', 'audit-admin');
    const partner = await createTestUser('partner', 'audit-reader-partner');
    await UserRoleModel.create({ userId: admin.id, roleId: superAdminRole._id });
    await UserRoleModel.create({ userId: partner.id, roleId: partnerRole._id });

    const result = await runAuditedMutation(
      auditRepository,
      {
        actor: createActor({ userId: admin.id, kind: 'admin' }),
        action: 'synthetic.updated',
        entity: 'synthetic_record',
        entityId: 'audit-target-001',
        before: { status: 'pending', email: 'synthetic@example.test' },
      },
      async () => ({ result: 'saved', after: { status: 'active', mobile: '+910000000000' } }),
    );
    expect(result).toBe('saved');

    const auditApi = express();
    auditApi.use((request, response, next) => {
      response.locals.actor =
        request.header('x-actor-kind') === 'admin'
          ? createActor({ userId: admin.id, kind: 'admin' })
          : createActor({ userId: partner.id, kind: 'partner' });
      next();
    });
    auditApi.use(createAuditRouter(auditRepository, new MongoosePermissionResolver()));

    const denied = await request(auditApi).get('/admin/audit?action=synthetic.updated');
    expect(denied.status).toBe(403);
    const listed = await request(auditApi)
      .get('/admin/audit')
      .set('x-actor-kind', 'admin')
      .query({ action: 'synthetic.updated', entityId: 'audit-target-001' });
    expect(listed.status).toBe(200);
    expect(listed.body).toMatchObject({ page: 1, pageSize: 20, total: 1 });
    expect(listed.body.items[0]).toMatchObject({
      actorUserId: admin.id,
      action: 'synthetic.updated',
      entity: 'synthetic_record',
      before: { status: 'pending' },
      after: { status: 'active' },
    });
    expect(listed.body.items[0].before.email).toBeUndefined();
    expect(listed.body.items[0].after.mobile).toBeUndefined();

    const invalid = await request(auditApi)
      .get('/admin/audit')
      .set('x-actor-kind', 'admin')
      .query({ pageSize: 101 });
    expect(invalid.status).toBe(400);
  });

  it('lists users, audits admin edits, and only assigns roles matching user kind', async () => {
    await seedRoles();
    const superAdminRole = await RoleModel.findOne({ key: 'super_admin' }).exec();
    const staffRole = await RoleModel.findOne({ key: 'partner_staff' }).exec();
    const retailerRole = await RoleModel.findOne({ key: 'retailer' }).exec();
    if (!superAdminRole || !staffRole || !retailerRole)
      throw new Error('Seeded roles are unavailable');
    const admin = await createTestUser('admin', 'user-admin-api');
    const partner = await createTestUser('partner', 'user-partner-api');
    await UserRoleModel.create({ userId: admin.id, roleId: superAdminRole._id });
    await UserRoleModel.create({ userId: partner.id, roleId: staffRole._id });
    const identityApi = express();
    identityApi.use(express.json());
    identityApi.use((request, response, next) => {
      response.locals.actor =
        request.header('x-actor-kind') === 'admin'
          ? createActor({ userId: admin.id, kind: 'admin' })
          : createActor({ userId: partner.id, kind: 'partner' });
      next();
    });
    identityApi.use(createAdminIdentityRouter(new MongoosePermissionResolver(), auditRepository));

    const denied = await request(identityApi).get('/admin/users');
    expect(denied.status).toBe(403);
    const listed = await request(identityApi)
      .get('/admin/users')
      .set('x-actor-kind', 'admin')
      .query({ kind: 'partner' });
    expect(listed.status).toBe(200);
    expect(listed.body.items.some((user: { id: string }) => user.id === partner.id)).toBe(true);
    const update = await request(identityApi)
      .patch(`/admin/users/${partner.id}`)
      .set('x-actor-kind', 'admin')
      .send({ name: 'Synthetic Updated Partner' });
    expect(update.status).toBe(200);
    expect(update.body.name).toBe('Synthetic Updated Partner');
    const mismatch = await request(identityApi)
      .put(`/admin/users/${partner.id}/roles`)
      .set('x-actor-kind', 'admin')
      .send({ roleIds: [String(superAdminRole._id)] });
    expect(mismatch.status).toBe(400);
    const assignment = await request(identityApi)
      .put(`/admin/users/${partner.id}/roles`)
      .set('x-actor-kind', 'admin')
      .send({ roleIds: [String(retailerRole._id)] });
    expect(assignment.status).toBe(200);
    const auditEntries = await auditRepository.find({
      action: 'identity.user.updated',
      entityId: partner.id,
      page: 1,
      pageSize: 10,
    });
    expect(auditEntries.total).toBe(1);
    expect(auditEntries.items[0]).toMatchObject({
      before: { status: 'active' },
      after: { status: 'active' },
    });
  });

  it('intersects partner repository queries with the actor scope, including caller OR filters', async () => {
    const firstPartnerId = new Types.ObjectId();
    const secondPartnerId = new Types.ObjectId();
    await ScopeTestModel.create([
      { partnerId: firstPartnerId, label: 'first-partner-record' },
      { partnerId: secondPartnerId, label: 'second-partner-record' },
    ]);
    const repository = new MongooseActorScopedRepository(ScopeTestModel);
    const actor = createActor(
      { userId: new Types.ObjectId().toHexString(), kind: 'partner' },
      { partnerId: firstPartnerId.toHexString() },
    );
    const allVisible = await repository.findMany(actor, {});
    expect(allVisible.map((record) => record.label)).toEqual(['first-partner-record']);
    const conflicting = await repository.findMany(actor, { partnerId: secondPartnerId });
    expect(conflicting).toHaveLength(0);
    const withOr = await repository.findMany(actor, {
      $or: [{ partnerId: secondPartnerId }, { label: 'first-partner-record' }],
    });
    expect(withOr.map((record) => record.label)).toEqual(['first-partner-record']);
    await expect(repository.findMany(undefined, {})).rejects.toThrow(/Actor/i);
  });

  it('creates the environment bootstrap admin once with the seeded super-admin role and TOTP gate', async () => {
    await seedRoles();
    const email = 'synthetic-bootstrap-admin@example.test';
    const firstId = await seedBootstrapAdmin(email, 'synthetic-bootstrap-password-123');
    const secondId = await seedBootstrapAdmin(email, 'different-restart-password-456');
    expect(firstId).toBe(secondId);
    const user = await UserModel.findById(firstId).select('+passwordHash').lean().exec();
    expect(user?.totpEnabled).toBe(false);
    expect(await argon2.verify(user!.passwordHash, 'synthetic-bootstrap-password-123')).toBe(true);
    expect(await argon2.verify(user!.passwordHash, 'different-restart-password-456')).toBe(false);
    const role = await RoleModel.findOne({ key: 'super_admin' }).select('_id').lean().exec();
    expect(await UserRoleModel.countDocuments({ userId: firstId, roleId: role?._id })).toBe(1);
    const login = await request(app).post('/api/v1/auth/admin/login').send({
      email,
      password: 'synthetic-bootstrap-password-123',
    });
    expect(login.status).toBe(200);
    expect(login.body.setupRequired).toBe(true);
  });

  it('migrates partner/KYC collections and idempotently seeds disabled synthetic territories', async () => {
    const database = testConnection.db;
    if (!database) throw new Error('Test database is unavailable');
    await migratePartnerCollections(database);
    await migratePartnerCollections(database);
    const names = new Set(
      (await database.listCollections({}, { nameOnly: true }).toArray()).map(({ name }) => name),
    );
    for (const name of [
      'applications',
      'partners',
      'partner_users',
      'kyc_documents',
      'territories',
      'partner_seats',
    ])
      expect(names.has(name)).toBe(true);
    const indexes = await database.collection('partners').indexes();
    expect(indexes.map(({ name }) => name)).toContain('partners_code_unique');
    expect(indexes.map(({ name }) => name)).toContain('partners_path');

    const application = new PartnerApplicationModel({
      applicantName: 'Synthetic Applicant',
      email: 'applicant@example.test',
      mobile: '+910000000010',
      businessName: 'Synthetic Services',
      city: 'Synthetic City',
      state: 'XX',
      pin: '000000',
    });
    expect(application.status).toBe('submitted');
    const partner = new PartnerModel({
      code: 'SYNTH-001',
      path: '/SYNTH-001/',
      tier: 'draft-tier',
      businessName: 'Synthetic Services',
      legalType: 'draft-type',
      address: 'Synthetic address',
      pin: '000000',
      state: 'XX',
    });
    expect(partner.status).toBe('pending_payment');

    await seedSampleTerritories();
    await seedSampleTerritories();
    const territories = await TerritoryModel.find().sort({ name: 1 }).lean().exec();
    expect(territories).toHaveLength(2);
    expect(territories.every((territory) => territory.isSynthetic && !territory.enabled)).toBe(
      true,
    );
    expect(territories.map(({ state }) => state)).toEqual(['XX', 'YY']);
  });

  it('keeps public applications unavailable on placeholders and verifies submitted email once', async () => {
    const database = testConnection.db;
    if (!database) throw new Error('Test database is unavailable');
    await migrateApplicationEmailTokens(database);
    await migrateApplicationEmailTokens(database);
    expect(await database.listCollections({ name: 'application_email_tokens' }).hasNext()).toBe(
      true,
    );
    expect(
      (
        await database
          .collection('email_templates')
          .findOne({ key: 'application_email_verification' })
      )?.enabled,
    ).toBe(true);
    await seedSampleTerritories();

    const placeholder = await request(app)
      .post('/api/v1/public/applications/availability')
      .send({ state: 'XX', pin: '000123' });
    expect(placeholder.status).toBe(200);
    expect(placeholder.body.available).toBe(false);

    await TerritoryModel.create({
      name: 'Synthetic Test Coverage',
      state: 'TEST',
      pinPrefixes: ['123'],
      exclusive: false,
      enabled: true,
      isSynthetic: false,
    });
    const availability = await request(app)
      .post('/api/v1/public/applications/availability')
      .send({ state: 'TEST', pin: '123456' });
    expect(availability.body.available).toBe(true);
    const invalid = await request(app)
      .post('/api/v1/public/applications')
      .send({ email: 'not-an-email' });
    expect(invalid.status).toBe(400);
    const denied = await request(app).post('/api/v1/public/applications').send({
      applicantName: 'Synthetic Applicant',
      email: 'applicant@example.test',
      mobile: '+910000000010',
      businessName: 'Synthetic Services',
      city: 'Synthetic City',
      state: 'XX',
      pin: '000123',
      documents: [],
    });
    expect(denied.status).toBe(422);

    await EmailTemplateModel.updateOne(
      { key: 'application_email_verification' },
      { $setOnInsert: { subject: 'Verify', body: '{{verifyLink}}', enabled: true } },
      { upsert: true },
    );
    const accepted = await request(app)
      .post('/api/v1/public/applications')
      .send({
        applicantName: 'Synthetic Applicant',
        email: 'applicant@example.test',
        mobile: '+910000000010',
        businessName: 'Synthetic Services',
        city: 'Synthetic City',
        state: 'TEST',
        pin: '123456',
        documents: [{ contentType: 'application/pdf', size: 1_024 }],
      });
    expect(accepted.status).toBe(202);
    expect(accepted.body.uploads).toHaveLength(1);
    expect(accepted.body.uploads[0].key).toMatch(/^applications\//u);
    expect(accepted.body.uploads[0].headers).toEqual({ 'content-type': 'application/pdf' });
    const application = await PartnerApplicationModel.findById(accepted.body.applicationId)
      .lean()
      .exec();
    expect(application?.emailVerifiedAt).toBeUndefined();
    const email = await EmailOutboxModel.findOne({
      to: 'applicant@example.test',
      templateKey: 'application_email_verification',
    })
      .lean()
      .exec();
    const token = new URL(email!.data.verifyLink).searchParams.get('token')!;
    expect(
      await ApplicationEmailTokenModel.findOne({
        applicationId: application?._id,
        tokenHash: { $ne: token },
      })
        .lean()
        .exec(),
    ).toBeTruthy();
    const verified = await request(app)
      .get('/api/v1/public/applications/verify-email')
      .query({ token });
    expect(verified.status).toBe(200);
    expect(verified.body.verified).toBe(true);
    const replay = await request(app)
      .get('/api/v1/public/applications/verify-email')
      .query({ token });
    expect(replay.status).toBe(400);
    expect(
      (await PartnerApplicationModel.findById(application?._id).lean().exec())?.emailVerifiedAt,
    ).toBeInstanceOf(Date);
    await EmailOutboxModel.deleteOne({ _id: email?._id }).exec();
  });

  it('reviews only email-verified applications with permissioned documents, audit, and queued email', async () => {
    await seedRoles();
    const database = testConnection.db;
    if (!database) throw new Error('Test database is unavailable');
    await migrateApplicationReviewTemplates(database);
    await migrateApplicationReviewTemplates(database);
    const reviewer = await createTestUser('admin', 'application-reviewer');
    const salesUser = await createTestUser('admin', 'application-sales');
    const financeUser = await createTestUser('admin', 'application-finance');
    const reviewerRole = await RoleModel.findOne({ key: 'kyc_reviewer' }).exec();
    const salesRole = await RoleModel.findOne({ key: 'sales' }).exec();
    const financeRole = await RoleModel.findOne({ key: 'finance' }).exec();
    if (!reviewerRole || !salesRole || !financeRole)
      throw new Error('Application roles are missing');
    await UserRoleModel.create([
      { userId: new Types.ObjectId(reviewer.id), roleId: reviewerRole._id },
      { userId: new Types.ObjectId(salesUser.id), roleId: salesRole._id },
      { userId: new Types.ObjectId(financeUser.id), roleId: financeRole._id },
    ]);
    const infoApplication = await PartnerApplicationModel.create({
      applicantName: 'Synthetic Review Applicant',
      email: 'review@example.test',
      mobile: '+910000000011',
      businessName: 'Synthetic Review Services',
      city: 'Synthetic City',
      state: 'TEST',
      pin: '123456',
      status: 'submitted',
      emailVerifiedAt: new Date(),
    });
    const approveApplication = await PartnerApplicationModel.create({
      applicantName: 'Synthetic Approval Applicant',
      email: 'approval@example.test',
      mobile: '+910000000012',
      businessName: 'Synthetic Approval Services',
      city: 'Synthetic City',
      state: 'TEST',
      pin: '123456',
      status: 'submitted',
      emailVerifiedAt: new Date(),
    });
    await PartnerApplicationModel.create({
      applicantName: 'Synthetic Unverified Applicant',
      email: 'unverified@example.test',
      mobile: '+910000000013',
      businessName: 'Synthetic Unverified Services',
      city: 'Synthetic City',
      state: 'TEST',
      pin: '123456',
      status: 'submitted',
    });
    const document = await KycDocumentModel.create({
      ownerType: 'application',
      ownerId: infoApplication._id,
      docFileKey: `applications/${infoApplication.id}/synthetic.pdf`,
      status: 'pending_upload',
    });
    const reviewApi = express();
    reviewApi.use(express.json());
    reviewApi.use((request, response, next) => {
      response.locals.actor = createActor({
        userId: request.header('x-user-id') ?? reviewer.id,
        kind: 'admin',
      });
      next();
    });
    reviewApi.use(
      createAdminApplicationsRouter(
        new AdminApplicationsService(
          new MongooseAdminApplicationsRepository(),
          auditRepository,
          new MongoEmailOutbox(),
          {
            signGet: async (key) => `http://storage.test/${key}?download=1`,
            objectExists: async () => true,
          },
        ),
        new MongoosePermissionResolver(),
      ),
    );

    const page = await request(reviewApi).get('/admin/applications');
    expect(page.status).toBe(200);
    const listedEmails = page.body.items.map((item: { email: string }) => item.email);
    expect(listedEmails).toContain('approval@example.test');
    expect(listedEmails).toContain('review@example.test');
    expect(listedEmails).not.toContain('unverified@example.test');
    const detail = await request(reviewApi).get(`/admin/applications/${infoApplication.id}`);
    expect(detail.body.application.email).toBe('review@example.test');
    expect(detail.body.documents).toEqual([{ id: String(document._id), status: 'pending_upload' }]);
    const viewLink = await request(reviewApi).get(
      `/admin/applications/${infoApplication.id}/documents/${document.id}/url`,
    );
    expect(viewLink.body).toEqual({
      url: `http://storage.test/${document.docFileKey}?download=1`,
      expiresInSeconds: 120,
    });
    expect((await KycDocumentModel.findById(document._id).lean().exec())?.status).toBe('uploaded');
    const otherApplicationDocument = await request(reviewApi).get(
      `/admin/applications/${approveApplication.id}/documents/${document.id}/url`,
    );
    expect(otherApplicationDocument.status).toBe(404);
    const noView = await request(reviewApi)
      .get('/admin/applications')
      .set('x-user-id', financeUser.id);
    expect(noView.status).toBe(403);
    const forbidden = await request(reviewApi)
      .post(`/admin/applications/${approveApplication.id}/approve`)
      .set('x-user-id', salesUser.id)
      .send({});
    expect(forbidden.status).toBe(403);
    const missingReason = await request(reviewApi)
      .post(`/admin/applications/${infoApplication.id}/request-info`)
      .send({});
    expect(missingReason.status).toBe(400);
    const requested = await request(reviewApi)
      .post(`/admin/applications/${infoApplication.id}/request-info`)
      .send({ reason: 'Synthetic missing document detail' });
    expect(requested.status).toBe(200);
    const rejected = await request(reviewApi)
      .post(`/admin/applications/${infoApplication.id}/reject`)
      .send({ reason: 'Synthetic review did not meet criteria' });
    expect(rejected.status).toBe(200);
    const duplicate = await request(reviewApi)
      .post(`/admin/applications/${infoApplication.id}/reject`)
      .send({ reason: 'Duplicate action' });
    expect(duplicate.status).toBe(409);
    const approved = await request(reviewApi)
      .post(`/admin/applications/${approveApplication.id}/approve`)
      .send({ tier: 'master_distributor' });
    expect(approved.status).toBe(200);
    const approvedApplication = await PartnerApplicationModel.findById(approveApplication._id)
      .lean()
      .exec();
    expect(approvedApplication?.partnerId).toBeDefined();
    const rootPartner = await PartnerModel.findById(approvedApplication?.partnerId).lean().exec();
    expect(rootPartner).toMatchObject({
      code: `PAR-${approveApplication.id.slice(-8).toUpperCase()}`,
      path: `/PAR-${approveApplication.id.slice(-8).toUpperCase()}/`,
      tier: 'master_distributor',
      status: 'pending_payment',
      needsReview: true,
      legalType: 'needs_review',
    });
    const invalidChildApp = await PartnerApplicationModel.create({
      applicantName: 'Synthetic Invalid Child',
      email: 'invalid-child@example.test',
      mobile: '+910000000014',
      businessName: 'Synthetic Invalid Child Services',
      city: 'Synthetic City',
      state: 'TEST',
      pin: '123456',
      status: 'submitted',
      emailVerifiedAt: new Date(),
    });
    const invalidParentApproval = await request(reviewApi)
      .post(`/admin/applications/${invalidChildApp.id}/approve`)
      .send({ tier: 'retailer' });
    expect(invalidParentApproval.status).toBe(400);
    expect(await PartnerApplicationModel.findById(invalidChildApp._id).lean().exec()).toMatchObject(
      { status: 'submitted' },
    );
    expect(await PartnerModel.countDocuments()).toBe(1);
    const lowerTierParent = await PartnerModel.create({
      code: 'PAR-SYNTHLOWER',
      parentId: rootPartner?._id,
      path: `${rootPartner?.path}PAR-SYNTHLOWER/`,
      tier: 'retailer',
      status: 'pending_payment',
      needsReview: true,
      businessName: 'Synthetic Lower Tier',
      legalType: 'needs_review',
      address: 'needs_review',
      pin: '123456',
      state: 'TEST',
    });
    const invalidTierApp = await PartnerApplicationModel.create({
      applicantName: 'Synthetic Invalid Tier Parent',
      email: 'invalid-tier-parent@example.test',
      mobile: '+910000000016',
      businessName: 'Synthetic Invalid Tier Parent Services',
      city: 'Synthetic City',
      state: 'TEST',
      pin: '123456',
      status: 'submitted',
      emailVerifiedAt: new Date(),
    });
    const invalidTierApproval = await request(reviewApi)
      .post(`/admin/applications/${invalidTierApp.id}/approve`)
      .send({ tier: 'distributor', parentId: String(lowerTierParent._id) });
    expect(invalidTierApproval.status).toBe(400);
    expect(await PartnerApplicationModel.findById(invalidTierApp._id).lean().exec()).toMatchObject({
      status: 'submitted',
    });
    const childApplication = await PartnerApplicationModel.create({
      applicantName: 'Synthetic Child',
      email: 'child@example.test',
      mobile: '+910000000015',
      businessName: 'Synthetic Child Services',
      city: 'Synthetic City',
      state: 'TEST',
      pin: '123456',
      status: 'submitted',
      emailVerifiedAt: new Date(),
    });
    const childApproval = await request(reviewApi)
      .post(`/admin/applications/${childApplication.id}/approve`)
      .send({ tier: 'distributor', parentId: String(rootPartner?._id) });
    expect(childApproval.status).toBe(200);
    const childLinkedApplication = await PartnerApplicationModel.findById(childApplication._id)
      .lean()
      .exec();
    const childPartner = await PartnerModel.findById(childLinkedApplication?.partnerId)
      .lean()
      .exec();
    expect(childPartner?.parentId?.toString()).toBe(rootPartner?._id.toString());
    expect(childPartner?.path).toBe(`${rootPartner?.path}${childPartner?.code}/`);
    expect(childPartner?.code).not.toBe(rootPartner?.code);
    const tree = await new MongoosePartnerHierarchyRepository().treeForActor(
      createActor(
        { userId: reviewer.id, kind: 'partner' },
        { partnerId: String(rootPartner?._id) },
      ),
    );
    expect(tree?.children.map(({ id }) => id).sort()).toEqual(
      [String(lowerTierParent._id), String(childPartner?._id)].sort(),
    );
    expect(
      await new MongoosePartnerHierarchyRepository().treeForActor(
        createActor({ userId: reviewer.id, kind: 'partner' }),
      ),
    ).toBeNull();
    const updated = await PartnerApplicationModel.findById(infoApplication._id).lean().exec();
    expect(updated?.status).toBe('rejected');
    expect(updated?.reviewerId?.toHexString()).toBe(reviewer.id);
    expect(updated?.decisionReason).toBe('Synthetic review did not meet criteria');
    expect(
      await EmailOutboxModel.countDocuments({
        templateKey: {
          $in: ['application_approved', 'application_rejected', 'application_request_info'],
        },
      }),
    ).toBe(4);
    expect(
      (
        await auditRepository.find({
          action: 'partner_application.rejected',
          entityId: infoApplication.id,
          page: 1,
          pageSize: 10,
        })
      ).total,
    ).toBe(1);
    await EmailOutboxModel.deleteMany({
      templateKey: {
        $in: ['application_approved', 'application_rejected', 'application_request_info'],
      },
    }).exec();
  });

  it('invites lower-tier partners idempotently within quota and binds approval to the reserved seat', async () => {
    const database = testConnection.db;
    if (!database) throw new Error('Test database is unavailable');
    await migratePartnerCollections(database);
    await migratePartnerInvitations(database);
    await migratePartnerInvitations(database);
    await seedRoles();

    const masterRole = await RoleModel.findOne({ key: 'master_distributor' }).exec();
    if (!masterRole) throw new Error('Master distributor role is missing');
    const inviter = await createTestUser('partner', 'inviter-master');
    const distributorInviter = await createTestUser('partner', 'inviter-distributor');
    const reviewer = await createTestUser('admin', 'invite-reviewer');
    const retailerShapedUser = await createTestUser('partner', 'inviter-retailer-shape');
    await UserRoleModel.create([
      { userId: inviter.id, roleId: masterRole._id },
      { userId: distributorInviter.id, roleId: masterRole._id },
      { userId: retailerShapedUser.id, roleId: masterRole._id },
    ]);
    const planId = new Types.ObjectId();
    const distributorPlanId = new Types.ObjectId();
    const contendingPlanId = new Types.ObjectId();
    const master = await PartnerModel.create({
      code: 'PAR-INVITEMASTER',
      path: '/PAR-INVITEMASTER/',
      tier: 'master_distributor',
      planId,
      status: 'active',
      needsReview: false,
      businessName: 'Synthetic Master Network',
      legalType: 'needs_review',
      address: 'needs_review',
      pin: '123456',
      state: 'TEST',
    });
    const ineligibleRetailer = await PartnerModel.create({
      code: 'PAR-INVITERETAIL',
      path: '/PAR-INVITERETAIL/',
      tier: 'retailer',
      planId,
      status: 'active',
      needsReview: false,
      businessName: 'Synthetic Retail Node',
      legalType: 'needs_review',
      address: 'needs_review',
      pin: '123456',
      state: 'TEST',
    });
    const distributor = await PartnerModel.create({
      code: 'PAR-INVITEDIST',
      parentId: master._id,
      path: `${master.path}PAR-INVITEDIST/`,
      tier: 'distributor',
      planId: distributorPlanId,
      status: 'active',
      needsReview: false,
      businessName: 'Synthetic Distributor Node',
      legalType: 'needs_review',
      address: 'needs_review',
      pin: '123456',
      state: 'TEST',
    });
    await PartnerUserModel.create([
      { partnerId: master._id, userId: inviter.id, role: 'owner', staffPermissions: [] },
      {
        partnerId: distributor._id,
        userId: distributorInviter.id,
        role: 'owner',
        staffPermissions: [],
      },
      {
        partnerId: ineligibleRetailer._id,
        userId: retailerShapedUser.id,
        role: 'owner',
        staffPermissions: [],
      },
    ]);
    const quotaRepository: PartnerIdQuotaRepository = {
      idQuota: async (candidate) =>
        candidate.equals(planId)
          ? 1
          : candidate.equals(distributorPlanId)
            ? 2
            : candidate.equals(contendingPlanId)
              ? 1
              : null,
    };
    const invitationService = new PartnerInvitationsService(
      new MongoosePartnerInvitationsRepository(
        quotaRepository,
        new MongoEmailOutbox(),
        'http://localhost:8080',
      ),
      auditRepository,
    );
    const invitationApi = express();
    invitationApi.use(express.json());
    invitationApi.use((request, response, next) => {
      const userId = request.header('x-user-id') ?? inviter.id;
      const partnerId = request.header('x-partner-id') ?? String(master._id);
      response.locals.actor = createActor({ userId, kind: 'partner' }, { partnerId });
      next();
    });
    invitationApi.use(
      createPartnerInvitationsRouter(invitationService, new MongoosePermissionResolver()),
    );

    const headers = { 'idempotency-key': 'invite-master-0001' };
    const duplicateRequests = await Promise.all([
      request(invitationApi)
        .post('/partners/invite')
        .set(headers)
        .send({ email: 'lower@example.test' }),
      request(invitationApi)
        .post('/partners/invite')
        .set(headers)
        .send({ email: 'lower@example.test' }),
    ]);
    expect(duplicateRequests.map(({ status }) => status).sort()).toEqual([200, 202]);
    expect(duplicateRequests[0]?.body.invitationId).toBe(duplicateRequests[1]?.body.invitationId);
    expect(duplicateRequests[0]?.body.tier).toBe('distributor');
    expect(
      (
        await auditRepository.find({
          action: 'partner.invitation.created',
          entityId: duplicateRequests[0]?.body.invitationId,
          page: 1,
          pageSize: 10,
        })
      ).total,
    ).toBe(1);
    const reusedKey = await request(invitationApi)
      .post('/partners/invite')
      .set(headers)
      .send({ email: 'different@example.test' });
    expect(reusedKey.status).toBe(409);
    expect(reusedKey.body.code).toBe('IDEMPOTENCY_KEY_REUSED');
    expect(await PartnerSeatModel.countDocuments({ ownerPartnerId: master._id })).toBe(1);
    expect((await PartnerModel.findById(master._id).lean().exec())?.seatsReserved).toBe(1);
    expect(await EmailOutboxModel.countDocuments({ templateKey: 'partner_invitation' })).toBe(1);

    const exhausted = await request(invitationApi)
      .post('/partners/invite')
      .set({ 'idempotency-key': 'invite-master-0002' })
      .send({ email: 'second-lower@example.test' });
    expect(exhausted.status).toBe(409);
    expect(exhausted.body.code).toBe('SEAT_QUOTA_EXHAUSTED');
    const distributorInvite = await request(invitationApi)
      .post('/partners/invite')
      .set({
        'x-user-id': distributorInviter.id,
        'x-partner-id': String(distributor._id),
        'idempotency-key': 'invite-distributor-0001',
      })
      .send({ email: 'retailer@example.test' });
    expect(distributorInvite.status).toBe(202);
    expect(distributorInvite.body.tier).toBe('retailer');
    expect(
      (await PartnerSeatModel.findOne({ ownerPartnerId: distributor._id }).lean().exec())?.path,
    ).toBe(distributor.path);

    const contendingInviter = await createTestUser('partner', 'inviter-concurrent-quota');
    await UserRoleModel.create({ userId: contendingInviter.id, roleId: masterRole._id });
    const contendingPartner = await PartnerModel.create({
      code: 'PAR-CONCURRENT',
      path: '/PAR-CONCURRENT/',
      tier: 'master_distributor',
      planId: contendingPlanId,
      status: 'active',
      needsReview: false,
      businessName: 'Synthetic Concurrent Network',
      legalType: 'needs_review',
      address: 'needs_review',
      pin: '123456',
      state: 'TEST',
    });
    await PartnerUserModel.create({
      partnerId: contendingPartner._id,
      userId: contendingInviter.id,
      role: 'owner',
      staffPermissions: [],
    });
    const competingInvites = await Promise.all(
      ['invite-concurrent-0001', 'invite-concurrent-0002'].map((key) =>
        request(invitationApi)
          .post('/partners/invite')
          .set({
            'x-user-id': contendingInviter.id,
            'x-partner-id': String(contendingPartner._id),
            'idempotency-key': key,
          })
          .send({ email: `${key}@example.test` }),
      ),
    );
    expect(competingInvites.map(({ status }) => status).sort()).toEqual([202, 409]);
    expect((await PartnerModel.findById(contendingPartner._id).lean().exec())?.seatsReserved).toBe(
      1,
    );
    expect(await PartnerSeatModel.countDocuments({ ownerPartnerId: contendingPartner._id })).toBe(
      1,
    );
    const noQuota = await request(invitationApi)
      .post('/partners/invite')
      .set({
        'x-user-id': retailerShapedUser.id,
        'x-partner-id': String(ineligibleRetailer._id),
        'idempotency-key': 'invite-retailer-0001',
      })
      .send({ email: 'not-eligible@example.test' });
    expect(noQuota.status).toBe(403);
    expect(await PartnerSeatModel.countDocuments({ ownerPartnerId: ineligibleRetailer._id })).toBe(
      0,
    );

    const seat = await PartnerSeatModel.findOne({ ownerPartnerId: master._id })
      .select('+inviteTokenHash')
      .lean()
      .exec();
    const email = await EmailOutboxModel.findOne({ templateKey: 'partner_invitation' })
      .lean()
      .exec();
    const inviteLink = new URL(String(email?.data.inviteLink));
    const token = inviteLink.searchParams.get('invite');
    if (!seat || !token) throw new Error('Synthetic invitation artifacts are missing');
    const applicationRepository = new MongoosePartnerApplicationRepository();
    expect(await applicationRepository.resolveInvitation(token, 'lower@example.test')).toEqual(
      seat._id,
    );
    expect(
      await applicationRepository.resolveInvitation(token, 'someone-else@example.test'),
    ).toBeNull();
    const applicationId = new Types.ObjectId();
    await applicationRepository.create(
      {
        applicantName: 'Synthetic Invited Applicant',
        email: 'lower@example.test',
        mobile: '+910000000021',
        businessName: 'Synthetic Invited Business',
        city: 'Synthetic City',
        state: 'TEST',
        pin: '123456',
        documents: [],
      },
      [],
      applicationId,
      seat._id,
    );
    await PartnerApplicationModel.updateOne(
      { _id: applicationId },
      { $set: { emailVerifiedAt: new Date() } },
    ).exec();
    const decision = await new MongooseAdminApplicationsRepository().decide(
      applicationId.toHexString(),
      reviewer.id,
      'approved',
      undefined,
      { tier: 'distributor', parentId: String(master._id) },
    );
    expect(decision?.updated.partnerId).toBeDefined();
    const child = await PartnerModel.findById(decision?.updated.partnerId).lean().exec();
    expect(child?.tier).toBe('distributor');
    expect(child?.parentId?.toString()).toBe(master._id.toString());
    expect(child?.path).toBe(`${master.path}${child?.code}/`);
    const assignedSeat = await PartnerSeatModel.findById(seat._id).lean().exec();
    expect(assignedSeat?.status).toBe('assigned');
    expect(assignedSeat?.assignedPartnerId?.toString()).toBe(child?._id.toString());
    await EmailOutboxModel.deleteMany({ templateKey: 'partner_invitation' }).exec();
  });

  it('fails closed when an inviter has no plan or an approved finite ID quota', async () => {
    const database = testConnection.db;
    if (!database) throw new Error('Test database is unavailable');
    const draftPlanId = new Types.ObjectId();
    await database.collection('plans').insertOne({
      _id: draftPlanId,
      active: true,
      needsReview: true,
      idQuota: 8,
    });
    const planQuotas = new MongoosePartnerIdQuotaRepository();
    expect(await planQuotas.idQuota(draftPlanId)).toBeNull();
    await database
      .collection('plans')
      .updateOne({ _id: draftPlanId }, { $set: { needsReview: false } });
    expect(await planQuotas.idQuota(draftPlanId)).toBe(8);

    const inviter = await createTestUser('partner', 'inviter-no-quota');
    const role = await RoleModel.findOne({ key: 'master_distributor' }).exec();
    if (!role) throw new Error('Master distributor role is missing');
    await UserRoleModel.create({ userId: inviter.id, roleId: role._id });
    const owner = await PartnerModel.create({
      code: 'PAR-NOQUOTA',
      path: '/PAR-NOQUOTA/',
      tier: 'master_distributor',
      status: 'active',
      needsReview: false,
      businessName: 'Synthetic No Quota',
      legalType: 'needs_review',
      address: 'needs_review',
      pin: '123456',
      state: 'TEST',
    });
    await PartnerUserModel.create({
      partnerId: owner._id,
      userId: inviter.id,
      role: 'owner',
      staffPermissions: [],
    });
    const api = express();
    api.use(express.json());
    api.use((_request, response, next) => {
      response.locals.actor = createActor(
        { userId: inviter.id, kind: 'partner' },
        { partnerId: String(owner._id) },
      );
      next();
    });
    api.use(
      createPartnerInvitationsRouter(
        new PartnerInvitationsService(
          new MongoosePartnerInvitationsRepository(
            { idQuota: async () => null },
            new MongoEmailOutbox(),
            'http://localhost:8080',
          ),
          auditRepository,
        ),
        new MongoosePermissionResolver(),
      ),
    );
    const response = await request(api)
      .post('/partners/invite')
      .set({ 'idempotency-key': 'invite-no-quota-1' })
      .send({ email: 'no-quota@example.test' });
    expect(response.status).toBe(409);
    expect(response.body.code).toBe('PLAN_QUOTA_UNAVAILABLE');
    expect((await PartnerModel.findById(owner._id).lean().exec())?.seatsReserved).toBe(0);
    expect(await PartnerSeatModel.countDocuments({ ownerPartnerId: owner._id })).toBe(0);
  });

  it('uses different HTTP-only cookies for admin and partner sessions', async () => {
    const admin = await createTestUser('admin', 'auth-admin');
    const partner = await createTestUser('partner', 'auth-partner');
    const adminResponse = await request(app)
      .post('/api/v1/auth/admin/login')
      .send({ email: admin.email, password: 'test-password-1' });
    const partnerResponse = await request(app)
      .post('/api/v1/auth/partner/login')
      .send({ email: partner.email, password: 'test-password-1' });

    expect(adminResponse.status).toBe(200);
    expect(adminResponse.headers['set-cookie'][0]).toContain('crm_admin_session=');
    expect(adminResponse.headers['set-cookie'][0]).toContain('HttpOnly');
    expect(adminResponse.headers['set-cookie'][0]).toContain('Max-Age=1800');
    expect(partnerResponse.status).toBe(200);
    expect(partnerResponse.headers['set-cookie'][0]).toContain('crm_partner_session=');
    expect(partnerResponse.headers['set-cookie'][0]).toContain('Max-Age=86400');
    expect(partnerResponse.body.csrfToken).toEqual(expect.any(String));
  });

  it('requires a synchronizer CSRF token for logout and revokes the Redis session', async () => {
    const user = await createTestUser('partner', 'csrf-partner');
    const login = await request(app)
      .post('/api/v1/auth/partner/login')
      .send({ email: user.email, password: 'test-password-1' });
    const cookie = String(login.headers['set-cookie'][0]).split(';')[0];

    const denied = await request(app).post('/api/v1/auth/logout').set('Cookie', cookie);
    expect(denied.status).toBe(403);

    const logout = await request(app)
      .post('/api/v1/auth/logout')
      .set('Cookie', cookie)
      .set('x-csrf-token', login.body.csrfToken);
    expect(logout.status).toBe(204);
    const reused = await request(app).post('/api/v1/auth/logout').set('Cookie', cookie);
    expect(reused.status).toBe(401);
  });

  it('locks accounts after the configured number of invalid passwords', async () => {
    const user = await createTestUser('partner', 'lockout-partner');
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const response = await request(app)
        .post('/api/v1/auth/partner/login')
        .send({ email: user.email, password: 'wrong-password' });
      expect(response.status).toBe(401);
      expect(response.body.code).toBe('INVALID_CREDENTIALS');
    }

    const stored = await UserModel.findById(user.id).lean().exec();
    expect(stored?.failedLogins).toBe(5);
    expect(stored?.lockedUntil?.getTime()).toBeGreaterThan(Date.now());
    const correctPassword = await request(app)
      .post('/api/v1/auth/partner/login')
      .send({ email: user.email, password: 'test-password-1' });
    expect(correctPassword.status).toBe(401);
  });

  it('requires admin TOTP setup, encrypts the secret, and permits each recovery code once', async () => {
    const user = await createTestUser('admin', 'totp-admin');
    const login = await request(app)
      .post('/api/v1/auth/admin/login')
      .send({ email: user.email, password: 'test-password-1' });
    const cookie = String(login.headers['set-cookie'][0]).split(';')[0];
    expect(login.body.setupRequired).toBe(true);
    const gated = await request(app).get('/api/v1/private-placeholder').set('Cookie', cookie);
    expect(gated.status).toBe(403);
    expect(gated.body.code).toBe('TOTP_SETUP_REQUIRED');

    const setup = await request(app)
      .post('/api/v1/auth/admin/2fa/setup')
      .set('Cookie', cookie)
      .set('x-csrf-token', login.body.csrfToken);
    expect(setup.status).toBe(200);
    expect(setup.body.otpauthUrl).toContain('otpauth://totp/');

    const verification = await request(app)
      .post('/api/v1/auth/admin/2fa/verify')
      .set('Cookie', cookie)
      .set('x-csrf-token', login.body.csrfToken)
      .send({ code: totpCode(setup.body.secret) });
    expect(verification.status).toBe(200);
    expect(verification.body.recoveryCodes).toHaveLength(10);

    const stored = await UserModel.findById(user.id)
      .select('+totpSecretEnc +recoveryCodeHashes')
      .lean()
      .exec();
    expect(stored?.totpEnabled).toBe(true);
    expect(stored?.totpSecretEnc).not.toContain(setup.body.secret);
    expect(
      decryptField(
        stored!.totpSecretEnc!,
        loadConfig({ ...process.env, NODE_ENV: 'test' }).FIELD_ENCRYPTION_KEY,
      ),
    ).toBe(setup.body.secret);
    expect(stored?.recoveryCodeHashes).toHaveLength(10);
    expect(stored?.recoveryCodeHashes).not.toContain(verification.body.recoveryCodes[0]);

    const recovered = await request(app).post('/api/v1/auth/admin/login').send({
      email: user.email,
      password: 'test-password-1',
      recoveryCode: verification.body.recoveryCodes[0],
    });
    expect(recovered.status).toBe(200);
    const reused = await request(app).post('/api/v1/auth/admin/login').send({
      email: user.email,
      password: 'test-password-1',
      recoveryCode: verification.body.recoveryCodes[0],
    });
    expect(reused.status).toBe(401);
    expect(reused.body.code).toBe('INVALID_SECOND_FACTOR');

    const validTotp = await request(app)
      .post('/api/v1/auth/admin/login')
      .send({
        email: user.email,
        password: 'test-password-1',
        totpCode: totpCode(setup.body.secret),
      });
    expect(validTotp.status).toBe(200);
  });

  it('supports partner self-profile updates, password changes, optional TOTP, and role-aware session data', async () => {
    await seedRoles();
    const partner = await createTestUser('partner', 'partner-self-service');
    const retailer = await RoleModel.findOne({ key: 'retailer' }).exec();
    if (!retailer) throw new Error('Retailer role is unavailable');
    await UserRoleModel.create({ userId: partner.id, roleId: retailer._id });
    const client = request.agent(app);
    const login = await client.post('/api/v1/auth/partner/login').send({
      email: partner.email,
      password: 'test-password-1',
    });
    expect(login.status).toBe(200);
    const currentSession = await client.get('/api/v1/auth/me');
    expect(currentSession.body.permissions).toContain('orders.view');
    expect(currentSession.body.permissions).toContain('wallet.view');
    expect(currentSession.body.permissions).not.toContain('users.manage');
    const csrf = login.body.csrfToken as string;
    const setup = await client.post('/api/v1/auth/partner/2fa/setup').set('x-csrf-token', csrf);
    expect(setup.status).toBe(200);
    expect(setup.body.secret).toEqual(expect.any(String));
    const enrollment = await client
      .post('/api/v1/auth/partner/2fa/verify')
      .set('x-csrf-token', csrf)
      .send({ code: totpCode(setup.body.secret) });
    expect(enrollment.status).toBe(200);
    expect(enrollment.body.recoveryCodes).toHaveLength(10);

    const profile = await client.get('/api/v1/partners/me/profile');
    expect(profile.status).toBe(200);
    expect(profile.body.id).toBe(partner.id);
    const changed = await client
      .put('/api/v1/partners/me/profile')
      .set('x-csrf-token', csrf)
      .send({ name: 'Synthetic Partner Profile', mobile: '+910000000001' });
    expect(changed.status).toBe(200);
    expect(changed.body.name).toBe('Synthetic Partner Profile');
    const passwordChange = await client
      .put('/api/v1/partners/me/password')
      .set('x-csrf-token', csrf)
      .send({ currentPassword: 'test-password-1', newPassword: 'synthetic-new-pass-123' });
    expect(passwordChange.status).toBe(204);

    const missingFactor = await request(app).post('/api/v1/auth/partner/login').send({
      email: partner.email,
      password: 'synthetic-new-pass-123',
    });
    expect(missingFactor.status).toBe(401);
    const factorLogin = await request(app)
      .post('/api/v1/auth/partner/login')
      .send({
        email: partner.email,
        password: 'synthetic-new-pass-123',
        totpCode: totpCode(setup.body.secret),
      });
    expect(factorLogin.status).toBe(200);
    const storedPartner = await UserModel.findById(partner.id).lean().exec();
    expect(storedPartner?.totpEnabled).toBe(true);
  });

  it('queues generic password reset email and resets the password once using its emailed token', async () => {
    const user = await createTestUser('partner', 'reset-partner');
    await EmailTemplateModel.create({
      key: 'password_reset',
      subject: 'Reset your password',
      body: 'Open {{resetLink}}',
      enabled: true,
    });
    const absent = await request(app)
      .post('/api/v1/auth/password/forgot')
      .send({ email: 'nobody@example.test', kind: 'partner' });
    const requested = await request(app)
      .post('/api/v1/auth/password/forgot')
      .send({ email: user.email, kind: 'partner' });
    expect(absent.status).toBe(202);
    expect(requested.body).toEqual(absent.body);

    const outbox = await EmailOutboxModel.findOne({ to: user.email }).lean().exec();
    expect(outbox?.status).toBe('pending');
    expect(outbox?.templateKey).toBe('password_reset');
    const link = outbox?.data.resetLink;
    expect(link).toContain('/partner/reset?token=');
    const token = new URL(link).searchParams.get('token')!;
    const tokenRow = await PasswordResetTokenModel.findOne({ userId: user.id }).lean().exec();
    expect(tokenRow?.tokenHash).not.toContain(token);

    const reset = await request(app)
      .post('/api/v1/auth/password/reset')
      .send({ token, password: 'synthetic-new-password-456' });
    expect(reset.status).toBe(204);
    const replay = await request(app)
      .post('/api/v1/auth/password/reset')
      .send({ token, password: 'synthetic-replay-password-789' });
    expect(replay.status).toBe(400);
    const oldPassword = await request(app)
      .post('/api/v1/auth/partner/login')
      .send({ email: user.email, password: 'test-password-1' });
    const newPassword = await request(app)
      .post('/api/v1/auth/partner/login')
      .send({ email: user.email, password: 'synthetic-new-password-456' });
    expect(oldPassword.status).toBe(401);
    expect(newPassword.status).toBe(200);

    const failed = await deliverPendingEmail('smtp://127.0.0.1:1', 'crm@example.test');
    expect(failed).toBe(true);
    const retried = await EmailOutboxModel.findById(outbox?._id).lean().exec();
    expect(retried?.attempts).toBe(1);
    expect(retried?.status).toBe('pending');
    expect(retried?.lastError).toBeTruthy();
  });

  it('scopes partner KYC documents, validates private uploads, and queues one expiry reminder', async () => {
    const database = testConnection.db;
    if (!database) throw new Error('Test database is unavailable');
    await migratePartnerCollections(database);
    await migratePartnerKycReminders(database);
    await migratePartnerKycReminders(database);
    const owner = await createTestUser('partner', 'kyc-doc-owner');
    const otherOwner = await createTestUser('partner', 'kyc-doc-other-owner');
    const partner = await PartnerModel.create({
      code: 'PAR-KYC00001',
      path: '/PAR-KYC00001/',
      tier: 'retailer',
      status: 'pending_payment',
      needsReview: true,
      businessName: 'Synthetic KYC Partner',
      legalType: 'needs_review',
      address: 'needs_review',
      pin: '123456',
      state: 'TEST',
    });
    const otherPartner = await PartnerModel.create({
      code: 'PAR-KYC00002',
      path: '/PAR-KYC00002/',
      tier: 'retailer',
      status: 'pending_payment',
      needsReview: true,
      businessName: 'Synthetic Other KYC Partner',
      legalType: 'needs_review',
      address: 'needs_review',
      pin: '123456',
      state: 'TEST',
    });
    await PartnerUserModel.create([
      { partnerId: partner._id, userId: owner.id, role: 'owner' },
      { partnerId: otherPartner._id, userId: otherOwner.id, role: 'owner' },
    ]);

    const kycApi = express();
    kycApi.use(express.json());
    kycApi.use((request, response, next) => {
      const userId = request.header('x-user-id');
      const partnerId = request.header('x-partner-id');
      if (userId && partnerId)
        response.locals.actor = createActor({ userId, kind: 'partner' }, { partnerId });
      next();
    });
    kycApi.use(
      createPartnerKycRouter(
        new PartnerKycService({
          signPut: async (key) => `http://storage.test/${key}?upload=1`,
          signGet: async (key) => `http://storage.test/${key}?download=1`,
          objectExists: async () => true,
        }),
      ),
    );

    const route = `/partners/me/kyc-documents`;
    const unauthenticated = await request(kycApi).get(route);
    expect(unauthenticated.status).toBe(401);
    const before = await request(kycApi)
      .get(route)
      .set('x-user-id', owner.id)
      .set('x-partner-id', partner.id);
    expect(before.status).toBe(200);
    expect(before.body).toEqual([]);

    const invalid = await request(kycApi)
      .post(route)
      .set('x-user-id', owner.id)
      .set('x-partner-id', partner.id)
      .send({ documentType: 'identity', contentType: 'text/plain', size: 10 });
    expect(invalid.status).toBe(400);

    const expiry = new Date(Date.now() + 10 * 24 * 60 * 60_000).toISOString();
    const created = await request(kycApi)
      .post(route)
      .set('x-user-id', owner.id)
      .set('x-partner-id', partner.id)
      .send({
        documentType: 'address_proof',
        contentType: 'application/pdf',
        size: 100,
        expiresAt: expiry,
      });
    expect(created.status).toBe(201);
    expect(created.body.uploadUrl).toContain('storage.test/partners/');
    expect(created.body.uploadUrl).not.toContain(owner.email);

    const complete = await request(kycApi)
      .post(`${route}/${created.body.id}/complete`)
      .set('x-user-id', owner.id)
      .set('x-partner-id', partner.id);
    expect(complete.status).toBe(204);
    const otherPartnerRead = await request(kycApi)
      .get(`${route}/${created.body.id}/url`)
      .set('x-user-id', otherOwner.id)
      .set('x-partner-id', otherPartner.id);
    expect(otherPartnerRead.status).toBe(404);
    const list = await request(kycApi)
      .get(route)
      .set('x-user-id', owner.id)
      .set('x-partner-id', partner.id);
    expect(list.body).toHaveLength(1);
    expect(list.body[0]).toMatchObject({ documentType: 'address_proof', status: 'uploaded' });
    expect(list.body[0].docFileKey).toBeUndefined();

    const dueDate = new Date(Date.now() + 10 * 24 * 60 * 60_000);
    const pending = await KycDocumentModel.create({
      ownerType: 'partner',
      ownerId: partner._id,
      docFileKey: `partners/${partner.id}/kyc/pending-expiry.pdf`,
      documentType: 'business_proof',
      status: 'pending_upload',
      expiresAt: dueDate,
    });
    const farFuture = await KycDocumentModel.create({
      ownerType: 'partner',
      ownerId: partner._id,
      docFileKey: `partners/${partner.id}/kyc/far-expiry.pdf`,
      documentType: 'business_proof',
      status: 'uploaded',
      expiresAt: new Date(Date.now() + 50 * 24 * 60 * 60_000),
    });
    const parallelClaims = await Promise.all([
      queueKycExpiryReminders(),
      queueKycExpiryReminders(),
    ]);
    expect(parallelClaims.reduce((sum, count) => sum + count, 0)).toBe(1);
    expect(await queueKycExpiryReminders()).toBe(0);
    expect(
      (await KycDocumentModel.findById(pending._id).lean().exec())?.expiryReminderQueuedAt,
    ).toBeUndefined();
    expect(
      (await KycDocumentModel.findById(farFuture._id).lean().exec())?.expiryReminderQueuedAt,
    ).toBeUndefined();
    const reminder = await EmailOutboxModel.findOne({
      to: owner.email,
      templateKey: 'partner_kyc_expiry',
    })
      .lean()
      .exec();
    expect(reminder?.data).toMatchObject({
      documentReference: created.body.id.slice(-8).toUpperCase(),
    });
    expect(JSON.stringify(reminder?.data)).not.toContain(owner.email);
    expect(JSON.stringify(reminder?.data)).not.toContain('partners/');
    await EmailOutboxModel.deleteMany({ templateKey: 'partner_kyc_expiry' }).exec();
  });

  it('lists the admin partner hierarchy, enforces status transitions, and invalidates sessions on 2FA reset', async () => {
    await seedRoles();
    const superAdminRole = await RoleModel.findOne({ key: 'super_admin' }).exec();
    const partnerRole = await RoleModel.findOne({ key: 'retailer' }).exec();
    if (!superAdminRole || !partnerRole) throw new Error('Required roles are missing');
    const admin = await createTestUser('admin', 'partner-admin-actions');
    const owner = await createTestUser('partner', 'partner-admin-owner');
    const partnerUser = await UserModel.findById(owner.id).exec();
    if (!partnerUser) throw new Error('Synthetic partner user is missing');
    await UserRoleModel.create([
      { userId: admin.id, roleId: superAdminRole._id },
      { userId: owner.id, roleId: partnerRole._id },
    ]);
    const parent = await PartnerModel.create({
      code: 'PAR-ADMIN-ROOT',
      path: '/PAR-ADMIN-ROOT/',
      tier: 'master_distributor',
      status: 'active',
      needsReview: false,
      businessName: 'Synthetic Admin Root',
      legalType: 'needs_review',
      address: 'needs_review',
      pin: '123456',
      state: 'TEST',
    });
    const child = await PartnerModel.create({
      code: 'PAR-ADMIN-CHILD',
      parentId: parent._id,
      path: '/PAR-ADMIN-ROOT/PAR-ADMIN-CHILD/',
      tier: 'retailer',
      status: 'active',
      needsReview: false,
      businessName: 'Synthetic Admin Child',
      legalType: 'needs_review',
      address: 'needs_review',
      pin: '123456',
      state: 'TEST',
    });
    await PartnerUserModel.create({ partnerId: child._id, userId: owner.id, role: 'owner' });

    const partnerLogin = await request(app).post('/api/v1/auth/partner/login').send({
      email: owner.email,
      password: 'test-password-1',
    });
    expect(partnerLogin.status).toBe(200);
    const cookieHeader = partnerLogin.headers['set-cookie'];
    const partnerCookie = Array.isArray(cookieHeader) ? cookieHeader[0]?.split(';')[0] : undefined;
    if (!partnerCookie) throw new Error('Partner session cookie was not created');
    const actorRepository = new MongooseActorRepository();
    const protectedPartnerApi = createApp(
      authRouter,
      createCsrfProtection(redis),
      createAuthenticationProtection(redis, actorRepository),
      [createPartnerProfileRouter(new MongoosePartnerProfileRepository(), auditRepository)],
    );
    expect(
      (
        await request(protectedPartnerApi)
          .get('/api/v1/partners/me/profile')
          .set('cookie', partnerCookie)
      ).status,
    ).toBe(200);
    partnerUser.totpEnabled = true;
    partnerUser.totpSecretEnc = 'synthetic-encrypted-secret';
    partnerUser.recoveryCodeHashes = ['synthetic-recovery-hash'];
    await partnerUser.save();

    const adminPartnerApi = express();
    adminPartnerApi.use(express.json());
    adminPartnerApi.use((_request, response, next) => {
      response.locals.actor = createActor({ userId: admin.id, kind: 'admin' });
      next();
    });
    adminPartnerApi.use(
      createAdminPartnersRouter(new MongoosePermissionResolver(), auditRepository),
    );
    const listed = await request(adminPartnerApi).get('/admin/partners');
    expect(listed.status).toBe(200);
    expect(listed.body.items.map((item: { id: string }) => item.id)).toContain(child.id);
    const detail = await request(adminPartnerApi).get(`/admin/partners/${child.id}`);
    expect(detail.body).toMatchObject({ id: child.id, parentId: parent.id, status: 'active' });
    const tree = await request(adminPartnerApi).get('/admin/partners/tree');
    expect(
      tree.body.items.find((node: { id: string }) => node.id === parent.id).children[0].id,
    ).toBe(child.id);

    const suspended = await request(adminPartnerApi).post(`/admin/partners/${child.id}/suspend`);
    expect(suspended.status).toBe(200);
    expect(suspended.body.status).toBe('suspended');
    expect(await actorRepository.findActor(owner.id, 'partner', 0)).toBeNull();
    const reactivated = await request(adminPartnerApi).post(
      `/admin/partners/${child.id}/reactivate`,
    );
    expect(reactivated.status).toBe(200);
    expect(await actorRepository.findActor(owner.id, 'partner', 0)).not.toBeNull();

    const reset = await request(adminPartnerApi).post(`/admin/partners/${child.id}/reset-2fa`);
    expect(reset.status).toBe(200);
    const resetOwner = await UserModel.findById(owner.id)
      .select('+totpSecretEnc +recoveryCodeHashes')
      .lean()
      .exec();
    expect(resetOwner?.totpEnabled).toBe(false);
    expect(resetOwner?.totpSecretEnc).toBeUndefined();
    expect(resetOwner?.authVersion).toBe(1);
    expect(await actorRepository.findActor(owner.id, 'partner', 0)).toBeNull();
    expect(await actorRepository.findActor(owner.id, 'partner', 1)).not.toBeNull();
    expect(
      (
        await request(protectedPartnerApi)
          .get('/api/v1/partners/me/profile')
          .set('cookie', partnerCookie)
      ).status,
    ).toBe(401);
    expect(
      (
        await auditRepository.find({
          action: 'partner.two_factor.reset',
          entityId: child.id,
          page: 1,
          pageSize: 5,
        })
      ).total,
    ).toBe(1);

    const partnerCall = express();
    partnerCall.use((_request, response, next) => {
      response.locals.actor = createActor({ userId: owner.id, kind: 'partner' });
      next();
    });
    partnerCall.use(createAdminPartnersRouter(new MongoosePermissionResolver(), auditRepository));
    expect((await request(partnerCall).get('/admin/partners')).status).toBe(403);
  });

  it('stores PAN and bank account as authenticated ciphertext and returns only masked details to owners', async () => {
    const config = loadConfig({ ...process.env, NODE_ENV: 'test' });
    const owner = await createTestUser('partner', 'secure-data-owner');
    const staff = await createTestUser('partner', 'secure-data-staff');
    const partner = await PartnerModel.create({
      code: 'PAR-SECURE-DATA',
      path: '/PAR-SECURE-DATA/',
      tier: 'retailer',
      status: 'pending_payment',
      needsReview: true,
      businessName: 'Synthetic Secure Data Partner',
      legalType: 'needs_review',
      address: 'needs_review',
      pin: '123456',
      state: 'TEST',
    });
    await PartnerUserModel.create([
      { partnerId: partner._id, userId: owner.id, role: 'owner' },
      { partnerId: partner._id, userId: staff.id, role: 'staff' },
    ]);
    const secureApi = express();
    secureApi.use(express.json());
    secureApi.use((request, response, next) => {
      const userId = request.header('x-user-id');
      const partnerId = request.header('x-partner-id');
      if (userId && partnerId)
        response.locals.actor = createActor({ userId, kind: 'partner' }, { partnerId });
      next();
    });
    secureApi.use(
      createPartnerSensitiveDataRouter(
        new PartnerSensitiveDataRepository(config.FIELD_ENCRYPTION_KEY),
        auditRepository,
      ),
    );

    const invalid = await request(secureApi)
      .put('/partners/me/secure-details')
      .set('x-user-id', owner.id)
      .set('x-partner-id', partner.id)
      .send({ pan: 'not-a-pan', bankAccount: '1234567890', bankIfsc: 'ABCD0123456' });
    expect(invalid.status).toBe(400);
    const data = { pan: 'ABCDE1234F', bankAccount: '123456789012', bankIfsc: 'ABCD0123456' };
    const saved = await request(secureApi)
      .put('/partners/me/secure-details')
      .set('x-user-id', owner.id)
      .set('x-partner-id', partner.id)
      .send(data);
    expect(saved.status).toBe(200);
    expect(saved.body).toEqual({
      pan: 'AB••••••4F',
      bankAccount: '••••••••9012',
      bankIfsc: 'ABCD••••',
    });
    const raw = await PartnerModel.collection.findOne({ _id: partner._id });
    expect(raw?.panEnc).toEqual(expect.any(String));
    expect(raw?.bankAccountEnc).toEqual(expect.any(String));
    expect(raw?.panEnc).not.toContain(data.pan);
    expect(raw?.bankAccountEnc).not.toContain(data.bankAccount);
    expect(decryptField(String(raw?.panEnc), config.FIELD_ENCRYPTION_KEY)).toBe(data.pan);
    expect(decryptField(String(raw?.bankAccountEnc), config.FIELD_ENCRYPTION_KEY)).toBe(
      data.bankAccount,
    );
    const reread = await request(secureApi)
      .get('/partners/me/secure-details')
      .set('x-user-id', owner.id)
      .set('x-partner-id', partner.id);
    expect(reread.body).toEqual(saved.body);
    const staffDenied = await request(secureApi)
      .get('/partners/me/secure-details')
      .set('x-user-id', staff.id)
      .set('x-partner-id', partner.id);
    expect(staffDenied.status).toBe(404);
    const otherPartnerDenied = await request(secureApi)
      .get('/partners/me/secure-details')
      .set('x-user-id', staff.id)
      .set('x-partner-id', new Types.ObjectId().toHexString());
    expect(otherPartnerDenied.status).toBe(404);
    const audit = await auditRepository.find({
      action: 'partner.secure_details.updated',
      entityId: partner.id,
      page: 1,
      pageSize: 5,
    });
    expect(audit.items[0]?.before).toEqual({ secureDetailsPresent: true });
    expect(JSON.stringify(audit.items[0])).not.toContain(data.pan);
    expect(JSON.stringify(audit.items[0])).not.toContain(data.bankAccount);
  });

  it('returns an Actor-rooted partner network with direct/downline counts and denies unrelated roots', async () => {
    await seedRoles();
    const partnerRole = await RoleModel.findOne({ key: 'master_distributor' }).exec();
    if (!partnerRole) throw new Error('Master distributor role is missing');
    const ownerA = await createTestUser('partner', 'network-root-a');
    const ownerB = await createTestUser('partner', 'network-root-b');
    const staff = await createTestUser('partner', 'network-staff');
    await UserRoleModel.create([
      { userId: ownerA.id, roleId: partnerRole._id },
      { userId: ownerB.id, roleId: partnerRole._id },
    ]);
    const makePartner = (code: string, path: string, parentId?: Types.ObjectId) =>
      PartnerModel.create({
        code,
        path,
        ...(parentId ? { parentId } : {}),
        tier: parentId ? 'distributor' : 'master_distributor',
        status: 'active',
        needsReview: false,
        businessName: `Synthetic ${code}`,
        legalType: 'needs_review',
        address: 'needs_review',
        pin: '123456',
        state: 'TEST',
      });
    const rootA = await makePartner('PAR-NET-A', '/PAR-NET-A/');
    const childA = await makePartner('PAR-NET-A1', `${rootA.path}PAR-NET-A1/`, rootA._id);
    const grandchildA = await makePartner('PAR-NET-A2', `${childA.path}PAR-NET-A2/`, childA._id);
    const rootB = await makePartner('PAR-NET-B', '/PAR-NET-B/');
    await makePartner('PAR-NET-B1', `${rootB.path}PAR-NET-B1/`, rootB._id);
    await PartnerUserModel.create([
      { partnerId: rootA._id, userId: ownerA.id, role: 'owner' },
      { partnerId: rootB._id, userId: ownerB.id, role: 'owner' },
      { partnerId: rootA._id, userId: staff.id, role: 'staff' },
    ]);

    const networkApi = express();
    networkApi.use((request, response, next) => {
      const userId = request.header('x-user-id');
      const partnerId = request.header('x-partner-id');
      if (userId && partnerId)
        response.locals.actor = createActor({ userId, kind: 'partner' }, { partnerId });
      next();
    });
    networkApi.use(createPartnerHierarchyRouter(new MongoosePermissionResolver()));
    const treeA = await request(networkApi)
      .get('/partners/tree')
      .set('x-user-id', ownerA.id)
      .set('x-partner-id', rootA.id);
    expect(treeA.status).toBe(200);
    expect(treeA.body).toMatchObject({
      id: rootA.id,
      directChildrenCount: 1,
      descendantCount: 2,
      children: [{ id: childA.id, directChildrenCount: 1, descendantCount: 1 }],
    });
    expect(JSON.stringify(treeA.body)).toContain(grandchildA.id);
    expect(JSON.stringify(treeA.body)).not.toContain(rootB.id);
    const treeB = await request(networkApi)
      .get('/partners/tree')
      .set('x-user-id', ownerB.id)
      .set('x-partner-id', rootB.id);
    expect(treeB.body.id).toBe(rootB.id);
    expect(JSON.stringify(treeB.body)).not.toContain(childA.id);
    const staffDenied = await request(networkApi)
      .get('/partners/tree')
      .set('x-user-id', staff.id)
      .set('x-partner-id', rootA.id);
    expect(staffDenied.status).toBe(403);
    await PartnerModel.updateOne({ _id: rootA._id }, { $set: { status: 'suspended' } }).exec();
    const suspendedDenied = await request(networkApi)
      .get('/partners/tree')
      .set('x-user-id', ownerA.id)
      .set('x-partner-id', rootA.id);
    expect(suspendedDenied.status).toBe(404);
  });
  it('lists and downloads only issued partner invoices and keeps invoice PDFs private', async () => {
    const ownerA = new Types.ObjectId();
    const ownerB = new Types.ObjectId();
    let invoiceNumberSeed = 90_000_000;
    const makeInvoice = (partnerId: Types.ObjectId, status: 'draft' | 'issued' | 'paid') =>
      InvoiceModel.create({
        financialYear: '2026-27',
        invoiceNumber: status === 'draft' ? undefined : invoiceNumberSeed++,
        kind: 'plan',
        partnerId,
        subtotalPaise: 1_000,
        taxPaise: 0,
        cgstPaise: 0,
        sgstPaise: 0,
        igstPaise: 0,
        totalPaise: 1_000,
        status,
        ...(status === 'draft'
          ? {}
          : {
              issuedAt: new Date(),
              sellerSnapshot: {
                legalName: 'Synthetic Seller',
                address: 'Synthetic Seller Address',
                state: 'Synthetic',
                gstin: 'SYNTHETICGSTIN',
              },
              buyerSnapshot: {
                name: 'Synthetic Invoice Buyer',
                address: 'Synthetic Buyer Address',
                state: 'Synthetic',
              },
            }),
      });
    const invoiceA = await makeInvoice(ownerA, 'issued');
    const invoicePaidA = await makeInvoice(ownerA, 'paid');
    const invoiceDraftA = await makeInvoice(ownerA, 'draft');
    const invoiceB = await makeInvoice(ownerB, 'issued');
    await InvoiceLineModel.create({
      invoiceId: invoiceA._id,
      description: 'Synthetic service',
      quantity: 1,
      unitPaise: 1_000,
      gstRateBp: 0,
      subtotalPaise: 1_000,
    });
    const api = express();
    api.use((request, response, next) => {
      const userId = request.header('x-user-id');
      const partnerId = request.header('x-partner-id');
      const kind = request.header('x-kind');
      if (userId && kind === 'admin') response.locals.actor = createActor({ userId, kind });
      else if (userId && partnerId && kind === 'partner')
        response.locals.actor = createActor({ userId, kind }, { partnerId });
      next();
    });
    api.use(
      createPartnerInvoicesRouter({
        permissionsForUser: async () => new Set(['invoices.view']),
      }),
    );
    const headersA = {
      'x-user-id': new Types.ObjectId().toHexString(),
      'x-partner-id': ownerA.toHexString(),
      'x-kind': 'partner',
    };
    const headersB = {
      'x-user-id': new Types.ObjectId().toHexString(),
      'x-partner-id': ownerB.toHexString(),
      'x-kind': 'partner',
    };
    const listA = await request(api).get('/invoices').set(headersA);
    expect(listA.status).toBe(200);
    expect(listA.body.map((row: { id: string }) => row.id)).toEqual([
      String(invoicePaidA._id),
      String(invoiceA._id),
    ]);
    expect(JSON.stringify(listA.body)).not.toContain('Synthetic Invoice Buyer');
    expect(listA.body.map((row: { id: string }) => row.id)).not.toContain(
      String(invoiceDraftA._id),
    );
    const listB = await request(api).get('/invoices').set(headersB);
    expect(listB.body.map((row: { id: string }) => row.id)).toEqual([String(invoiceB._id)]);
    const pdf = await request(api)
      .get(`/invoices/${String(invoiceA._id)}/pdf`)
      .set(headersA);
    expect(pdf.status).toBe(200);
    expect(pdf.headers['content-type']).toContain('application/pdf');
    expect(pdf.headers['cache-control']).toBe('private, no-store');
    expect(pdf.headers['x-content-type-options']).toBe('nosniff');
    expect(pdf.body.subarray(0, 4).toString()).toBe('%PDF');
    expect(pdf.body.toString()).toContain('Synthetic Invoice Buyer');
    expect(
      (
        await request(api)
          .get(`/invoices/${String(invoiceA._id)}/pdf`)
          .set(headersB)
      ).status,
    ).toBe(404);
    expect(
      (
        await request(api)
          .get(`/invoices/${String(invoiceDraftA._id)}/pdf`)
          .set(headersA)
      ).status,
    ).toBe(404);
    expect((await request(api).get('/invoices')).status).toBe(401);
    expect(
      (
        await request(api)
          .get('/invoices')
          .set({ 'x-user-id': new Types.ObjectId().toHexString(), 'x-kind': 'admin' })
      ).status,
    ).toBe(403);
    const deniedApi = express();
    deniedApi.use((request, response, next) => {
      response.locals.actor = createActor(
        { userId: new Types.ObjectId().toHexString(), kind: 'partner' },
        { partnerId: ownerA.toHexString() },
      );
      next();
    });
    deniedApi.use(createPartnerInvoicesRouter({ permissionsForUser: async () => new Set() }));
    expect((await request(deniedApi).get('/invoices')).status).toBe(403);
  });

  it('lists admin invoices, voids only drafts, and issues a synthetic credit note behind the owner gate', async () => {
    const admin = await createTestUser('admin', `invoice-admin-${randomUUID()}`);
    await seedRoles();
    const financeRole = await RoleModel.findOne({ key: 'finance', kind: 'admin' }).lean().exec();
    if (!financeRole) throw new Error('Finance role is unavailable');
    await UserRoleModel.create({ userId: admin.id, roleId: financeRole._id });
    const partnerId = new Types.ObjectId();
    const original = await InvoiceModel.create({
      financialYear: '2046-47',
      invoiceNumber: 77,
      kind: 'plan',
      partnerId,
      subtotalPaise: 2_500,
      taxPaise: 0,
      cgstPaise: 0,
      sgstPaise: 0,
      igstPaise: 0,
      totalPaise: 2_500,
      status: 'paid',
      issuedAt: new Date(),
      sellerSnapshot: {
        legalName: 'Synthetic Seller',
        address: 'Synthetic Company Address',
        state: 'Synthetic',
        gstin: 'SYNTHETICGSTIN',
      },
      buyerSnapshot: {
        name: 'Synthetic Buyer',
        address: 'Synthetic Buyer Address',
        state: 'Synthetic',
      },
    });
    await InvoiceLineModel.create({
      invoiceId: original._id,
      description: 'Synthetic original line',
      quantity: 1,
      unitPaise: 2_500,
      gstRateBp: 0,
      subtotalPaise: 2_500,
    });
    const draft = await InvoiceModel.create({
      kind: 'plan',
      partnerId,
      subtotalPaise: 100,
      taxPaise: 0,
      totalPaise: 100,
      status: 'draft',
      buyerSnapshot: { name: 'Synthetic Draft', address: 'Local', state: 'Synthetic' },
    });
    const settings: InvoiceCompanySettings = {
      reviewStatus: 'approved',
      planTermsApproved: true,
      legalName: 'Synthetic Seller',
      address: 'Synthetic Company Address',
      state: 'Synthetic',
      gstin: 'SYNTHETICGSTIN',
      countryCode: 'IN',
    };
    const settingsProvider = { getInvoiceCompanySettings: async () => settings };
    const invoiceService = new InvoiceService(
      new MongooseInvoiceRepository(),
      new MongooseInvoiceNumberRepository(),
      settingsProvider,
    );
    const api = express();
    api.use((_request, response, next) => {
      response.locals.actor = createActor({ userId: admin.id, kind: 'admin' });
      next();
    });
    api.use(
      createAdminInvoicesRouter(
        new MongoosePermissionResolver(),
        auditRepository,
        undefined,
        invoiceService,
        settingsProvider,
      ),
    );
    const list = await request(api).get('/admin/invoices');
    expect(list.status).toBe(200);
    expect(list.body.items.map((item: { id: string }) => item.id)).toContain(String(original._id));
    expect(JSON.stringify(list.body)).not.toContain('Synthetic Buyer');
    const voided = await request(api)
      .post(`/admin/invoices/${String(draft._id)}/void`)
      .send({});
    expect(voided.status).toBe(200);
    expect((await InvoiceModel.findById(draft._id).lean().exec())?.status).toBe('void');
    expect(
      (
        await request(api)
          .post(`/admin/invoices/${String(original._id)}/void`)
          .send({})
      ).status,
    ).toBe(409);
    const creditNote = await request(api)
      .post(`/admin/invoices/${String(original._id)}/credit-note`)
      .send({});
    expect(creditNote.status).toBe(200);
    expect(creditNote.body).toMatchObject({
      kind: 'credit_note',
      status: 'issued',
      totalPaise: 2_500,
    });
    const replay = await request(api)
      .post(`/admin/invoices/${String(original._id)}/credit-note`)
      .send({});
    expect(replay.body.id).toBe(creditNote.body.id);
    expect(
      await InvoiceModel.countDocuments({ kind: 'credit_note', creditNoteForId: original._id }),
    ).toBe(1);

    const disabledApi = express();
    disabledApi.use((_request, response, next) => {
      response.locals.actor = createActor({ userId: admin.id, kind: 'admin' });
      next();
    });
    disabledApi.use(createAdminInvoicesRouter(new MongoosePermissionResolver(), auditRepository));
    const closedGate = await request(disabledApi)
      .post(`/admin/invoices/${String(original._id)}/credit-note`)
      .send({});
    expect(closedGate.status).toBe(409);
    expect(closedGate.body.code).toBe('INVOICE_ISSUANCE_DISABLED');
  });

  it('keeps activation fail-closed and atomically activates a paid synthetic plan exactly once', async () => {
    const database = testConnection.db;
    if (!database) throw new Error('Test database is unavailable');
    await migratePartnerActivation(database);
    await migratePartnerActivation(database);
    await seedRoles();
    const plan = await PlanModel.create({
      key: `synthetic-activation-${randomUUID()}`,
      name: 'Synthetic activation plan',
      tier: 'master_distributor',
      priceMinPaise: 1_000,
      priceMaxPaise: 1_000,
      idQuota: 2,
      gstRateBp: 0,
      features: {},
      active: true,
      needsReview: false,
    });
    const partnerId = new Types.ObjectId();
    const email = `activation-${randomUUID()}@example.test`;
    const partner = await PartnerModel.create({
      _id: partnerId,
      code: `PAR-${partnerId.toHexString().slice(-8).toUpperCase()}`,
      path: `/PAR-${partnerId.toHexString().slice(-8).toUpperCase()}/`,
      tier: 'master_distributor',
      planId: plan._id,
      status: 'pending_payment',
      needsReview: false,
      seatsReserved: 0,
      businessName: 'Synthetic activation business',
      legalType: 'synthetic',
      address: 'Synthetic local address',
      pin: '000000',
      state: 'Synthetic',
    });
    const application = await PartnerApplicationModel.create({
      applicantName: 'Synthetic Applicant',
      email,
      mobile: '0000000000',
      businessName: partner.businessName,
      city: 'Synthetic',
      state: 'Synthetic',
      pin: '000000',
      planId: plan._id,
      quotedPricePaise: 1_000,
      status: 'approved',
      emailVerifiedAt: new Date(),
      partnerId: partner._id,
    });
    const invoice = await InvoiceModel.create({
      kind: 'plan',
      partnerId: partner._id,
      subtotalPaise: 1_000,
      taxPaise: 0,
      cgstPaise: 0,
      sgstPaise: 0,
      igstPaise: 0,
      totalPaise: 1_000,
      status: 'paid',
    });
    const unpaidInvoice = await InvoiceModel.create({
      kind: 'plan',
      partnerId: partner._id,
      subtotalPaise: 1_000,
      taxPaise: 0,
      totalPaise: 1_000,
      status: 'issued',
    });
    const mismatchedInvoice = await InvoiceModel.create({
      kind: 'plan',
      partnerId: partner._id,
      subtotalPaise: 900,
      taxPaise: 0,
      totalPaise: 900,
      status: 'paid',
    });
    expect(application.planId?.toString()).toBe(plan._id.toString());
    const actor = createActor({ userId: new Types.ObjectId().toHexString(), kind: 'admin' });
    expect(await new MongooseActivationGate().enabled()).toBe(false);
    const disabled = new MongoosePartnerActivationRepository(undefined, {
      enabled: async () => false,
    });
    expect(await disabled.activatePaidInvoice(actor, String(invoice._id))).toEqual({
      kind: 'disabled',
    });
    expect((await PartnerModel.findById(partner._id).lean().exec())?.status).toBe(
      'pending_payment',
    );
    expect(await PartnerActivationModel.countDocuments({ invoiceId: invoice._id })).toBe(0);
    expect(await UserModel.countDocuments({ email })).toBe(0);
    expect(await database.collection('wallets').countDocuments({ partnerId: partner._id })).toBe(0);

    const enabledGate = { enabled: async () => true };
    const eligibilityOnly = new MongoosePartnerActivationRepository(undefined, enabledGate);
    expect(await eligibilityOnly.activatePaidInvoice(actor, String(unpaidInvoice._id))).toEqual({
      kind: 'ineligible',
    });
    expect(await eligibilityOnly.activatePaidInvoice(actor, String(mismatchedInvoice._id))).toEqual(
      { kind: 'ineligible' },
    );
    expect(await database.collection('wallets').countDocuments({ partnerId: partner._id })).toBe(0);

    const throwingLedger = {
      createWallet: async (
        ledgerActor: typeof actor,
        ledgerPartnerId: string,
        session: ClientSession,
      ) => {
        await new MongooseLedgerRepository().createWallet(ledgerActor, ledgerPartnerId, session);
        throw new Error('SYNTHETIC_ACTIVATION_FAILURE');
      },
    } as unknown as MongooseLedgerRepository;
    const failingTransaction = new MongoosePartnerActivationRepository(throwingLedger, {
      enabled: async () => true,
    });
    await expect(
      failingTransaction.activatePaidInvoice(actor, String(invoice._id)),
    ).rejects.toThrow('SYNTHETIC_ACTIVATION_FAILURE');
    expect((await PartnerModel.findById(partner._id).lean().exec())?.status).toBe(
      'pending_payment',
    );
    expect(await database.collection('wallets').countDocuments({ partnerId: partner._id })).toBe(0);

    const enabledForSyntheticTest = new MongoosePartnerActivationRepository(undefined, {
      enabled: async () => true,
    });
    const results = await Promise.all(
      Array.from({ length: 8 }, () =>
        enabledForSyntheticTest.activatePaidInvoice(actor, String(invoice._id)),
      ),
    );
    expect(results.filter(({ kind }) => kind === 'activated')).toHaveLength(1);
    expect(results.filter(({ kind }) => kind === 'replay')).toHaveLength(7);
    expect(await PartnerActivationModel.countDocuments({ invoiceId: invoice._id })).toBe(1);
    expect((await PartnerModel.findById(partner._id).lean().exec())?.status).toBe('active');
    const wallet = await database.collection('wallets').findOne({ partnerId: partner._id });
    expect(wallet).toMatchObject({ balancePaise: 0, heldPaise: 0, lastLedgerSequence: 0 });
    expect(
      await database.collection('ledger_entries').countDocuments({ walletId: wallet?._id }),
    ).toBe(0);
    expect(await PartnerSeatModel.countDocuments({ ownerPartnerId: partner._id })).toBe(2);
    expect(
      await PartnerSeatModel.countDocuments({ ownerPartnerId: partner._id, status: 'available' }),
    ).toBe(2);
    expect(await UserModel.countDocuments({ email })).toBe(1);
    expect(await PartnerUserModel.countDocuments({ partnerId: partner._id })).toBe(1);
    expect(await EmailOutboxModel.countDocuments({ to: email })).toBe(2);
    const outbox = await EmailOutboxModel.find({ to: email }).lean().exec();
    for (const message of outbox) {
      expect(message.data).toEqual({ loginUrl: 'https://local.example.test/partner/login' });
      expect(JSON.stringify(message.data)).not.toMatch(
        /Synthetic Applicant|0000000000|password|token/iu,
      );
    }
  });
});

async function createTestUser(
  kind: 'admin' | 'partner',
  suffix: string,
): Promise<{ id: string; email: string }> {
  const email = `${suffix}@example.test`;
  const user = await UserModel.create({
    email,
    passwordHash: await argon2.hash('test-password-1', { type: argon2.argon2id }),
    name: `Synthetic ${kind} ${suffix}`,
    kind,
    status: 'active',
  });
  return { id: String(user._id), email };
}
