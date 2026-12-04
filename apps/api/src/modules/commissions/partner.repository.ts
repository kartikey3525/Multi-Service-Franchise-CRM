import mongoose, { Types } from 'mongoose';
import { scopeToActor, type Actor } from '../identity/actor.js';
import { OrderModel } from '../orders/models.js';
import { PartnerModel } from '../partners/models.js';
import { LedgerEntryModel, WalletModel } from '../wallet/models.js';
import { CommissionEntryModel, CommissionRuleModel, type CommissionEntry } from './models.js';

const uplineRank: Record<string, number> = { master_distributor: 0, distributor: 1, retailer: 2 };
const commissionLedgerTypes = ['commission', 'commission_reversal'] as const;
const maximumRows = 5_000;

function escapeRegExp(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
}

function approvalIsValid(value: Record<string, unknown> | null, asOf: Date) {
  return Boolean(
    value?.approved === true &&
    value.needsReview === false &&
    Types.ObjectId.isValid(String(value.approvedBy ?? '')) &&
    value.approvedAt instanceof Date &&
    value.approvedAt.getTime() <= asOf.getTime() &&
    value.commissionableBase === 'service_price_ex_tax' &&
    Array.isArray(value.activeRuleIds) &&
    value.activeRuleIds.length > 0 &&
    value.activeRuleIds.every((id) => Types.ObjectId.isValid(String(id))) &&
    new Set(value.activeRuleIds.map(String)).size === value.activeRuleIds.length,
  );
}

function safeTotal(values: readonly number[]) {
  const sum = values.reduce((total, value) => total + BigInt(value), 0n);
  if (sum > BigInt(Number.MAX_SAFE_INTEGER) || sum < BigInt(Number.MIN_SAFE_INTEGER))
    throw new Error('COMMISSION_TOTAL_OVERFLOW');
  return Number(sum);
}

export type CommissionMonth = Readonly<{
  month: string;
  creditTotalPaise: number;
  reversalTotalPaise: number;
  netPaise: number;
  rows: readonly Readonly<{
    orderNumber: string;
    orderStatus: string;
    level: number;
    amountPaise: number;
    entryStatus: CommissionEntry['status'];
    ledgerType: (typeof commissionLedgerTypes)[number];
    postedAt: Date;
  }>[];
  canViewDownline: boolean;
}>;

export type AnnualCommissionSummary = Readonly<{
  financialYear: string;
  creditTotalPaise: number;
  reversalTotalPaise: number;
  netPaise: number;
  months: readonly Readonly<{
    month: string;
    creditPaise: number;
    reversalPaise: number;
    netPaise: number;
  }>[];
}>;

export class MongoosePartnerCommissionRepository {
  constructor(private readonly enabled = false) {}

  async month(actor: Actor, month: string, asOf = new Date()): Promise<CommissionMonth> {
    const { root, hierarchyIds, approval } = await this.authorizedScope(actor, asOf);
    if (!this.enabled || !approvalIsValid(approval, asOf))
      throw new Error('COMMISSION_STATEMENT_CLOSED');
    const { from, through } = monthRange(month);
    const wallet = await WalletModel.findOne(scopeToActor({ partnerId: root._id }, actor))
      .lean()
      .exec();
    if (!wallet) {
      return {
        month,
        creditTotalPaise: 0,
        reversalTotalPaise: 0,
        netPaise: 0,
        rows: [],
        canViewDownline: uplineRank[root.tier] !== undefined && uplineRank[root.tier]! < 2,
      };
    }

    const ledgerRows = await LedgerEntryModel.find(
      scopeToActor(
        {
          walletId: wallet._id,
          type: { $in: commissionLedgerTypes },
          createdAt: { $gte: from, $lt: through },
        },
        actor,
      ),
    )
      .sort({ createdAt: 1, sequence: 1 })
      .limit(maximumRows)
      .lean()
      .exec();
    const entryIds = [...new Set(ledgerRows.map((entry) => entry.referenceId))].filter(
      Types.ObjectId.isValid,
    );
    const entries = await CommissionEntryModel.find(
      scopeToActor({ _id: { $in: entryIds.map((id) => new Types.ObjectId(id)) } }, actor),
    )
      .lean()
      .exec();
    const entryById = new Map(entries.map((entry) => [String(entry._id), entry]));
    const orderIds = [...new Set(entries.map((entry) => entry.orderId.toString()))].map(
      (id) => new Types.ObjectId(id),
    );
    // The root's authenticated path is expanded once; only orders inside that tree may join a commission row.
    const orders = await OrderModel.find({
      _id: { $in: orderIds },
      partnerId: { $in: hierarchyIds },
    })
      .select('_id partnerId number status')
      .lean()
      .exec();
    const orderById = new Map(orders.map((order) => [String(order._id), order]));
    const rows = ledgerRows.flatMap((ledger) => {
      const entry = entryById.get(ledger.referenceId);
      const order = entry ? orderById.get(String(entry.orderId)) : undefined;
      if (!entry || !order || !commissionLedgerTypes.includes(ledger.type as never)) return [];
      return [
        {
          orderNumber: order.number,
          orderStatus: order.status,
          level: entry.level,
          amountPaise: ledger.amountPaise,
          entryStatus: entry.status,
          ledgerType: ledger.type as (typeof commissionLedgerTypes)[number],
          postedAt: ledger.createdAt,
        },
      ];
    });
    const creditTotalPaise = safeTotal(
      rows.filter((row) => row.ledgerType === 'commission').map((row) => row.amountPaise),
    );
    const reversalTotalPaise = safeTotal(
      rows.filter((row) => row.ledgerType === 'commission_reversal').map((row) => -row.amountPaise),
    );
    return {
      month,
      creditTotalPaise,
      reversalTotalPaise,
      netPaise: safeTotal(rows.map((row) => row.amountPaise)),
      rows,
      canViewDownline: uplineRank[root.tier] !== undefined && uplineRank[root.tier]! < 2,
    };
  }

