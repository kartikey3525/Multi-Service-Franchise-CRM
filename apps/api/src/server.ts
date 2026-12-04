import { createNotificationCentreRouter } from './modules/notifications/centre.routes.js';
import { createTicketsRouter } from './modules/support/tickets.routes.js';
import { TicketsRepository } from './modules/support/tickets.repository.js';
import { createApp } from './app.js';
import { loadConfig } from './config.js';
import { createClient } from 'redis';
import mongoose from 'mongoose';
import {
  createAuthRouter,
  createAuthenticationProtection,
  createCsrfProtection,
} from './modules/identity/auth.js';
import { MongooseLoginUserRepository } from './modules/identity/user.repository.js';
import { MongoEmailOutbox, PasswordResetService } from './modules/notifications/email.service.js';
import { MongooseActorRepository } from './modules/identity/actor.repository.js';
import { MongoosePermissionResolver } from './modules/identity/role.repository.js';
import { MongooseAuditRepository } from './modules/audit/audit.repository.js';
import { createAuditRouter } from './modules/audit/audit.routes.js';
import { createAdminIdentityRouter } from './modules/identity/admin.routes.js';
import { createPartnerProfileRouter } from './modules/identity/partner-profile.routes.js';
import { MongoosePartnerProfileRepository } from './modules/identity/user.repository.js';
import { seedBootstrapAdmin } from './modules/identity/bootstrap.repository.js';
import { seedRoles } from './modules/identity/role.repository.js';
import { createPublicApplicationRouter } from './modules/partners/application.routes.js';
import { PartnerApplicationService } from './modules/partners/application.repository.js';
import { S3UploadSigner } from './modules/files/s3-upload-signer.js';
import { MongoosePartnerApplicationRepository } from './modules/partners/application.repository.js';
import { MongooseAdminApplicationsRepository } from './modules/partners/admin-applications.repository.js';
import { AdminApplicationsService } from './modules/partners/admin-applications.service.js';
import { createAdminApplicationsRouter } from './modules/partners/admin-applications.routes.js';
import { createPartnerHierarchyRouter } from './modules/partners/hierarchy.routes.js';
import { createPartnerInvitationsRouter } from './modules/partners/invitations.routes.js';
import {
  MongoosePartnerInvitationsRepository,
  MongoosePartnerIdQuotaRepository,
} from './modules/partners/invitations.repository.js';
import { PartnerInvitationsService } from './modules/partners/invitations.service.js';
import { PartnerKycService } from './modules/partners/kyc.repository.js';
import { createPartnerKycRouter } from './modules/partners/kyc.routes.js';
import { createAdminPartnersRouter } from './modules/partners/admin-partners.routes.js';
import { PartnerSensitiveDataRepository } from './modules/partners/sensitive-data.repository.js';
import { createPartnerSensitiveDataRouter } from './modules/partners/sensitive-data.routes.js';
import { createPlansRouter } from './modules/billing/plans.routes.js';
import { createPartnerInvoicesRouter } from './modules/billing/partner-invoices.routes.js';
import { createAdminInvoicesRouter } from './modules/billing/admin-invoices.routes.js';
import { createAdminCommissionsRouter } from './modules/commissions/admin.routes.js';
import { MongooseCommissionEngineRepository } from './modules/commissions/engine.repository.js';
import { createPartnerCommissionsRouter } from './modules/commissions/partner.routes.js';
import { MongoosePartnerCommissionRepository } from './modules/commissions/partner.repository.js';
import { createAdminPayoutSettingsRouter } from './modules/commissions/payout-settings.routes.js';
import { MongoosePayoutRepository } from './modules/commissions/payout.repository.js';
import { createPartnerPayoutRouter } from './modules/commissions/payout.routes.js';
import { createAdminPayoutBatchRouter } from './modules/commissions/payout-batch.routes.js';
import { MongoosePayoutBatchRepository } from './modules/commissions/payout-batch.repository.js';
import { createPartnerTopupRouter } from './modules/wallet/topup.routes.js';
import { MongooseTopupRepository } from './modules/wallet/topup.repository.js';
import { PartnerTopupService } from './modules/wallet/topup.service.js';
import { createAdminTopupRouter } from './modules/wallet/admin-topup.routes.js';
import { AdminTopupReviewService } from './modules/wallet/topup-review.service.js';
import { createAdminWalletAdjustmentRouter } from './modules/wallet/admin-adjustment.routes.js';
import { AdminWalletAdjustmentService } from './modules/wallet/adjustment.service.js';
import { createPartnerWalletStatementRouter } from './modules/wallet/statement.routes.js';
import { PartnerWalletStatementService } from './modules/wallet/statement.service.js';
import { createAdminWalletLedgerRouter } from './modules/wallet/admin-ledger.routes.js';
import { MongooseLedgerRepository } from './modules/wallet/ledger.repository.js';
import { createAdminCatalogueRouter } from './modules/catalogue/admin.routes.js';
import { createAdminServiceFormsRouter } from './modules/catalogue/forms.routes.js';
import { createPartnerCustomersRouter } from './modules/orders/customers.routes.js';
import { createPartnerLeadsRouter } from './modules/crm/leads.routes.js';
import { createPartnerRemindersRouter } from './modules/crm/reminders.routes.js';
import { createPartnerCrmDashboardRouter } from './modules/crm/dashboard.routes.js';
import { createAdminRecurrenceRouter } from './modules/crm/recurrence.routes.js';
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
import { createOrderNotificationsRouter } from './modules/notifications/order-notifications.routes.js';
import { MongooseOrderNotificationRepository } from './modules/notifications/order-notifications.js';

