import mongoose, { Types } from 'mongoose';
import { PartnerUserModel } from '../partners/models.js';
import { scopeToActor, createActor, type Actor } from '../identity/actor.js';
import { CustomerModel, OrderEventModel, OrderModel } from '../orders/models.js';
import { ServiceModel } from '../catalogue/models.js';
import { RecurrenceHandoffModel, RecurrenceSettingsModel, ReminderModel } from './models.js';
import {
  nextRecurrenceDueOn,
  recurrenceNoopCode,
  recurrenceRetryState,
  type RecurrenceCadence,
} from './recurrence.logic.js';

export type RecurrenceSettingsInput = Readonly<{
  recurring: boolean;
  cadence?: RecurrenceCadence;
  handoffMode: 'reminder' | 'draft_order';
  leadTimeDays: number;
  approved: boolean;
}>;

function actorFor(partnerId: Types.ObjectId, userId: Types.ObjectId): Actor {
  return createActor({ userId: String(userId), kind: 'partner' }, { partnerId: String(partnerId) });
}
function scoped(filter: Record<string, unknown>, actor: Actor) {
  return scopeToActor(filter, actor) as never;
}

export class MongooseRecurrenceRepository {
  async list() {
    const [services, settings] = await Promise.all([
      ServiceModel.find({ archivedAt: { $exists: false } })
        .select('_id key name active needsReview')
        .sort({ name: 1 })
        .lean()
        .exec(),
      RecurrenceSettingsModel.find({}).lean().exec(),
    ]);
    const byService = new Map(settings.map((item) => [String(item.serviceId), item]));
    return services.map((service) => {
      const item = byService.get(String(service._id));
      return {
        serviceId: String(service._id),
        key: service.key,
        name: service.name,
        serviceActive: service.active && !service.needsReview,
        recurring: item?.recurring ?? false,
        cadence: item?.cadence ?? null,
        anchorRule: item?.anchorRule ?? 'from_completion_date',
        handoffMode: item?.handoffMode ?? 'reminder',
        leadTimeDays: item?.leadTimeDays ?? 0,
        approved: item?.approved ?? false,
        approvedAt: item?.approvedAt ?? null,
      };
    });
  }

  async save(actor: Actor, serviceId: string, input: RecurrenceSettingsInput) {
    if (
      !Types.ObjectId.isValid(serviceId) ||
      actor.kind !== 'admin' ||
      !Types.ObjectId.isValid(actor.userId)
    )
      throw new Error('INVALID_RECURRENCE_SETTINGS');
    const service = await ServiceModel.findOne({
      _id: new Types.ObjectId(serviceId),
      archivedAt: { $exists: false },
    })
      .select('_id')
      .lean()
      .exec();
    if (!service) throw new Error('RECURRENCE_SERVICE_NOT_FOUND');
    if (input.approved && input.recurring && !input.cadence)
      throw new Error('RECURRENCE_CADENCE_REQUIRED');
    const update = {
      $set: {
        recurring: input.recurring,
        cadence: input.cadence,
        handoffMode: input.handoffMode,
        leadTimeDays: input.leadTimeDays,
        approved: input.approved,
        anchorRule: 'from_completion_date',
        updatedBy: new Types.ObjectId(actor.userId),
        ...(input.approved
          ? { approvedBy: new Types.ObjectId(actor.userId), approvedAt: new Date() }
          : {}),
      },
      ...(!input.approved ? { $unset: { approvedBy: 1, approvedAt: 1 } } : {}),
    };
    const row = await RecurrenceSettingsModel.findOneAndUpdate({ serviceId: service._id }, update, {
      upsert: true,
      returnDocument: 'after',
      runValidators: true,
      setDefaultsOnInsert: true,
    })
      .lean()
      .exec();
    if (!row) throw new Error('RECURRENCE_SETTINGS_SAVE_FAILED');
    return {
      serviceId: String(row.serviceId),
      recurring: row.recurring,
      cadence: row.cadence ?? null,
      handoffMode: row.handoffMode,
      leadTimeDays: row.leadTimeDays,
      approved: row.approved,
      approvedAt: row.approvedAt ?? null,
    };
  }

  /** Materializes a durable outbox row only for post-approval completions. */
  async enqueueCompletedOrders(limit = 100): Promise<number> {
    const settings = await RecurrenceSettingsModel.find({}).limit(100).lean().exec();
    let queued = 0;
    for (const item of settings) {
      if (recurrenceNoopCode(item) || !item.approvedAt) continue;
      const orders = await OrderModel.find({
        serviceId: item.serviceId,
        status: 'completed',
        completedAt: { $gte: item.approvedAt },
      })
        .select('_id partnerId serviceId customerId completedAt')
        .sort({ completedAt: 1, _id: 1 })
        .limit(limit)
        .lean()
        .exec();
      for (const order of orders) {
        const membership = await PartnerUserModel.findOne({
          partnerId: order.partnerId,
          role: 'owner',
        })
          .select('userId')
          .lean()
          .exec();
        if (!membership) continue;
        const actor = actorFor(order.partnerId, membership.userId);
        const customer = await CustomerModel.findOne(
          scoped({ _id: order.customerId, status: 'active' }, actor),
        )
          .select('_id')
          .lean()
          .exec();
        if (!customer) continue;
        try {
          await RecurrenceHandoffModel.create({
            sourceOrderId: order._id,
            partnerId: order.partnerId,
            serviceId: order.serviceId,
            customerId: order.customerId,
            state: 'pending',
            attempts: 0,
            nextAttemptAt: new Date(),
          });
          queued += 1;
        } catch (error) {
          if ((error as { code?: number }).code !== 11000) throw error;
        }
      }
    }
    return queued;
  }

