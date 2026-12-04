import { createHash } from 'node:crypto';
import mongoose, { Types, type ClientSession, type Model } from 'mongoose';
import { scopeToActor, type Actor } from '../identity/actor.js';
import {
  ledgerEntryTypes,
  type LedgerEntry,
  type LedgerEntryType,
  type Wallet,
  WalletModel,
  LedgerEntryModel,
} from './models.js';
import { lowBalanceAlertFor } from './low-balance.service.js';

export type LedgerPostInput = Readonly<{
  walletId: string;
  type: LedgerEntryType;
  amountPaise: number;
  heldDeltaPaise?: number;
  referenceType: string;
  referenceId: string;
  idempotencyKey: string;
  memo: string;
}>;

type LedgerModels = Readonly<{
  wallets: Model<Wallet>;
  ledgerEntries: Model<LedgerEntry>;
}>;

type LedgerTotals = Readonly<{
  total: number;
  count: number;
  minimumSequence: number;
  maximumSequence: number;
  heldTotal: number;
}>;

export class MongooseLedgerRepository {
  private readonly models: LedgerModels;

  constructor(models: LedgerModels = { wallets: WalletModel, ledgerEntries: LedgerEntryModel }) {
    this.models = models;
  }

  async createWallet(actor: Actor, partnerId?: string, session?: ClientSession) {
    if (!actor?.userId) throw new TypeError('An authenticated Actor is required');
    const scopedPartnerId = actor.kind === 'partner' ? actor.partnerId : partnerId;
    if (!scopedPartnerId || !Types.ObjectId.isValid(scopedPartnerId))
      throw new Error('WALLET_SCOPE_REQUIRED');
    if (actor.kind === 'partner' && partnerId && partnerId !== actor.partnerId)
      throw new Error('WALLET_SCOPE_DENIED');

    const partnerObjectId = new Types.ObjectId(scopedPartnerId);
    const filter = scopeToActor({ partnerId: partnerObjectId }, actor);
    const existing = await this.models.wallets
      .findOne(filter)
      .session(session ?? null)
      .lean()
      .exec();
    if (existing) return existing;
    try {
      const [wallet] = await this.models.wallets.create(
        [
          {
            partnerId: partnerObjectId,
            currency: 'INR',
            balancePaise: 0,
            heldPaise: 0,
            lastLedgerSequence: 0,
          },
        ],
        session ? { session } : {},
      );
      if (!wallet) throw new Error('WALLET_CREATE_FAILED');
      return wallet.toObject();
    } catch (error) {
      if (!isDuplicateKey(error) || session) throw error;
      const raced = await this.models.wallets.findOne(filter).lean().exec();
      if (raced) return raced;
      throw error;
    }
  }

  async findWallet(actor: Actor, walletId: string, session?: ClientSession) {
    if (!Types.ObjectId.isValid(walletId)) return null;
    return this.models.wallets
      .findOne(scopeToActor({ _id: new Types.ObjectId(walletId) }, actor))
      .session(session ?? null)
      .lean()
      .exec();
  }

  async findWalletForPartner(actor: Actor, partnerId: string) {
    if (!Types.ObjectId.isValid(partnerId)) return null;
    return this.models.wallets
      .findOne(scopeToActor({ partnerId: new Types.ObjectId(partnerId) }, actor))
      .lean()
      .exec();
  }

  async setLowBalanceThreshold(actor: Actor, thresholdPaise: number | null) {
    if (actor.kind !== 'partner' || !actor.partnerId) throw new Error('FORBIDDEN');
    if (thresholdPaise !== null && (!Number.isSafeInteger(thresholdPaise) || thresholdPaise < 0))
      throw new Error('INVALID_LOW_BALANCE_THRESHOLD');
    const partnerId = new Types.ObjectId(actor.partnerId);
    const update =
      thresholdPaise === null
        ? { $unset: { lowBalanceThresholdPaise: 1 } }
        : { $set: { lowBalanceThresholdPaise: thresholdPaise } };
    const wallet = await this.models.wallets
      .findOneAndUpdate(scopeToActor({ partnerId }, actor), update, {
        new: true,
        runValidators: true,
      })
      .lean()
      .exec();
    if (!wallet) throw new Error('WALLET_NOT_FOUND');
    const availablePaise = wallet.balancePaise - wallet.heldPaise;
    return {
      thresholdPaise: wallet.lowBalanceThresholdPaise ?? null,
      availablePaise,
      alert: lowBalanceAlertFor(availablePaise, wallet.lowBalanceThresholdPaise),
    };
  }