const config = loadConfig();
const redis = createClient({ url: config.REDIS_URL });
redis.on('error', (error: unknown) => {
  console.error(
    JSON.stringify({
      event: 'redis_error',
      error: error instanceof Error ? error.name : 'UnknownError',
    }),
  );
});

async function start(): Promise<void> {
  await mongoose.connect(config.DATABASE_URL);
  if (!config.ADMIN_BOOTSTRAP_EMAIL || !config.ADMIN_BOOTSTRAP_PASSWORD) {
    throw new Error('ADMIN_BOOTSTRAP_EMAIL and ADMIN_BOOTSTRAP_PASSWORD are required at startup');
  }
  await seedRoles();
  await seedBootstrapAdmin(config.ADMIN_BOOTSTRAP_EMAIL, config.ADMIN_BOOTSTRAP_PASSWORD);
  if (!config.AUDIT_DATABASE_URL) throw new Error('AUDIT_DATABASE_URL is required');
  const auditConnection = await mongoose.createConnection(config.AUDIT_DATABASE_URL).asPromise();
  await redis.connect();
  const permissionResolver = new MongoosePermissionResolver();
  const auditRepository = new MongooseAuditRepository(auditConnection);
  const tickets = new TicketsRepository(
    permissionResolver,
    new S3UploadSigner({
      endpoint: config.S3_ENDPOINT,
      internalEndpoint: config.S3_INTERNAL_ENDPOINT,
      accessKey: config.S3_ACCESS_KEY,
      secretKey: config.S3_SECRET_KEY,
      region: config.S3_REGION,
      bucket: config.S3_BUCKET_KYC,
    }),
    config.SUPPORT_TICKETS_ENABLED,
    config.SUPPORT_EMAIL_ENABLED,
  );
  const orderNotifications = new MongooseOrderNotificationRepository(
    config.ORDER_EMAIL_NOTIFICATIONS_ENABLED,
  );
  const authRouter = createAuthRouter(
    new MongooseLoginUserRepository(),
    redis,
    config,
    new PasswordResetService(new MongoEmailOutbox(), config.APP_BASE_URL),
    permissionResolver,
  );
  const app = createApp(
    authRouter,
    createCsrfProtection(redis),
    createAuthenticationProtection(redis, new MongooseActorRepository()),
    [
      createAuditRouter(auditRepository, permissionResolver),
      createAdminCatalogueRouter(permissionResolver, auditRepository),
      createAdminServiceFormsRouter(permissionResolver, auditRepository),
      createPartnerCustomersRouter(
        permissionResolver,
        auditRepository,
        config.FIELD_ENCRYPTION_KEY,
      ),
      createPartnerLeadsRouter(permissionResolver, auditRepository),
      createPartnerRemindersRouter(permissionResolver, auditRepository),
      createPartnerCrmDashboardRouter(permissionResolver),
      createAdminRecurrenceRouter(permissionResolver, auditRepository),
      createPartnerOrderDraftsRouter(
        permissionResolver,
        auditRepository,
        new MongooseOrderDraftRepository(
          new S3UploadSigner({
            endpoint: config.S3_ENDPOINT,
            internalEndpoint: config.S3_INTERNAL_ENDPOINT,
            accessKey: config.S3_ACCESS_KEY,
            secretKey: config.S3_SECRET_KEY,
            region: config.S3_REGION,
            bucket: config.S3_BUCKET_KYC,
          }),
        ),
        new MongooseOrderSubmissionRepository(
          config.ORDER_SUBMISSION_ENABLED,
          undefined,
          undefined,
          orderNotifications,
        ),
      ),
      createAdminOrderQueueRouter(
        permissionResolver,
        auditRepository,
        new MongooseOrderQueueRepository(config.ORDER_ASSIGNMENT_ENABLED, orderNotifications),
      ),
      createOrderProcessingRouter(
        permissionResolver,
        auditRepository,
        new MongooseOrderProcessingRepository(
          config.ORDER_PROCESSING_ENABLED,
          undefined,
          new S3UploadSigner({
            endpoint: config.S3_ENDPOINT,
            internalEndpoint: config.S3_INTERNAL_ENDPOINT,
            accessKey: config.S3_ACCESS_KEY,
            secretKey: config.S3_SECRET_KEY,
            region: config.S3_REGION,
            bucket: config.S3_BUCKET_KYC,
          }),
          undefined,
          undefined,
          config.ORDER_INVOICES_ENABLED,
          config.ORDER_REFUNDS_ENABLED,
          undefined,
          orderNotifications,
          new MongooseCommissionEngineRepository(config.COMMISSIONS_ENABLED),
        ),
      ),
      createTicketsRouter(permissionResolver, tickets, auditRepository),
      createNotificationCentreRouter(permissionResolver, tickets),
      createOrderDetailsRouter(
        permissionResolver,
        new MongooseOrderDetailsRepository(
          new S3UploadSigner({
            endpoint: config.S3_ENDPOINT,
            internalEndpoint: config.S3_INTERNAL_ENDPOINT,
            accessKey: config.S3_ACCESS_KEY,
            secretKey: config.S3_SECRET_KEY,
            region: config.S3_REGION,
            bucket: config.S3_BUCKET_KYC,
          }),
          config.ORDER_PROCESSING_ENABLED,
        ),
      ),
      createCustomerStatusLinksRouter(
        permissionResolver,
        auditRepository,
        new MongooseCustomerStatusLinksRepository(
          config.CUSTOMER_STATUS_LINKS_ENABLED,
          config.CUSTOMER_STATUS_LINK_TTL_SECONDS,
          new S3UploadSigner({
            endpoint: config.S3_ENDPOINT,
            internalEndpoint: config.S3_INTERNAL_ENDPOINT,
            accessKey: config.S3_ACCESS_KEY,
            secretKey: config.S3_SECRET_KEY,
            region: config.S3_REGION,
            bucket: config.S3_BUCKET_KYC,
          }),
        ),
        config.APP_BASE_URL,
      ),
      createOrderNotificationsRouter(permissionResolver, auditRepository, orderNotifications),
      createPlansRouter(permissionResolver, auditRepository),
      createAdminCommissionsRouter(permissionResolver, auditRepository),
      createAdminPayoutSettingsRouter(permissionResolver, auditRepository),
      createPartnerPayoutRouter(
        permissionResolver,
        auditRepository,
        new MongoosePayoutRepository(config.PAYOUT_REQUESTS_ENABLED, config.COMMISSIONS_ENABLED),
      ),
      createAdminPayoutBatchRouter(
        permissionResolver,
        auditRepository,
        new MongoosePayoutBatchRepository(
          config.PAYOUT_BATCHES_ENABLED,
          config.COMMISSIONS_ENABLED,
          config.FIELD_ENCRYPTION_KEY,
        ),
      ),
      createPartnerCommissionsRouter(
        permissionResolver,
        new MongoosePartnerCommissionRepository(config.COMMISSIONS_ENABLED),
      ),
      createAdminIdentityRouter(permissionResolver, auditRepository),
      createPartnerProfileRouter(new MongoosePartnerProfileRepository(), auditRepository),
      createPartnerKycRouter(
        new PartnerKycService(
          new S3UploadSigner({
            endpoint: config.S3_ENDPOINT,
            internalEndpoint: config.S3_INTERNAL_ENDPOINT,
            accessKey: config.S3_ACCESS_KEY,
            secretKey: config.S3_SECRET_KEY,
            region: config.S3_REGION,
            bucket: config.S3_BUCKET_KYC,
          }),
        ),
      ),
      createAdminPartnersRouter(permissionResolver, auditRepository),
      createPartnerSensitiveDataRouter(
        new PartnerSensitiveDataRepository(config.FIELD_ENCRYPTION_KEY),
        auditRepository,
      ),
      createPublicApplicationRouter(
        new PartnerApplicationService(
          new MongoosePartnerApplicationRepository(),
          new MongoEmailOutbox(),
          new S3UploadSigner({
            endpoint: config.S3_ENDPOINT,
            internalEndpoint: config.S3_INTERNAL_ENDPOINT,
            accessKey: config.S3_ACCESS_KEY,
            secretKey: config.S3_SECRET_KEY,
            region: config.S3_REGION,
            bucket: config.S3_BUCKET_KYC,
          }),
          config.APP_BASE_URL,
        ),
      ),
      createAdminApplicationsRouter(
        new AdminApplicationsService(
          new MongooseAdminApplicationsRepository(),
          auditRepository,
          new MongoEmailOutbox(),
          new S3UploadSigner({
            endpoint: config.S3_ENDPOINT,
            internalEndpoint: config.S3_INTERNAL_ENDPOINT,
            accessKey: config.S3_ACCESS_KEY,
            secretKey: config.S3_SECRET_KEY,
            region: config.S3_REGION,
            bucket: config.S3_BUCKET_KYC,
          }),
        ),
        permissionResolver,
      ),
      createPartnerHierarchyRouter(permissionResolver),
      createPartnerInvoicesRouter(permissionResolver),
      createAdminInvoicesRouter(permissionResolver, auditRepository),
      createPartnerTopupRouter(
        new PartnerTopupService(
          new MongooseTopupRepository(),
          new S3UploadSigner({
            endpoint: config.S3_ENDPOINT,
            internalEndpoint: config.S3_INTERNAL_ENDPOINT,
            accessKey: config.S3_ACCESS_KEY,
            secretKey: config.S3_SECRET_KEY,
            region: config.S3_REGION,
            bucket: config.S3_BUCKET_KYC,
          }),
        ),
        permissionResolver,
      ),
      createPartnerWalletStatementRouter(new PartnerWalletStatementService(), permissionResolver),
      createAdminWalletLedgerRouter(new MongooseLedgerRepository(), permissionResolver),
      createAdminTopupRouter(
        new AdminTopupReviewService(
          new S3UploadSigner({
            endpoint: config.S3_ENDPOINT,
            internalEndpoint: config.S3_INTERNAL_ENDPOINT,
            accessKey: config.S3_ACCESS_KEY,
            secretKey: config.S3_SECRET_KEY,
            region: config.S3_REGION,
            bucket: config.S3_BUCKET_KYC,
          }),
          undefined,
          undefined,
          auditRepository,
          `${config.APP_BASE_URL}/partner/wallet`,
        ),
        permissionResolver,
      ),
      createAdminWalletAdjustmentRouter(
        new AdminWalletAdjustmentService(undefined, undefined, auditRepository),
        permissionResolver,
      ),
      createPartnerInvitationsRouter(
        new PartnerInvitationsService(
          new MongoosePartnerInvitationsRepository(
            new MongoosePartnerIdQuotaRepository(),
            new MongoEmailOutbox(),
            config.APP_BASE_URL,
          ),
          auditRepository,
        ),
        permissionResolver,
      ),
    ],
  );
  const server = app.listen(config.PORT, '0.0.0.0', () => {
    console.info(
      JSON.stringify({ event: 'api_started', port: config.PORT, environment: config.NODE_ENV }),
    );
  });

  for (const signal of ['SIGINT', 'SIGTERM'] as const) {
    process.on(signal, () => {
      server.close(() => {
        void Promise.all([mongoose.disconnect(), auditConnection.close(), redis.quit()]).finally(
          () => process.exit(0),
        );
      });
    });
  }
}

start().catch((error: unknown) => {
  console.error(
    JSON.stringify({
      event: 'api_start_failed',
      error: error instanceof Error ? error.name : 'UnknownError',
    }),
  );
  process.exitCode = 1;
});
