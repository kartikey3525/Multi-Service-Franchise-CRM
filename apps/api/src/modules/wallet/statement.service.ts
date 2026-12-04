import type { Actor } from '../identity/actor.js';
import { createTextPdf } from '../billing/invoice.service.js';
import { MongooseLedgerRepository } from './ledger.repository.js';

export type StatementFilter = Readonly<{ from?: Date; to?: Date }>;

export class PartnerWalletStatementService {
  constructor(private readonly repository = new MongooseLedgerRepository()) {}

  async get(actor: Actor, filter: StatementFilter = {}) {
    if (filter.from && filter.to && filter.from > filter.to) throw new Error('INVALID_DATE_RANGE');
    return this.repository.statement(actor, filter.from, filter.to);
  }

  async setLowBalanceThreshold(actor: Actor, thresholdPaise: number | null) {
    return this.repository.setLowBalanceThreshold(actor, thresholdPaise);
  }

  async csv(actor: Actor, filter: StatementFilter = {}) {
    const statement = await this.get(actor, filter);
    const rows = [
      ['sequence', 'date', 'type', 'reference', 'memo', 'amount_paise', 'balance_after_paise'],
      ...statement.entries.map((entry) => [
        entry.sequence,
        entry.createdAt.toISOString(),
        entry.type,
        entry.referenceType + ':' + entry.referenceId,
        entry.memo,
        entry.amountPaise,
        entry.balanceAfterPaise,
      ]),
    ];
    return rows.map((row) => row.map(csvCell).join(',')).join('\r\n') + '\r\n';
  }

  async pdf(actor: Actor, filter: StatementFilter = {}) {
    const statement = await this.get(actor, filter);
    return createTextPdf([
      'Wallet statement · INR',
      `Current balance paise: ${statement.balancePaise}`,
      `Held paise: ${statement.heldPaise}`,
      `Available paise: ${statement.availablePaise}`,
      `Opening balance paise: ${statement.openingBalancePaise}`,
      `Closing balance paise: ${statement.closingBalancePaise}`,
      `Period movement paise: ${statement.periodDeltaPaise}`,
      '',
      'Sequence | Date | Type | Reference | Amount paise | Balance after paise',
      ...statement.entries.map(
        (entry) =>
          `${entry.sequence} | ${entry.createdAt.toISOString()} | ${entry.type} | ${entry.referenceType}:${entry.referenceId} | ${entry.amountPaise} | ${entry.balanceAfterPaise}`,
      ),
    ]);
  }
}

function csvCell(value: unknown): string {
  const raw = String(value ?? '');
  const safe = /^[\s]*[=+@-]/u.test(raw) ? `'${raw}` : raw;
  return `"${safe.replaceAll('"', '""')}"`;
}
