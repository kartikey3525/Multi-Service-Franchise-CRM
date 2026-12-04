import mongoose, { Types } from 'mongoose';
import { buildPayoutCsv, calculatePayoutItem } from './payout-batch.logic.js';
import { PayoutBatchModel, PayoutItemModel, PayoutRequestModel } from './models.js';
import { PartnerModel, PartnerUserModel } from '../partners/models.js';
import { UserModel, RoleModel, UserRoleModel } from '../identity/models.js';
import { LedgerEntryModel, WalletModel } from '../wallet/models.js';
import { MongooseLedgerRepository } from '../wallet/ledger.repository.js';
import { EmailOutboxModel } from '../notifications/models.js';
import type { Actor } from '../identity/actor.js';
import { decryptField } from '../identity/field-encryption.js';

type BatchResult =
  | Readonly<{ kind: 'closed' | 'forbidden' | 'not_found' | 'invalid' | 'conflict' }>
  | Readonly<{ kind: 'ok'; items: readonly Record<string, unknown>[] }>
  | Readonly<{ kind: 'created'; batch: Record<string, unknown> }>
  | Readonly<{ kind: 'csv'; batchId: string; csv: string }>
  | Readonly<{ kind: 'paid' | 'replay'; batchId: string }>;

function validApproval(value: Record<string, unknown> | null, asOf: Date) {
  return Boolean(
    value?.approved === true &&
    value.needsReview === false &&
    Types.ObjectId.isValid(String(value.approvedBy ?? '')) &&
    value.approvedAt instanceof Date &&
    value.approvedAt.getTime() <= asOf.getTime(),
  );
}

export class MongoosePayoutBatchRepository {
  constructor(
    private readonly enabled = false,
    private readonly commissionsEnabled = false,
    private readonly encryptionKey = '',
    private readonly ledger = new MongooseLedgerRepository(),
  ) {}

  async candidates(actor: Actor): Promise<BatchResult> {
    if (!this.enabled || !this.commissionsEnabled) return { kind: 'closed' };
    if (!(await this.financeGate(actor))) return { kind: 'closed' };
    const requests = await PayoutRequestModel.find({ status: 'requested' })
      .sort({ createdAt: 1, _id: 1 })
      .limit(500)
      .lean()
      .exec();
    const partnerIds = [...new Set(requests.map((request) => String(request.partnerId)))].map(
      (id) => new Types.ObjectId(id),
    );
    const partners = await PartnerModel.find({
      _id: { $in: partnerIds },
      status: 'active',
      needsReview: false,
    })
      .select('_id code')
      .lean()
      .exec();
    const partnerCodes = new Map(partners.map((partner) => [String(partner._id), partner.code]));
    return {
      kind: 'ok',
      items: requests
        .filter((request) => partnerCodes.has(String(request.partnerId)))
        .map((request) => ({
          id: String(request._id),
          partnerCode: partnerCodes.get(String(request.partnerId)),
          amountPaise: request.amountPaise,
          createdAt: request.createdAt,
        })),
    };
  }

