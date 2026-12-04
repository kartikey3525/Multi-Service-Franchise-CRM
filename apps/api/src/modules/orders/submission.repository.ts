import { createHash, randomUUID } from 'node:crypto';
import mongoose, { Types } from 'mongoose';
import { CustomerModel, OrderEventModel, OrderModel } from './models.js';
import { MongooseOrderNotificationRepository } from '../notifications/order-notifications.js';
import { PartnerModel } from '../partners/models.js';
import { PlanModel } from '../billing/models.js';
import { ServiceCategoryModel, ServiceFormModel, ServiceModel } from '../catalogue/models.js';
import { WalletModel } from '../wallet/models.js';
import { MongooseLedgerRepository } from '../wallet/ledger.repository.js';
import { scopeToActor, type Actor } from '../identity/actor.js';
import {
  approvedServiceTerms,
  orderSubmissionGateError,
  recomputeOrderAmounts,
  submissionValidation,
  type ApprovedOrderTerms,
} from './submission-gate.js';

const hash = (value: string) => createHash('sha256').update(value).digest('hex');
const filter = (query: Record<string, unknown>, actor: Actor) => scopeToActor(query, actor);

export type SubmitResult = Readonly<{
  kind: 'submitted' | 'replay' | 'closed' | 'ineligible' | 'invalid' | 'insufficient';
  code?: string;
  order?: Record<string, unknown>;
}>;

export class MongooseOrderSubmissionRepository {
  constructor(
    private readonly enabled: boolean,
    private readonly ledger = new MongooseLedgerRepository(),
    private readonly failBeforeCommit: () => void = () => undefined,
    private readonly notifications = new MongooseOrderNotificationRepository(),
  ) {}