  async annual(
    actor: Actor,
    financialYear: string,
    asOf = new Date(),
  ): Promise<AnnualCommissionSummary> {
    const { root, approval } = await this.authorizedScope(actor, asOf);
    if (!this.enabled || !approvalIsValid(approval, asOf))
      throw new Error('COMMISSION_STATEMENT_CLOSED');
    const { from, through, startYear } = financialYearRange(financialYear);
    const wallet = await WalletModel.findOne(scopeToActor({ partnerId: root._id }, actor))
      .lean()
      .exec();
    const buckets = new Map<string, number[]>();
    for (let offset = 0; offset < 12; offset += 1) {
      const month = new Date(Date.UTC(startYear, 3 + offset, 1)).toISOString().slice(0, 7);
      buckets.set(month, []);
    }
    if (wallet) {
      const ledgerRows = await LedgerEntryModel.find(
        scopeToActor(
          {
            walletId: wallet._id,
            type: { $in: commissionLedgerTypes },
            createdAt: { $gte: from, $lt: through },
          },
          actor,
        ),
      )
        .select('type amountPaise createdAt')
        .sort({ createdAt: 1, sequence: 1 })
        .lean()
        .exec();
      for (const row of ledgerRows) {
        const month = row.createdAt.toISOString().slice(0, 7);
        const bucket = buckets.get(month);
        if (bucket) bucket.push(row.amountPaise);
      }
    }
    const months = [...buckets].map(([month, movements]) => {
      const netPaise = safeTotal(movements);
      const creditPaise = safeTotal(movements.filter((amount) => amount > 0));
      const reversalPaise = safeTotal(movements.filter((amount) => amount < 0).map(Math.abs));
      return { month, creditPaise, reversalPaise, netPaise };
    });
    return {
      financialYear,
      creditTotalPaise: safeTotal(months.map((month) => month.creditPaise)),
      reversalTotalPaise: safeTotal(months.map((month) => month.reversalPaise)),
      netPaise: safeTotal(months.map((month) => month.netPaise)),
      months,
    };
  }