  async create(actor: Actor, requestIds: readonly string[]): Promise<BatchResult> {
    if (!this.enabled || !this.commissionsEnabled) return { kind: 'closed' };
    if (actor.kind !== 'admin' || !Types.ObjectId.isValid(actor.userId))
      return { kind: 'forbidden' };
    if (!Array.isArray(requestIds) || requestIds.length < 1 || requestIds.length > 500)
      return { kind: 'invalid' };
    const uniqueIds = [...new Set(requestIds)];
    if (uniqueIds.length !== requestIds.length || !uniqueIds.every(Types.ObjectId.isValid))
      return { kind: 'invalid' };
    const session = await mongoose.startSession();
    let result: BatchResult = { kind: 'closed' };
    try {
      await session.withTransaction(async () => {
        const gate = await this.financeGate(actor, session);
        if (!gate) return;
        const ids = uniqueIds.map((id) => new Types.ObjectId(id));
        const requests = await PayoutRequestModel.find({ _id: { $in: ids }, status: 'requested' })
          .sort({ partnerId: 1, _id: 1 })
          .session(session)
          .lean()
          .exec();
        if (requests.length !== ids.length) {
          result = { kind: 'conflict' };
          return;
        }
        const byPartner = new Map<string, number>();
        for (const request of requests) {
          const key = String(request.partnerId);
          byPartner.set(key, (byPartner.get(key) ?? 0) + request.amountPaise);
        }
        for (const [partnerId, amount] of byPartner) {
          if (!Number.isSafeInteger(amount)) {
            result = { kind: 'invalid' };
            return;
          }
          const available = await this.commissionAvailable(new Types.ObjectId(partnerId), session);
          if (
            amount > available ||
            requests.some(
              (item) =>
                String(item.partnerId) === partnerId && item.amountPaise < gate.minimumPayoutPaise,
            )
          ) {
            result = { kind: 'conflict' };
            return;
          }
        }
        const items = requests.map((request) => {
          const values = calculatePayoutItem(
            request.amountPaise,
            gate.tdsThresholdPaise,
            gate.tdsPercentBps,
          );
          return { request, ...values };
        });
        const totalPaise = items.reduce((sum, item) => sum + item.request.amountPaise, 0);
        if (!Number.isSafeInteger(totalPaise)) {
          result = { kind: 'invalid' };
          return;
        }
        const [batch] = await PayoutBatchModel.create([{ status: 'draft', totalPaise }], {
          session,
        });
        if (!batch) throw new Error('PAYOUT_BATCH_CREATE_FAILED');
        await PayoutItemModel.insertMany(
          items.map((item) => ({
            batchId: batch._id,
            payoutRequestId: item.request._id,
            tdsPaise: item.tdsPaise,
            netPaise: item.netPaise,
          })),
          { session },
        );
        const changed = await PayoutRequestModel.updateMany(
          { _id: { $in: ids }, status: 'requested' },
          { $set: { status: 'batched' } },
          { session },
        ).exec();
        if (changed.modifiedCount !== ids.length) throw new Error('PAYOUT_REQUEST_BATCH_CONFLICT');
        result = {
          kind: 'created',
          batch: {
            id: String(batch._id),
            status: 'draft',
            totalPaise,
            itemCount: items.length,
            tdsPaise: items.reduce((sum, item) => sum + item.tdsPaise, 0),
            netPaise: items.reduce((sum, item) => sum + item.netPaise, 0),
          },
        };
      });
      return result;
    } finally {
      await session.endSession();
    }
  }

  async exportCsv(actor: Actor, batchId: string): Promise<BatchResult> {
    if (!this.enabled || !this.commissionsEnabled) return { kind: 'closed' };
    if (actor.kind !== 'admin' || !Types.ObjectId.isValid(actor.userId))
      return { kind: 'forbidden' };
    if (!Types.ObjectId.isValid(batchId) || this.encryptionKey.length !== 64)
      return { kind: 'invalid' };
    const session = await mongoose.startSession();
    let result: BatchResult = { kind: 'not_found' };
    try {
      await session.withTransaction(async () => {
        const gate = await this.financeGate(actor, session);
        if (!gate) {
          result = { kind: 'closed' };
          return;
        }
        const batch = await PayoutBatchModel.findById(batchId).session(session).lean().exec();
        if (!batch || batch.status === 'paid') {
          result = { kind: batch?.status === 'paid' ? 'conflict' : 'not_found' };
          return;
        }
        const items = await PayoutItemModel.find({ batchId: batch._id })
          .session(session)
          .lean()
          .exec();
        const requestIds = items.map((item) => item.payoutRequestId);
        const requests = await PayoutRequestModel.find({
          _id: { $in: requestIds },
          status: 'batched',
        })
          .session(session)
          .lean()
          .exec();
        if (requests.length !== items.length) {
          result = { kind: 'conflict' };
          return;
        }
        const partners = await PartnerModel.find({
          _id: { $in: requests.map((request) => request.partnerId) },
        })
          .select('+bankAccountEnc bankIfsc code')
          .session(session)
          .lean()
          .exec();
        const partnerById = new Map(partners.map((partner) => [String(partner._id), partner]));
        const itemByRequest = new Map(items.map((item) => [String(item.payoutRequestId), item]));
        const rows = requests.map((request) => {
          const partner = partnerById.get(String(request.partnerId));
          const item = itemByRequest.get(String(request._id));
          if (!partner?.bankAccountEnc || !partner.bankIfsc || !partner.code || !item)
            throw new Error('PAYOUT_TRANSFER_DETAILS_MISSING');
          const recalculated = calculatePayoutItem(
            request.amountPaise,
            gate.tdsThresholdPaise,
            gate.tdsPercentBps,
          );
          if (item.tdsPaise !== recalculated.tdsPaise || item.netPaise !== recalculated.netPaise)
            throw new Error('PAYOUT_TERMS_CHANGED');
          return {
            requestId: String(request._id),
            partnerCode: partner.code,
            bankAccount: decryptField(partner.bankAccountEnc, this.encryptionKey),
            ifsc: partner.bankIfsc,
            netPaise: item.netPaise,
          };
        });
        const csv = buildPayoutCsv(rows);
        const changed = await PayoutBatchModel.updateOne(
          { _id: batch._id, status: { $in: ['draft', 'exported'] } },
          { $set: { status: 'exported', exportedAt: batch.exportedAt ?? new Date() } },
          { session },
        ).exec();
        if (changed.modifiedCount !== 1 && batch.status !== 'exported')
          throw new Error('PAYOUT_BATCH_EXPORT_CONFLICT');
        result = { kind: 'csv', batchId, csv };
      });
      return result;
    } finally {
      await session.endSession();
    }
  }

