import pino from 'pino';
import mongoose from 'mongoose';
import { loadConfig } from './config.js';
import { deliverPendingEmail } from './modules/notifications/email-worker.js';
import { queueKycExpiryReminders } from './modules/notifications/kyc-expiry-worker.js';
import { createActor } from './modules/identity/actor.js';
import { Types } from 'mongoose';
import { MongoosePartnerActivationRepository } from './modules/partners/activation.repository.js';
import { MongooseWalletReconciliationRepository } from './modules/wallet/reconciliation.repository.js';
import { dispatchCustomerReminders } from './modules/crm/reminders.repository.js';
import { MongooseRecurrenceRepository } from './modules/crm/recurrence.repository.js';

const logger = pino({ level: process.env.LOG_LEVEL ?? 'info' });
const config = loadConfig();

async function start(): Promise<void> {
  await mongoose.connect(config.DATABASE_URL);
  logger.info({ event: 'worker_started' });
  const queueExpiryReminders = () => {
    void queueKycExpiryReminders()
      .then((queued) => {
        if (queued) logger.info({ event: 'kyc_expiry_reminders_queued', count: queued });
      })
      .catch((error: unknown) =>
        logger.error({
          event: 'kyc_expiry_reminder_error',
          error: error instanceof Error ? error.name : 'UnknownError',
        }),
      );
  };
  const activationRepository = new MongoosePartnerActivationRepository();
  const processActivations = () => {
    void activationRepository
      .processPaidPlanInvoices(
        createActor({ userId: new Types.ObjectId().toHexString(), kind: 'admin' }),
      )
      .then((activated) => {
        if (activated) logger.info({ event: 'paid_plan_activations_processed', count: activated });
      })
      .catch((error: unknown) =>
        logger.error({
          event: 'partner_activation_error',
          error: error instanceof Error ? error.name : 'UnknownError',
        }),
      );
  };
  const reconciliationRepository = new MongooseWalletReconciliationRepository();
  const reconcileWallets = () => {
    void reconciliationRepository
      .run(createActor({ userId: new Types.ObjectId().toHexString(), kind: 'admin' }))
      .then((result) => {
        if (result.mismatches) logger.error({ event: 'wallet_reconciliation_mismatch', ...result });
        else logger.info({ event: 'wallet_reconciliation_complete', ...result });
      })
      .catch((error: unknown) =>
        logger.error({
          event: 'wallet_reconciliation_error',
          error: error instanceof Error ? error.name : 'UnknownError',
        }),
      );
  };
  const deliverCustomerReminders = () => {
    void dispatchCustomerReminders(new Date(), config.CRM_CUSTOMER_REMINDER_EMAIL_ENABLED)
      .then((sent) => {
        if (sent) logger.info({ event: 'crm_reminders_dispatched', count: sent });
      })
      .catch((error: unknown) =>
        logger.error({
          event: 'crm_reminder_dispatch_error',
          error: error instanceof Error ? error.name : 'UnknownError',
        }),
      );
  };
  const recurrenceRepository = new MongooseRecurrenceRepository();
  const processRecurrence = () => {
    if (!config.CRM_RECURRING_SERVICES_ENABLED) {
      logger.debug({ event: 'crm_recurrence_noop', code: 'RECURRENCE_FEATURE_DISABLED' });
      return;
    }
    void recurrenceRepository
      .enqueueCompletedOrders()
      .then(async (queued) => {
        const processed = await recurrenceRepository.processPending(new Date(), true);
        if (queued || processed)
          logger.info({ event: 'crm_recurrence_handoffs_processed', queued, processed });
        else
          logger.debug({
            event: 'crm_recurrence_noop',
            code: 'RECURRENCE_NO_ELIGIBLE_COMPLETIONS',
          });
      })
      .catch((error: unknown) =>
        logger.error({
          event: 'crm_recurrence_handoff_error',
          error: error instanceof Error ? error.name : 'UnknownError',
        }),
      );
  };
  queueExpiryReminders();
  processActivations();
  reconcileWallets();
  deliverCustomerReminders();
  processRecurrence();
  const reminderPoll = setInterval(queueExpiryReminders, 60 * 60_000);
  const activationPoll = setInterval(processActivations, 60_000);
  const reconciliationPoll = setInterval(reconcileWallets, 24 * 60 * 60_000);
  const crmReminderPoll = setInterval(deliverCustomerReminders, 5 * 60_000);
  const crmRecurrencePoll = setInterval(processRecurrence, 60_000);
  const poll = setInterval(() => {
    void deliverPendingEmail(config.SMTP_URL, config.MAIL_FROM)
      .then((worked) => {
        if (worked) logger.info({ event: 'email_delivery_processed' });
      })
      .catch((error: unknown) =>
        logger.error({
          event: 'email_worker_error',
          error: error instanceof Error ? error.name : 'UnknownError',
        }),
      );
  }, 1_000);

  for (const signal of ['SIGINT', 'SIGTERM'] as const) {
    process.on(signal, () => {
      clearInterval(poll);
      clearInterval(reminderPoll);
      clearInterval(activationPoll);
      clearInterval(reconciliationPoll);
      clearInterval(crmReminderPoll);
      clearInterval(crmRecurrencePoll);
      logger.info({ event: 'worker_stopped', signal });
      void mongoose.disconnect().finally(() => process.exit(0));
    });
  }
}

start().catch((error: unknown) => {
  logger.error({
    event: 'worker_start_failed',
    error: error instanceof Error ? error.name : 'UnknownError',
  });
  process.exitCode = 1;
});
