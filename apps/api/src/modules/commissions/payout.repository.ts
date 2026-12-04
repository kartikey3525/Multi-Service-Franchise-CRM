import { createHash } from 'node:crypto';
import mongoose, { Types } from 'mongoose';
import { scopeToActor, type Actor } from '../identity/actor.js';
import { UserModel } from '../identity/models.js';
import { PartnerModel, PartnerUserModel } from '../partners/models.js';
import { LedgerEntryModel, WalletModel } from '../wallet/models.js';
import { PayoutRequestModel } from './models.js';

type PayoutRequestDto = Readonly<{
  id: string;
  amountPaise: number;
  status: string;
  createdAt: Date;
}>;
type PayoutTerms = Readonly<{ minimumPayoutPaise: number }>;
type Result =
  | Readonly<{ kind: 'ok'; availablePaise: number; items: readonly PayoutRequestDto[] }>
  | Readonly<{ kind: 'created'; request: PayoutRequestDto; availablePaise: number }>
  | Readonly<{ kind: 'replay'; request: PayoutRequestDto; availablePaise: number }>
  | Readonly<{
      kind: 'closed' | 'forbidden' | 'not_found' | 'invalid' | 'insufficient' | 'conflict';
    }>;

const commissionLedgerTypes = ['commission', 'commission_reversal', 'payout'];
const pendingStatuses = ['requested', 'batched'];

function sha256(value: string) {
  return createHash('sha256').update(value).digest('hex');
}

function validApproval(value: Record<string, unknown> | null, asOf: Date): boolean {
  return Boolean(
    value?.approved === true &&
    Types.ObjectId.isValid(String(value.approvedBy ?? '')) &&
    value.approvedAt instanceof Date &&
    value.approvedAt.getTime() <= asOf.getTime(),
  );
}

function validPayoutTerms(
  value: Record<string, unknown> | null,
  asOf: Date,
): value is PayoutTerms & Record<string, unknown> {
  return Boolean(
    validApproval(value, asOf) &&
    Number.isSafeInteger(value?.minimumPayoutPaise) &&
    Number(value?.minimumPayoutPaise) > 0 &&
    Number.isSafeInteger(value?.tdsPercentBps) &&
    Number(value?.tdsPercentBps) >= 0 &&
    Number(value?.tdsPercentBps) <= 10_000 &&
    Number.isSafeInteger(value?.tdsThresholdPaise) &&
    Number(value?.tdsThresholdPaise) >= 0,
  );
}

function dto(value: {
  _id: Types.ObjectId;
  amountPaise: number;
  status: string;
  createdAt?: Date;
}): PayoutRequestDto {
  return {
    id: String(value._id),
    amountPaise: value.amountPaise,
    status: value.status,
    createdAt: value.createdAt ?? new Date(0),
  };
}

export class MongoosePayoutRepository {
  constructor(
    private readonly enabled = false,
    private readonly commissionsEnabled = false,
  ) {}

  async list(actor: Actor): Promise<Result> {
    if (!this.enabled || !this.commissionsEnabled) return { kind: 'closed' };
    if (
      actor.kind !== 'partner' ||
      !Types.ObjectId.isValid(actor.partnerId ?? '') ||
      !Types.ObjectId.isValid(actor.userId)
    )
      return { kind: 'forbidden' };
    const asOf = new Date();
    const session = await mongoose.startSession();
    let result: Result = { kind: 'not_found' };
    try {
      await session.withTransaction(async () => {
        const scope = await this.partnerScope(actor, asOf, session);
        if (!scope) {
          result = { kind: 'closed' };
          return;
        }
        const items = await PayoutRequestModel.find(scopeToActor({}, actor))
          .sort({ createdAt: -1, _id: -1 })
          .limit(100)
          .session(session)
          .lean()
          .exec();
        const availablePaise = await this.availablePaise(actor, scope.partnerId, session);
        result = {
          kind: 'ok',
          availablePaise,
          items: items.map((item) => dto(item)),
        };
      });
    } finally {
      await session.endSession();
    }
    return result;
  }