  async listEntries(actor: Actor, walletId: string) {
    const wallet = await this.findWallet(actor, walletId);
    if (!wallet) throw new Error('WALLET_NOT_FOUND');
    return this.models.ledgerEntries
      .find(scopeToActor({ walletId: wallet._id }, actor))
      .sort({ sequence: 1 })
      .lean()
      .exec();
  }

  async statement(actor: Actor, from?: Date, to?: Date) {
    if (actor.kind !== 'partner' || !actor.partnerId) throw new Error('FORBIDDEN');
    const wallet = await this.models.wallets
      .findOne(scopeToActor({ partnerId: new Types.ObjectId(actor.partnerId) }, actor))
      .lean()
      .exec();
    if (!wallet) throw new Error('WALLET_NOT_FOUND');
    const base = scopeToActor({ walletId: wallet._id }, actor);
    const dateFilter = { ...(from ? { $gte: from } : {}), ...(to ? { $lte: to } : {}) };
    const entries = await this.models.ledgerEntries
      .find({ ...base, ...(from || to ? { createdAt: dateFilter } : {}) })
      .sort({ sequence: 1 })
      .lean()
      .exec();
    const before = from
      ? await this.models.ledgerEntries
          .aggregate<{ balance: number; held: number }>([
            {
              $match: mongoAggregationScope(
                scopeToActor({ walletId: wallet._id, createdAt: { $lt: from } }, actor),
              ),
            },
            {
              $group: {
                _id: null,
                balance: { $sum: '$amountPaise' },
                held: { $sum: '$heldDeltaPaise' },
              },
            },
          ])
          .exec()
      : [];
    const openingBalancePaise = before[0]?.balance ?? 0;
    const openingHeldPaise = before[0]?.held ?? 0;
    const periodDeltaPaise = entries.reduce((sum, entry) => sum + entry.amountPaise, 0);
    const periodHeldDeltaPaise = entries.reduce((sum, entry) => sum + entry.heldDeltaPaise, 0);
    return {
      currency: 'INR' as const,
      balancePaise: wallet.balancePaise,
      heldPaise: wallet.heldPaise,
      availablePaise: wallet.balancePaise - wallet.heldPaise,
      lowBalanceThresholdPaise: wallet.lowBalanceThresholdPaise ?? null,
      lowBalanceAlert: lowBalanceAlertFor(
        wallet.balancePaise - wallet.heldPaise,
        wallet.lowBalanceThresholdPaise,
      ),
      openingBalancePaise,
      closingBalancePaise: openingBalancePaise + periodDeltaPaise,
      openingHeldPaise,
      closingHeldPaise: openingHeldPaise + periodHeldDeltaPaise,
      periodDeltaPaise,
      entries,
    };
  }

  async adminExplorer(
    actor: Actor,
    filter: Readonly<{
      partnerId?: string;
      type?: LedgerEntryType;
      from?: Date;
      to?: Date;
      page: number;
      pageSize: number;
    }>,
  ) {
    if (actor.kind !== 'admin' || !actor.userId) throw new Error('FORBIDDEN');
    const match: Record<string, unknown> = {};
    if (filter.partnerId && Types.ObjectId.isValid(filter.partnerId))
      match.partnerId = new Types.ObjectId(filter.partnerId);
    else if (filter.partnerId) throw new Error('INVALID_EXPLORER_FILTER');
    if (filter.type) match.type = filter.type;
    if (filter.from || filter.to)
      match.createdAt = {
        ...(filter.from ? { $gte: filter.from } : {}),
        ...(filter.to ? { $lte: filter.to } : {}),
      };
    const actorMatch = scopeToActor(match, actor);
    const [items, total, floatRows] = await Promise.all([
      this.models.ledgerEntries
        .find(actorMatch)
        .sort({ createdAt: -1, sequence: -1 })
        .skip((filter.page - 1) * filter.pageSize)
        .limit(filter.pageSize)
        .select(
          'partnerId walletId sequence type amountPaise heldDeltaPaise balanceAfterPaise referenceType referenceId memo createdAt',
        )
        .lean()
        .exec(),
      this.models.ledgerEntries.countDocuments(actorMatch).exec(),
      this.models.wallets
        .aggregate<{ balancePaise: number; heldPaise: number }>([
          { $match: mongoAggregationScope(scopeToActor({}, actor)) },
          {
            $group: {
              _id: null,
              balancePaise: { $sum: '$balancePaise' },
              heldPaise: { $sum: '$heldPaise' },
            },
          },
        ])
        .exec(),
    ]);
    const balancePaise = floatRows[0]?.balancePaise ?? 0;
    const heldPaise = floatRows[0]?.heldPaise ?? 0;
    return {
      items,
      page: filter.page,
      pageSize: filter.pageSize,
      total,
      walletFloat: {
        currency: 'INR' as const,
        balancePaise,
        heldPaise,
        availablePaise: balancePaise - heldPaise,
      },
    };
  }