  async markPaid(actor: Actor, batchId: string, bankReference: string): Promise<BatchResult> {
    if (!this.enabled || !this.commissionsEnabled) return { kind: 'closed' };
    if (actor.kind !== 'admin' || !Types.ObjectId.isValid(actor.userId))
      return { kind: 'forbidden' };
    if (
      !Types.ObjectId.isValid(batchId) ||
      !/^[A-Za-z0-9][A-Za-z0-9._/-]{2,119}$/u.test(bankReference.trim())
    )
      return { kind: 'invalid' };
    const session = await mongoose.startSession();
    let result: BatchResult = { kind: 'not_found' };
    try {
      await session.withTransaction(async () => {
        const gate = await this.financeGate(actor, session);
        if (!gate) {
          result = { kind: 'closed' };
          return;
        }
        const batch = await PayoutBatchModel.findById(batchId).session(session).lean().exec();
        if (!batch) return;
        if (batch.status === 'paid') {
          result =
            batch.bankReference === bankReference.trim()
              ? { kind: 'replay', batchId }
              : { kind: 'conflict' };
          return;
        }
        if (batch.status !== 'exported') {
          result = { kind: 'conflict' };
          return;
        }
        const items = await PayoutItemModel.find({ batchId: batch._id })
          .session(session)
          .lean()
          .exec();
        const requests = await PayoutRequestModel.find({
          _id: { $in: items.map((item) => item.payoutRequestId) },
          status: 'batched',
        })
          .session(session)
          .lean()
          .exec();
        if (!items.length || requests.length !== items.length) {
          result = { kind: 'conflict' };
          return;
        }
        const itemByRequest = new Map(items.map((item) => [String(item.payoutRequestId), item]));
        for (const payoutRequest of requests) {
          const item = itemByRequest.get(String(payoutRequest._id));
          const recalculated = calculatePayoutItem(
            payoutRequest.amountPaise,
            gate.tdsThresholdPaise,
            gate.tdsPercentBps,
          );
          if (
            !item ||
            item.tdsPaise !== recalculated.tdsPaise ||
            item.netPaise !== recalculated.netPaise
          ) {
            result = { kind: 'conflict' };
            return;
          }
        }
        for (const request of requests) {
          const wallet = await WalletModel.findOne({ partnerId: request.partnerId })
            .session(session)
            .lean()
            .exec();
          if (!wallet) throw new Error('WALLET_NOT_FOUND');
          await this.ledger.post(
            actor,
            {
              walletId: String(wallet._id),
              type: 'payout',
              amountPaise: -request.amountPaise,
              referenceType: 'payout_request',
              referenceId: String(request._id),
              idempotencyKey: `payout:${String(request._id)}`,
              memo: 'Partner payout settlement',
            },
            session,
          );
          const updated = await PayoutRequestModel.updateOne(
            { _id: request._id, status: 'batched' },
            { $set: { status: 'paid' } },
            { session },
          ).exec();
          if (updated.modifiedCount !== 1) throw new Error('PAYOUT_REQUEST_SETTLEMENT_CONFLICT');
        }
        const paid = await PayoutBatchModel.updateOne(
          { _id: batch._id, status: 'exported' },
          { $set: { status: 'paid', paidAt: new Date(), bankReference: bankReference.trim() } },
          { session },
        ).exec();
        if (paid.modifiedCount !== 1) throw new Error('PAYOUT_BATCH_SETTLEMENT_CONFLICT');
        const partnerIds = [...new Set(requests.map((request) => String(request.partnerId)))].map(
          (id) => new Types.ObjectId(id),
        );
        const memberships = await PartnerUserModel.find({
          partnerId: { $in: partnerIds },
          role: 'owner',
        })
          .session(session)
          .lean()
          .exec();
        const users = await UserModel.find({
          _id: { $in: memberships.map((membership) => membership.userId) },
          kind: 'partner',
          status: 'active',
        })
          .select('_id email')
          .session(session)
          .lean()
          .exec();
        for (const user of users) {
          await EmailOutboxModel.updateOne(
            { dedupeKey: `payout-batch-paid:${batchId}:${String(user._id)}` },
            {
              $setOnInsert: {
                to: user.email,
                templateKey: 'payout_paid',
                dedupeKey: `payout-batch-paid:${batchId}:${String(user._id)}`,
                data: {},
                status: 'pending',
                attempts: 0,
                nextAttemptAt: new Date(),
              },
            },
            { upsert: true, session },
          ).exec();
        }
        result = { kind: 'paid', batchId };
      });
      return result;
    } finally {
      await session.endSession();
    }
  }

