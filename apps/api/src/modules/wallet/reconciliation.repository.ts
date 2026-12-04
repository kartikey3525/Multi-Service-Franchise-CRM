import { Types } from 'mongoose';
import { scopeToActor, type Actor } from '../identity/actor.js';
import { MongooseLedgerRepository } from './ledger.repository.js';
import { WalletModel, WalletReconciliationAlertModel } from './models.js';

export class MongooseWalletReconciliationRepository {
  constructor(private readonly ledger = new MongooseLedgerRepository()) {}

  async run(actor: Actor, now = new Date()) {
    if (actor.kind !== 'admin' || !actor.userId) throw new Error('FORBIDDEN');
    const wallets = await WalletModel.find(scopeToActor({}, actor)).select('_id').lean().exec();
    let mismatches = 0;
    let resolved = 0;
    for (const wallet of wallets) {
      const result = await this.ledger.reconcile(actor, String(wallet._id));
      if (!result.matches) {
        mismatches += 1;
        const filter = { walletId: new Types.ObjectId(result.walletId) };
        const update = {
          $set: {
            partnerId: wallet.partnerId,
            status: 'open',
            cachedBalancePaise: result.cachedBalancePaise,
            ledgerBalancePaise: result.expectedBalancePaise,
            cachedHeldPaise: result.cachedHeldPaise,
            ledgerHeldPaise: result.expectedHeldPaise,
            cachedSequence: result.expectedSequence,
            ledgerEntryCount: result.entryCount,
            detectedAt: now,
          },
          $unset: { resolvedAt: 1 },
        };
        try {
          await WalletReconciliationAlertModel.updateOne(filter, update, {
            upsert: true,
            runValidators: true,
          }).exec();
        } catch (error) {
          if (!isDuplicateKey(error)) throw error;
          await WalletReconciliationAlertModel.updateOne(filter, update, {
            runValidators: true,
          }).exec();
        }
      } else {
        const resultUpdate = await WalletReconciliationAlertModel.updateOne(
          { walletId: wallet._id, status: 'open' },
          { $set: { status: 'resolved', resolvedAt: now } },
          { runValidators: true },
        ).exec();
        resolved += resultUpdate.modifiedCount;
      }
    }
    return { walletsChecked: wallets.length, mismatches, resolved };
  }

  async openAlerts(actor: Actor) {
    if (actor.kind !== 'admin' || !actor.userId) throw new Error('FORBIDDEN');
    return WalletReconciliationAlertModel.find(scopeToActor({ status: 'open' as const }, actor))
      .select(
        'walletId partnerId cachedBalancePaise ledgerBalancePaise cachedHeldPaise ledgerHeldPaise cachedSequence ledgerEntryCount detectedAt',
      )
      .sort({ detectedAt: -1 })
      .limit(100)
      .lean()
      .exec();
  }
}

function isDuplicateKey(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === 11000;
}