  async availableBalance(actor: Actor, walletId: string) {
    const wallet = await this.findWallet(actor, walletId);
    if (!wallet) throw new Error('WALLET_NOT_FOUND');
    return wallet.balancePaise - wallet.heldPaise;
  }

  async post(actor: Actor, input: LedgerPostInput, transactionSession?: ClientSession) {
    validatePost(actor, input);
    const walletObjectId = new Types.ObjectId(input.walletId);
    const keyHash = sha256(input.idempotencyKey);
    const payloadHash = sha256(
      JSON.stringify({
        walletId: input.walletId,
        type: input.type,
        amountPaise: input.amountPaise,
        heldDeltaPaise: input.heldDeltaPaise ?? 0,
        referenceType: input.referenceType.trim(),
        referenceId: input.referenceId.trim(),
        memo: input.memo.trim(),
        currency: 'INR',
      }),
    );
    const identityFilter = scopeToActor(
      { walletId: walletObjectId, idempotencyKeyHash: keyHash },
      actor,
    );
    const prior = await this.models.ledgerEntries.findOne(identityFilter).lean().exec();
    if (prior) return replayOrConflict(prior, payloadHash);

    const session = transactionSession ?? (await this.models.wallets.db.startSession());
    try {
      let result: { entry: LedgerEntry; replayed: boolean } | undefined;
      const append = async () => {
        const existing = await this.models.ledgerEntries
          .findOne(identityFilter)
          .session(session)
          .lean()
          .exec();
        if (existing) {
          result = replayOrConflict(existing, payloadHash);
          return;
        }

        const wallet = await this.findWallet(actor, input.walletId, session);
        if (!wallet) throw new Error('WALLET_NOT_FOUND');
        const nextBalance = wallet.balancePaise + input.amountPaise;
        const nextHeld = wallet.heldPaise + (input.heldDeltaPaise ?? 0);
        const nextSequence = wallet.lastLedgerSequence + 1;
        if (
          !Number.isSafeInteger(nextBalance) ||
          !Number.isSafeInteger(nextHeld) ||
          !Number.isSafeInteger(nextSequence) ||
          nextHeld < 0 ||
          nextHeld > nextBalance
        )
          throw new Error('INSUFFICIENT_AVAILABLE_BALANCE');

        if ((input.heldDeltaPaise ?? 0) < 0) {
          const matchingHold = await this.models.ledgerEntries
            .aggregate<{ held: number }>([
              {
                $match: mongoAggregationScope(
                  scopeToActor(
                    {
                      walletId: wallet._id,
                      referenceType: input.referenceType.trim(),
                      referenceId: input.referenceId.trim(),
                    },
                    actor,
                  ),
                ),
              },
              { $group: { _id: null, held: { $sum: '$heldDeltaPaise' } } },
            ])
            .session(session)
            .exec();
          const referenceHeld = matchingHold[0]?.held ?? 0;
          if (referenceHeld < -(input.heldDeltaPaise ?? 0)) throw new Error('HOLD_NOT_FOUND');
        }

        const updated = await this.models.wallets
          .updateOne(
            scopeToActor(
              {
                _id: wallet._id,
                partnerId: wallet.partnerId,
                balancePaise: wallet.balancePaise,
                heldPaise: wallet.heldPaise,
                lastLedgerSequence: wallet.lastLedgerSequence,
              },
              actor,
            ),
            {
              $set: {
                balancePaise: nextBalance,
                heldPaise: nextHeld,
                lastLedgerSequence: nextSequence,
              },
            },
            { session, runValidators: true },
          )
          .exec();
        if (updated.modifiedCount !== 1) throw new Error('WALLET_WRITE_CONFLICT');

        const [entry] = await this.models.ledgerEntries.create(
          [
            {
              walletId: wallet._id,
              partnerId: wallet.partnerId,
              sequence: nextSequence,
              type: input.type,
              currency: 'INR',
              amountPaise: input.amountPaise,
              heldDeltaPaise: input.heldDeltaPaise ?? 0,
              balanceAfterPaise: nextBalance,
              referenceType: input.referenceType.trim(),
              referenceId: input.referenceId.trim(),
              idempotencyKeyHash: keyHash,
              payloadHash,
              memo: input.memo.trim(),
              createdBy: new Types.ObjectId(actor.userId),
            },
          ],
          { session },
        );
        if (!entry) throw new Error('LEDGER_ENTRY_CREATE_FAILED');
        result = { entry: entry.toObject(), replayed: false };
      };
      if (transactionSession) await append();
      else await session.withTransaction(append);
      if (!result) throw new Error('LEDGER_POST_FAILED');
      return result;
    } catch (error) {
      if (isDuplicateKey(error)) {
        const raced = await this.models.ledgerEntries.findOne(identityFilter).lean().exec();
        if (raced) return replayOrConflict(raced, payloadHash);
      }
      throw error;
    } finally {
      if (!transactionSession) await session.endSession();
    }
  }