  async submit(actor: Actor, draftKey: string, idempotencyKey: string): Promise<SubmitResult> {
    if (actor.kind !== 'partner' || !actor.partnerId || !Types.ObjectId.isValid(actor.partnerId))
      return { kind: 'ineligible', code: 'PARTNER_REQUIRED' };
    if (
      !Types.ObjectId.isValid(actor.userId) ||
      idempotencyKey.length < 16 ||
      idempotencyKey.length > 200
    )
      return { kind: 'invalid', code: 'INVALID_SUBMISSION' };
    const partnerId = new Types.ObjectId(actor.partnerId);
    const keyHash = hash(idempotencyKey);
    const existing = await OrderModel.findOne(
      filter({ partnerId, submissionIdempotencyHash: keyHash }, actor),
    )
      .lean()
      .exec();
    if (existing) return { kind: 'replay', order: safeOrder(existing) };

    const session = await mongoose.startSession();
    let result: SubmitResult = { kind: 'ineligible', code: 'ORDER_NOT_ELIGIBLE' };
    try {
      await session.withTransaction(async () => {
        const db = mongoose.connection.db;
        const setting = await db
          ?.collection('settings')
          .findOne({ key: 'oa03_service_terms' }, { session });
        const terms = setting as unknown as ApprovedOrderTerms | null;
        const gateError = orderSubmissionGateError(this.enabled, terms);
        if (gateError) {
          result = { kind: 'closed', code: gateError };
          return;
        }
        const replay = await OrderModel.findOne(
          filter({ partnerId, submissionIdempotencyHash: keyHash }, actor),
        )
          .session(session)
          .lean()
          .exec();
        if (replay) {
          result = { kind: 'replay', order: safeOrder(replay) };
          return;
        }
        const draft = await OrderModel.findOne(
          filter({ clientDraftKey: draftKey, status: 'draft' }, actor),
        )
          .select('+documents.fileKey')
          .session(session)
          .lean()
          .exec();
        if (!draft) return;
        const partner = await PartnerModel.findOne({
          _id: partnerId,
          status: 'active',
          needsReview: false,
        })
          .session(session)
          .lean()
          .exec();
        if (!partner?.planId) return;
        const plan = await PlanModel.findOne({
          _id: partner.planId,
          active: true,
          needsReview: false,
          archivedAt: { $exists: false },
        })
          .session(session)
          .lean()
          .exec();
        const service = await ServiceModel.findOne({
          _id: draft.serviceId,
          active: true,
          needsReview: false,
          archivedAt: { $exists: false },
          allowedPlanIds: partner.planId,
        })
          .session(session)
          .lean()
          .exec();
        const customer = await CustomerModel.findOne(
          filter({ _id: draft.customerId, status: 'active' }, actor),
        )
          .session(session)
          .lean()
          .exec();
        if (!plan || !service || !customer) return;
        const category = await ServiceCategoryModel.findOne({
          _id: service.categoryId,
          active: true,
        })
          .session(session)
          .lean()
          .exec();
        const form = await ServiceFormModel.findOne({
          serviceId: service._id,
          version: draft.formVersion,
          published: true,
        })
          .session(session)
          .lean()
          .exec();
        const approved = approvedServiceTerms(terms!, String(service._id));
        if (!category || !form || !approved) return;
        const amounts = recomputeOrderAmounts(
          approved.pricePaise,
          approved.gstRateBp,
          approved.taxTreatment,
        );
        if (!amounts) return;
        const validation = submissionValidation(
          form.schema,
          draft.formData,
          approved.requiredDocuments,
          draft.documents,
        );
        if (!validation.valid || amounts.totalPaise <= 0) {
          result = { kind: 'invalid', code: 'ORDER_INVALID' };
          return;
        }
        const wallet = await WalletModel.findOne(filter({ partnerId }, actor))
          .session(session)
          .lean()
          .exec();
        if (!wallet) return;
        const totalPaise = amounts.totalPaise + (draft.customerFeePaise ?? 0);
        if (wallet.balancePaise - wallet.heldPaise < totalPaise) {
          result = { kind: 'insufficient', code: 'WALLET_INSUFFICIENT' };
          return;
        }
        const number = `ORD-${new Date().getUTCFullYear()}-${randomUUID()}`;
        const submittedAt = new Date();
        const updated = await OrderModel.findOneAndUpdate(
          filter({ _id: draft._id, status: 'draft' }, actor),
          {
            $set: {
              number,
              status: 'submitted',
              submittedAt,
              slaDueAt: new Date(submittedAt.getTime() + approved.turnaroundHours * 60 * 60 * 1000),
              pricePaise: amounts.pricePaise,
              gstPaise: amounts.gstPaise,
              termsVersion: approved.termsVersion,
              submissionIdempotencyHash: keyHash,
            },
          },
          { session, returnDocument: 'after', runValidators: true },
        )
          .lean()
          .exec();
        if (!updated) throw new Error('ORDER_WRITE_CONFLICT');
        const hold = await this.ledger.post(
          actor,
          {
            walletId: String(wallet._id),
            type: 'hold',
            amountPaise: 0,
            heldDeltaPaise: totalPaise,
            referenceType: 'order',
            referenceId: String(updated._id),
            idempotencyKey: `order-submit:${keyHash}`,
            memo: 'Order submission hold',
          },
          session,
        );
        await OrderModel.updateOne(
          filter({ _id: updated._id }, actor),
          { $set: { holdEntryId: hold.entry._id } },
          { session },
        ).exec();
        const [orderEvent] = await OrderEventModel.create(
          [
            {
              orderId: updated._id,
              partnerId,
              actorId: new Types.ObjectId(actor.userId),
              actorKind: 'partner',
              eventType: 'submitted',
              fromStatus: 'draft',
              toStatus: 'submitted',
              details: { termsVersion: approved.termsVersion },
            },
          ],
          { session },
        );
        await this.notifications.record(orderEvent!._id, session);
        this.failBeforeCommit();
        result = { kind: 'submitted', order: safeOrder(updated) };
      });
      return result;
    } catch (error) {
      if ((error as { message?: string }).message === 'INSUFFICIENT_AVAILABLE_BALANCE')
        return { kind: 'insufficient', code: 'WALLET_INSUFFICIENT' };
      if ((error as { code?: number }).code === 11000) {
        const raced = await OrderModel.findOne(
          filter({ partnerId, submissionIdempotencyHash: keyHash }, actor),
        )
          .lean()
          .exec();
        if (raced) return { kind: 'replay', order: safeOrder(raced) };
      }
      throw error;
    } finally {
      await session.endSession();
    }
  }
}

function safeOrder(order: Record<string, unknown>) {
  const safe = { ...order };
  delete safe.formData;
  const documents = safe.documents;
  delete safe.documents;
  return {
    ...safe,
    documents: Array.isArray(documents)
      ? documents.map((doc) => {
          const metadata = { ...(doc as Record<string, unknown>) };
          delete metadata.fileKey;
          return metadata;
        })
      : [],
  };
}
