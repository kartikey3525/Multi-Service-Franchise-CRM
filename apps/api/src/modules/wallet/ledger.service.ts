import type { Actor } from '../identity/actor.js';
import { MongooseLedgerRepository, type LedgerPostInput } from './ledger.repository.js';
import type { ClientSession } from 'mongoose';

/** All wallet balance mutations pass through the transactional ledger repository. */
export class LedgerService {
  constructor(private readonly repository: MongooseLedgerRepository) {}

  initializeWallet(actor: Actor, partnerId?: string, session?: ClientSession) {
    return this.repository.createWallet(actor, partnerId, session);
  }

  post(actor: Actor, input: LedgerPostInput) {
    return this.repository.post(actor, input);
  }

  postInTransaction(actor: Actor, input: LedgerPostInput, session: ClientSession) {
    return this.repository.post(actor, input, session);
  }

  hold(
    actor: Actor,
    input: Omit<LedgerPostInput, 'type' | 'amountPaise' | 'heldDeltaPaise'> & {
      amountPaise: number;
    },
  ) {
    return this.repository.post(actor, {
      ...input,
      type: 'hold',
      amountPaise: 0,
      heldDeltaPaise: input.amountPaise,
    });
  }

  releaseHold(
    actor: Actor,
    input: Omit<LedgerPostInput, 'type' | 'amountPaise' | 'heldDeltaPaise'> & {
      amountPaise: number;
    },
  ) {
    return this.repository.post(actor, {
      ...input,
      type: 'hold_release',
      amountPaise: 0,
      heldDeltaPaise: -input.amountPaise,
    });
  }

  convertHoldToDebit(actor: Actor, input: Omit<LedgerPostInput, 'type' | 'heldDeltaPaise'>) {
    return this.repository.post(actor, {
      ...input,
      type: 'order_debit',
      heldDeltaPaise: input.amountPaise,
    });
  }

  availableBalance(actor: Actor, walletId: string) {
    return this.repository.availableBalance(actor, walletId);
  }

  entries(actor: Actor, walletId: string) {
    return this.repository.listEntries(actor, walletId);
  }

  reconcile(actor: Actor, walletId: string) {
    return this.repository.reconcile(actor, walletId);
  }
}