  async reconcile(actor: Actor, walletId: string) {
    const wallet = await this.findWallet(actor, walletId);
    if (!wallet) throw new Error('WALLET_NOT_FOUND');
    const match = mongoAggregationScope(scopeToActor({ walletId: wallet._id }, actor));
    const [totals] = await this.models.ledgerEntries
      .aggregate<LedgerTotals>([
        { $match: match },
        {
          $group: {
            _id: null,
            total: { $sum: '$amountPaise' },
            heldTotal: { $sum: { $ifNull: ['$heldDeltaPaise', 0] } },
            count: { $sum: 1 },
            minimumSequence: { $min: '$sequence' },
            maximumSequence: { $max: '$sequence' },
          },
        },
      ])
      .exec();
    const total = totals?.total ?? 0;
    const count = totals?.count ?? 0;
    const min = totals?.minimumSequence ?? 0;
    const max = totals?.maximumSequence ?? 0;
    return {
      walletId,
      expectedBalancePaise: total,
      cachedBalancePaise: wallet.balancePaise,
      expectedHeldPaise: totals?.heldTotal ?? 0,
      cachedHeldPaise: wallet.heldPaise,
      expectedSequence: wallet.lastLedgerSequence,
      entryCount: count,
      matches:
        total === wallet.balancePaise &&
        (totals?.heldTotal ?? 0) === wallet.heldPaise &&
        wallet.heldPaise <= wallet.balancePaise &&
        count === wallet.lastLedgerSequence &&
        (count === 0 || (min === 1 && max === wallet.lastLedgerSequence)),
    };
  }
}

/** Mongoose casts string ObjectIds in queries but not in aggregation pipelines. */
function mongoAggregationScope(filter: ReturnType<typeof scopeToActor>): Record<string, unknown> {
  if ('$and' in filter && Array.isArray(filter.$and)) {
    return {
      $and: filter.$and.map((clause) => {
        if (
          typeof clause === 'object' &&
          clause !== null &&
          'partnerId' in clause &&
          typeof clause.partnerId === 'string' &&
          Types.ObjectId.isValid(clause.partnerId)
        ) {
          return { ...clause, partnerId: new Types.ObjectId(clause.partnerId) };
        }
        return clause;
      }),
    };
  }
  return filter;
}

function replayOrConflict(
  entry: LedgerEntry,
  payloadHash: string,
): { entry: LedgerEntry; replayed: boolean } {
  if (entry.payloadHash !== payloadHash) throw new Error('IDEMPOTENCY_KEY_REUSED');
  return { entry, replayed: true };
}

function validatePost(actor: Actor, input: LedgerPostInput): void {
  if (!actor?.userId || !Types.ObjectId.isValid(actor.userId))
    throw new TypeError('An authenticated Actor is required');
  if (!Types.ObjectId.isValid(input.walletId)) throw new Error('WALLET_NOT_FOUND');
  if (!ledgerEntryTypes.includes(input.type)) throw new Error('INVALID_LEDGER_ENTRY_TYPE');
  const heldDelta = input.heldDeltaPaise ?? 0;
  if (!Number.isSafeInteger(input.amountPaise) || !Number.isSafeInteger(heldDelta))
    throw new Error('INVALID_LEDGER_AMOUNT');
  if (
    (input.type === 'hold' && (input.amountPaise !== 0 || heldDelta <= 0)) ||
    (input.type === 'hold_release' && (input.amountPaise !== 0 || heldDelta >= 0)) ||
    (input.type === 'order_debit' && (input.amountPaise >= 0 || heldDelta > 0)) ||
    (!['hold', 'hold_release', 'order_debit'].includes(input.type) &&
      (input.amountPaise === 0 || heldDelta !== 0))
  )
    throw new Error('INVALID_LEDGER_ENTRY');
  if (
    input.referenceType.trim().length < 1 ||
    input.referenceType.trim().length > 80 ||
    input.referenceId.trim().length < 1 ||
    input.referenceId.trim().length > 160 ||
    input.idempotencyKey.length < 16 ||
    input.idempotencyKey.length > 200 ||
    input.memo.trim().length < 1 ||
    input.memo.trim().length > 500
  )
    throw new Error('INVALID_LEDGER_ENTRY');
}

function isDuplicateKey(error: unknown): boolean {
  return (
    error instanceof mongoose.mongo.MongoServerError &&
    (error.code === 11000 || error.code === 11001)
  );
}

function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}