  async create(actor: Actor, amountPaise: number, idempotencyKey: string): Promise<Result> {
    if (!this.enabled || !this.commissionsEnabled) return { kind: 'closed' };
    if (
      actor.kind !== 'partner' ||
      !Types.ObjectId.isValid(actor.partnerId ?? '') ||
      !Types.ObjectId.isValid(actor.userId) ||
      !Number.isSafeInteger(amountPaise) ||
      amountPaise <= 0 ||
      idempotencyKey.length < 16 ||
      idempotencyKey.length > 128
    )
      return { kind: 'invalid' };

    const partnerId = new Types.ObjectId(actor.partnerId);
    const requestHash = sha256(`${actor.userId}:${idempotencyKey}`);
    const payloadHash = sha256(String(amountPaise));
    const asOf = new Date();
    const session = await mongoose.startSession();
    let result: Result = { kind: 'not_found' };
    try {
      await session.withTransaction(async () => {
        const existing = await PayoutRequestModel.findOne(
          scopeToActor({ idempotencyKeyHash: requestHash }, actor),
        )
          .select('+idempotencyKeyHash +payloadHash')
          .session(session)
          .lean()
          .exec();
        if (existing) {
          if (existing.payloadHash !== payloadHash) {
            result = { kind: 'conflict' };
            return;
          }
          const availablePaise = await this.availablePaise(actor, partnerId, session);
          result = { kind: 'replay', request: dto(existing), availablePaise };
          return;
        }

        const scope = await this.partnerScope(actor, asOf, session);
        if (!scope) {
          result = { kind: 'closed' };
          return;
        }
        if (amountPaise < scope.terms.minimumPayoutPaise) {
          result = { kind: 'invalid' };
          return;
        }
        // This partner-row write serializes concurrent requests without reserving or mutating wallet funds.
        const lock = await PartnerModel.updateOne(
          { _id: partnerId, status: 'active', needsReview: false },
          { $inc: { payoutRequestVersion: 1 } },
          { session },
        ).exec();
        if (lock.matchedCount !== 1) {
          result = { kind: 'not_found' };
          return;
        }
        const availablePaise = await this.availablePaise(actor, partnerId, session);
        const outstanding = await PayoutRequestModel.aggregate([
          { $match: { partnerId, status: { $in: pendingStatuses } } },
          { $group: { _id: null, amountPaise: { $sum: '$amountPaise' } } },
        ])
          .session(session)
          .exec();
        const reservedPaise = Number(outstanding[0]?.amountPaise ?? 0);
        const requestablePaise = Math.max(0, availablePaise - reservedPaise);
        if (amountPaise > requestablePaise) {
          result = { kind: 'insufficient' };
          return;
        }
        const [created] = await PayoutRequestModel.create(
          [
            {
              partnerId,
              amountPaise,
              status: 'requested',
              idempotencyKeyHash: requestHash,
              payloadHash,
            },
          ],
          { session },
        );
        if (!created) throw new Error('PAYOUT_REQUEST_CREATE_FAILED');
        result = { kind: 'created', request: dto(created.toObject()), availablePaise };
      });
    } finally {
      await session.endSession();
    }
    return result;
  }

  private async partnerScope(actor: Actor, asOf: Date, session: mongoose.ClientSession) {
    const partnerId = new Types.ObjectId(actor.partnerId);
    const partner = await PartnerModel.findOne({
      _id: partnerId,
      status: 'active',
      needsReview: false,
    })
      .select('+panEnc +bankAccountEnc _id bankIfsc')
      .session(session)
      .lean()
      .exec();
    const owner = await PartnerUserModel.exists({
      partnerId,
      userId: new Types.ObjectId(actor.userId),
      role: 'owner',
    }).session(session);
    const user = await UserModel.findOne({
      _id: new Types.ObjectId(actor.userId),
      kind: 'partner',
      status: 'active',
    })
      .select('totpEnabled')
      .session(session)
      .lean()
      .exec();
    const database = mongoose.connection.db;
    if (
      !partner ||
      !owner ||
      !user?.totpEnabled ||
      !partner.panEnc ||
      !partner.bankAccountEnc ||
      !partner.bankIfsc
    )
      return null;
    if (!database) return null;
    const commissionTerms = await database
      .collection('settings')
      .findOne({ key: 'oa04_commission_terms' }, { session });
    const payoutTerms = await database
      .collection('settings')
      .findOne({ key: 'oa04_payout_terms' }, { session });
    const commissionEnvelope = commissionTerms as Record<string, unknown> | null;
    const approvedRules = Array.isArray(commissionEnvelope?.activeRuleIds)
      ? commissionEnvelope.activeRuleIds
      : [];
    if (
      !validApproval(commissionEnvelope, asOf) ||
      commissionEnvelope?.commissionableBase !== 'service_price_ex_tax' ||
      !approvedRules.length ||
      !approvedRules.every((id) => Types.ObjectId.isValid(String(id))) ||
      !validPayoutTerms(payoutTerms as Record<string, unknown> | null, asOf)
    )
      return null;
    return {
      partnerId,
      terms: payoutTerms as unknown as PayoutTerms,
    };
  }

  private async availablePaise(
    actor: Actor,
    partnerId: Types.ObjectId,
    session: mongoose.ClientSession,
  ) {
    const wallet = await WalletModel.findOne(scopeToActor({ partnerId }, actor))
      .session(session)
      .lean()
      .exec();
    if (!wallet) return 0;
    const ledger = await LedgerEntryModel.aggregate([
      {
        $match: {
          partnerId: new Types.ObjectId(actor.partnerId),
          type: { $in: commissionLedgerTypes },
        },
      },
      { $group: { _id: null, amountPaise: { $sum: '$amountPaise' } } },
    ])
      .session(session)
      .exec();
    const ledgerAvailable = Number(ledger[0]?.amountPaise ?? 0);
    const walletAvailable = Math.max(0, wallet.balancePaise - wallet.heldPaise);
    return Math.max(0, Math.min(ledgerAvailable, walletAvailable));
  }
}