  private async commissionAvailable(partnerId: Types.ObjectId, session: mongoose.ClientSession) {
    const wallet = await WalletModel.findOne({ partnerId }).session(session).lean().exec();
    const totals = await LedgerEntryModel.aggregate<{ amountPaise: number }>([
      { $match: { partnerId, type: { $in: ['commission', 'commission_reversal', 'payout'] } } },
      { $group: { _id: null, amountPaise: { $sum: '$amountPaise' } } },
    ])
      .session(session)
      .exec();
    return Math.max(
      0,
      Math.min(totals[0]?.amountPaise ?? 0, (wallet?.balancePaise ?? 0) - (wallet?.heldPaise ?? 0)),
    );
  }

  private async financeGate(actor: Actor, session?: mongoose.ClientSession) {
    if (actor.kind !== 'admin' || !Types.ObjectId.isValid(actor.userId)) return null;
    const options = session ? { session } : {};
    const database = mongoose.connection.db;
    if (!database) return null;
    const asOf = new Date();
    const finance = await database
      .collection('settings')
      .findOne({ key: 'finance_assignment' }, options);
    const payout = await database
      .collection('settings')
      .findOne({ key: 'oa04_payout_terms' }, options);
    const commission = await database
      .collection('settings')
      .findOne({ key: 'oa04_commission_terms' }, options);
    const user = await UserModel.findOne({ _id: actor.userId, kind: 'admin', status: 'active' })
      .select('totpEnabled')
      .session(session ?? null)
      .lean()
      .exec();
    const role = await RoleModel.findOne({ key: 'finance', kind: 'admin' })
      .session(session ?? null)
      .lean()
      .exec();
    const approvedPayout = payout as Record<string, unknown> | null;
    const approvedCommission = commission as Record<string, unknown> | null;
    const approvedFinance = finance as Record<string, unknown> | null;
    if (
      !user?.totpEnabled ||
      !role ||
      !validApproval(approvedFinance, asOf) ||
      String(approvedFinance?.assignedUserId ?? '') !== actor.userId ||
      !validApproval(approvedPayout, asOf) ||
      !Number.isSafeInteger(approvedPayout?.minimumPayoutPaise) ||
      Number(approvedPayout?.minimumPayoutPaise) <= 0 ||
      !Number.isSafeInteger(approvedPayout?.tdsThresholdPaise) ||
      Number(approvedPayout?.tdsThresholdPaise) < 0 ||
      !Number.isSafeInteger(approvedPayout?.tdsPercentBps) ||
      Number(approvedPayout?.tdsPercentBps) < 0 ||
      Number(approvedPayout?.tdsPercentBps) > 10_000 ||
      !validApproval(approvedCommission, asOf) ||
      approvedCommission?.commissionableBase !== 'service_price_ex_tax' ||
      !Array.isArray(approvedCommission?.activeRuleIds) ||
      !approvedCommission.activeRuleIds.length ||
      !approvedCommission.activeRuleIds.every((id) => Types.ObjectId.isValid(String(id)))
    )
      return null;
    const financeRole = await UserRoleModel.exists({ userId: user._id, roleId: role._id }).session(
      session ?? null,
    );
    if (!financeRole) return null;
    return {
      minimumPayoutPaise: Number(approvedPayout!.minimumPayoutPaise),
      tdsThresholdPaise: Number(approvedPayout!.tdsThresholdPaise),
      tdsPercentBps: Number(approvedPayout!.tdsPercentBps),
    };
  }
}
