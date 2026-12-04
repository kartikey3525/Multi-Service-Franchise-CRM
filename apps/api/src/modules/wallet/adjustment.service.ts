import { createHash } from 'node:crypto';
import { Types } from 'mongoose';
import type { AuditRepository } from '../audit/audit.repository.js';
import type { Actor } from '../identity/actor.js';
import type { FinanceAssignmentGate } from './topup-review.service.js';
import { MongooseFinanceAssignmentGate } from './topup-review.service.js';
import { MongooseLedgerRepository } from './ledger.repository.js';

export type WalletAdjustmentInput = Readonly<{
  partnerId: string;
  amountPaise: number;
  reason: string;
  idempotencyKey: string;
}>;

export class AdminWalletAdjustmentService {
  constructor(
    private readonly ledger = new MongooseLedgerRepository(),
    private readonly gate: FinanceAssignmentGate = new MongooseFinanceAssignmentGate(),
    private readonly audit?: AuditRepository,
  ) {}

  async adjust(actor: Actor, input: WalletAdjustmentInput) {
    if (actor.kind !== 'admin') throw new Error('FORBIDDEN');
    if (!(await this.gate.enabledFor(actor))) throw new Error('WALLET_ADJUSTMENTS_DISABLED');
    const reason = input.reason.trim();
    if (
      !Types.ObjectId.isValid(input.partnerId) ||
      !Number.isSafeInteger(input.amountPaise) ||
      input.amountPaise === 0 ||
      reason.length < 3 ||
      reason.length > 500 ||
      input.idempotencyKey.length < 16 ||
      input.idempotencyKey.length > 200
    )
      throw new Error('INVALID_WALLET_ADJUSTMENT');
    const wallet = await this.ledger.findWalletForPartner(actor, input.partnerId);
    if (!wallet) throw new Error('WALLET_NOT_FOUND');
    const idempotencyKeyHash = createHash('sha256').update(input.idempotencyKey).digest('hex');
    const result = await this.ledger.post(actor, {
      walletId: String(wallet._id),
      type: 'adjustment',
      amountPaise: input.amountPaise,
      referenceType: 'admin_adjustment',
      referenceId: idempotencyKeyHash,
      idempotencyKey: input.idempotencyKey,
      memo: reason,
    });
    if (!result.replayed && this.audit) {
      await this.audit.append({
        actorUserId: new Types.ObjectId(actor.userId),
        action: 'wallet.adjustment.posted',
        entity: 'wallet',
        entityId: String(wallet._id),
        after: {
          walletId: String(wallet._id),
          partnerId: input.partnerId,
          amountPaise: input.amountPaise,
          ledgerSequence: result.entry.sequence,
        },
      });
    }
    return {
      walletId: String(wallet._id),
      ledgerEntryId: String(result.entry._id),
      sequence: result.entry.sequence,
      replayed: result.replayed,
    };
  }
}