  async downline(actor: Actor, month: string, asOf = new Date()) {
    const { root, hierarchyIds, partnerById, approval } = await this.authorizedScope(actor, asOf);
    if (!this.enabled || !approvalIsValid(approval, asOf))
      throw new Error('COMMISSION_STATEMENT_CLOSED');
    if (uplineRank[root.tier] === undefined || uplineRank[root.tier]! >= 2)
      throw new Error('COMMISSION_DOWNLINE_FORBIDDEN');
    const { from, through } = monthRange(month);
    const descendantIds = hierarchyIds.filter((id) => String(id) !== String(root._id));
    const entries = await CommissionEntryModel.find({
      partnerId: { $in: descendantIds },
      level: 0,
      createdAt: { $gte: from, $lt: through },
    })
      .sort({ createdAt: -1, _id: -1 })
      .limit(maximumRows)
      .lean()
      .exec();
    if (!entries.length) return { month, items: [] };
    const orders = await OrderModel.find({
      _id: { $in: entries.map((entry) => entry.orderId) },
      partnerId: { $in: hierarchyIds },
    })
      .select('_id partnerId number status')
      .lean()
      .exec();
    const orderById = new Map(orders.map((order) => [String(order._id), order]));
    const rules = await CommissionRuleModel.find({
      _id: { $in: entries.map((entry) => entry.ruleId) },
    })
      .select('_id scope')
      .lean()
      .exec();
    const ruleById = new Map(rules.map((rule) => [String(rule._id), rule.scope]));
    return {
      month,
      items: entries.flatMap((entry) => {
        const partner = partnerById.get(String(entry.partnerId));
        const order = orderById.get(String(entry.orderId));
        if (!partner || !order) return [];
        const ruleScope = ruleById.get(String(entry.ruleId));
        return [
          {
            partnerCode: partner.code,
            tier: partner.tier,
            orderNumber: order.number,
            orderStatus: order.status,
            amountPaise: entry.amountPaise,
            status: entry.status,
            ruleScope: ruleScope ?? 'unknown',
            hasScopedOverride: ruleScope !== 'tier',
            createdAt: entry.createdAt ?? new Date(0),
          },
        ];
      }),
    };
  }

  private async authorizedScope(actor: Actor, asOf: Date) {
    if (actor.kind !== 'partner' || !actor.partnerId || !Types.ObjectId.isValid(actor.partnerId))
      throw new Error('FORBIDDEN');
    // The partner root is the Actor's own entity ID (rather than a row carrying partnerId).
    const root = await PartnerModel.findOne({ _id: new Types.ObjectId(actor.partnerId) })
      .select('_id path tier status needsReview')
      .lean()
      .exec();
    if (!root || root.status !== 'active' || root.needsReview)
      throw new Error('PARTNER_SCOPE_NOT_FOUND');
    const descendants = await PartnerModel.find({
      path: new RegExp(`^${escapeRegExp(root.path)}`),
      status: 'active',
      needsReview: false,
    })
      .select('_id code tier path')
      .sort({ path: 1, _id: 1 })
      .limit(5_000)
      .lean()
      .exec();
    const hierarchyIds = [...new Set([root._id, ...descendants.map((partner) => partner._id)])];
    const partnerById = new Map(descendants.map((partner) => [String(partner._id), partner]));
    const db = mongoose.connection.db;
    if (!db) throw new Error('COMMISSION_DATABASE_UNAVAILABLE');
    const approval = (await db
      .collection('settings')
      .findOne({ key: 'oa04_commission_terms' })) as Record<string, unknown> | null;
    if (!approvalIsValid(approval, asOf)) throw new Error('COMMISSION_STATEMENT_CLOSED');
    return { root, hierarchyIds, partnerById, approval };
  }
}

export function monthRange(month: string) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/u.test(month)) throw new Error('INVALID_COMMISSION_MONTH');
  const [yearText, monthText] = month.split('-');
  const year = Number(yearText);
  const monthNumber = Number(monthText);
  const from = new Date(Date.UTC(year, monthNumber - 1, 1));
  const through = new Date(Date.UTC(year, monthNumber, 1));
  return { from, through };
}

export function financialYearRange(financialYear: string) {
  const match = /^(\d{4})-(\d{2})$/u.exec(financialYear);
  if (!match) throw new Error('INVALID_COMMISSION_FINANCIAL_YEAR');
  const startYear = Number(match[1]);
  const endYear = Number(match[2]);
  if (startYear < 1900 || startYear > 9998 || endYear !== (startYear + 1) % 100)
    throw new Error('INVALID_COMMISSION_FINANCIAL_YEAR');
  return {
    startYear,
    from: new Date(Date.UTC(startYear, 3, 1)),
    through: new Date(Date.UTC(startYear + 1, 3, 1)),
  };
}

export function annualCommissionCsv(summary: AnnualCommissionSummary) {
  const lines = ['financial_year,month,credits_paise,reversals_paise,net_paise'];
  for (const month of summary.months) {
    lines.push(
      [
        summary.financialYear,
        month.month,
        month.creditPaise,
        month.reversalPaise,
        month.netPaise,
      ].join(','),
    );
  }
  lines.push(
    [
      summary.financialYear,
      'TOTAL',
      summary.creditTotalPaise,
      summary.reversalTotalPaise,
      summary.netPaise,
    ].join(','),
  );
  return `${lines.join('\r\n')}\r\n`;
}