  async processPending(now = new Date(), enabled = false, limit = 50): Promise<number> {
    if (!enabled) return 0;
    const due = await RecurrenceHandoffModel.find({
      state: 'pending',
      nextAttemptAt: { $lte: now },
    })
      .sort({ nextAttemptAt: 1, _id: 1 })
      .limit(limit)
      .lean()
      .exec();
    let completed = 0;
    for (const candidate of due) {
      const session = await mongoose.startSession();
      try {
        let didComplete = false;
        await session.withTransaction(async () => {
          const claimed = await RecurrenceHandoffModel.findOneAndUpdate(
            { _id: candidate._id, state: 'pending', nextAttemptAt: { $lte: now } },
            { $inc: { attempts: 1 } },
            { session, returnDocument: 'after' },
          )
            .lean()
            .exec();
          if (!claimed) return;
          const [membership, settings, service] = await Promise.all([
            PartnerUserModel.findOne({ partnerId: claimed.partnerId, role: 'owner' })
              .select('userId')
              .session(session)
              .lean()
              .exec(),
            RecurrenceSettingsModel.findOne({
              serviceId: claimed.serviceId,
              recurring: true,
              approved: true,
            })
              .session(session)
              .lean()
              .exec(),
            ServiceModel.findOne({
              _id: claimed.serviceId,
              active: true,
              needsReview: false,
              archivedAt: { $exists: false },
            })
              .select('_id')
              .session(session)
              .lean()
              .exec(),
          ]);
          if (!membership || !settings?.cadence || !settings.approvedAt)
            throw new Error('RECURRENCE_CONFIGURATION_UNAVAILABLE');
          if (!service) throw new Error('RECURRENCE_SERVICE_UNAVAILABLE');
          const actor = actorFor(claimed.partnerId, membership.userId);
          const order = await OrderModel.findOne(
            scoped(
              {
                _id: claimed.sourceOrderId,
                status: 'completed',
                serviceId: claimed.serviceId,
                customerId: claimed.customerId,
                completedAt: { $gte: settings.approvedAt },
              },
              actor,
            ),
          )
            .session(session)
            .lean()
            .exec();
          const customer = await CustomerModel.findOne(
            scoped({ _id: claimed.customerId, status: 'active' }, actor),
          )
            .select('_id')
            .session(session)
            .lean()
            .exec();
          if (!order || !customer || !order.completedAt)
            throw new Error('RECURRENCE_SOURCE_UNAVAILABLE');
          const dueOn = nextRecurrenceDueOn(
            order.completedAt,
            settings.cadence,
            settings.leadTimeDays,
          );
          let resultId: Types.ObjectId;
          if (settings.handoffMode === 'reminder') {
            const [reminder] = await ReminderModel.create(
              [
                {
                  partnerId: claimed.partnerId,
                  customerId: claimed.customerId,
                  kind: 'recurring_service',
                  dueOn,
                  message: 'A recurring service is due.',
                  sourceOrderId: claimed.sourceOrderId,
                },
              ],
              { session },
            );
            resultId = reminder!._id;
          } else {
            const [draft] = await OrderModel.create(
              [
                {
                  number: `DRAFT-REC-${String(claimed.sourceOrderId)}`,
                  partnerId: claimed.partnerId,
                  customerId: claimed.customerId,
                  serviceId: claimed.serviceId,
                  formVersion: order.formVersion,
                  formData: {},
                  status: 'draft',
                  pricePaise: 0,
                  gstPaise: 0,
                  customerFeePaise: 0,
                  documents: [],
                  slaPausedTotalSubmittedSec: 0,
                  recurrenceSourceOrderId: claimed.sourceOrderId,
                },
              ],
              { session },
            );
            resultId = draft!._id;
          }
          await OrderEventModel.create(
            [
              {
                orderId: claimed.sourceOrderId,
                partnerId: claimed.partnerId,
                actorId: membership.userId,
                actorKind: 'system',
                eventType: 'order_recurring_handoff_created',
                fromStatus: 'completed',
                toStatus: 'completed',
                details: { mode: settings.handoffMode },
              },
            ],
            { session },
          );
          await RecurrenceHandoffModel.updateOne(
            { _id: claimed._id, state: 'pending' },
            { $set: { state: 'completed', resultId }, $unset: { lastErrorCode: 1 } },
            { session },
          ).exec();
          didComplete = true;
        });
        if (didComplete) completed += 1;
      } catch {
        const attempt = candidate.attempts + 1;
        await RecurrenceHandoffModel.updateOne(
          { _id: candidate._id, state: 'pending' },
          {
            $set: {
              state: recurrenceRetryState(attempt),
              lastErrorCode: 'RECURRENCE_HANDOFF_FAILED',
              nextAttemptAt: new Date(now.getTime() + Math.min(60, 2 ** attempt) * 60_000),
            },
            $inc: { attempts: 1 },
          },
        ).exec();
      } finally {
        await session.endSession();
      }
    }
    return completed;
  }
}
