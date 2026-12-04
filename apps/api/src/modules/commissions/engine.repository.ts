import mongoose, { Types, type ClientSession } from 'mongoose';
import { scopeToActor, type Actor } from '../identity/actor.js';
import { PartnerModel } from '../partners/models.js';
import { ServiceModel } from '../catalogue/models.js';
import type { Order } from '../orders/models.js';
import { LedgerService } from '../wallet/ledger.service.js';
import { MongooseLedgerRepository } from '../wallet/ledger.repository.js';
import { WalletModel } from '../wallet/models.js';
import { CommissionEntryModel, CommissionRuleModel } from './models.js';
import { commissionAmountPaise } from './engine.logic.js';
import { resolveCommissionRules, type CommissionRuleCandidate } from './resolution.logic.js';

type CommissionApproval = Readonly<{
  approved?: boolean;
  approvedBy?: unknown;
  approvedAt?: unknown;
  commissionableBase?: string;
  activeRuleIds?: unknown;
}>;

function adminScope<T extends Record<string, unknown>>(filter: T, actor: Actor): T {
  if (actor.kind !== 'admin') throw new Error('COMMISSION_ADMIN_ACTOR_REQUIRED');
  return scopeToActor(filter, actor) as T;
}

function approvedCommissionSetting(
  value: CommissionApproval | null,
  asOf: Date,
): value is CommissionApproval {
  return Boolean(
    value?.approved === true &&
    value.approvedBy &&
    Types.ObjectId.isValid(String(value.approvedBy)) &&
    value.approvedAt instanceof Date &&
    Number.isFinite(value.approvedAt.getTime()) &&
    value.approvedAt.getTime() <= asOf.getTime() &&
    value.commissionableBase === 'service_price_ex_tax' &&
    Array.isArray(value.activeRuleIds) &&
    value.activeRuleIds.length > 0 &&
    new Set(value.activeRuleIds.map(String)).size === value.activeRuleIds.length &&
    value.activeRuleIds.every((id) => Types.ObjectId.isValid(String(id))),
  );
}

/** Repository boundary for transaction-bound commission credits and reversals. */
export class MongooseCommissionEngineRepository {
  private readonly ledger: LedgerService;

  constructor(
    private readonly enabled = false,
    ledger = new MongooseLedgerRepository(),
  ) {
    this.ledger = new LedgerService(ledger);
  }

  async creditForCompletedOrder(
    actor: Actor,
    order: Order & { _id: Types.ObjectId },
    session: ClientSession,
    asOf = new Date(),
  ) {
    if (!this.enabled) return { count: 0 };
    if (actor.kind !== 'admin') throw new Error('COMMISSION_ADMIN_ACTOR_REQUIRED');
    const db = mongoose.connection.db;
    if (!db) throw new Error('COMMISSION_DATABASE_UNAVAILABLE');
    const setting = (await db
      .collection('settings')
      .findOne(
        { key: 'oa04_commission_terms', approved: true },
        { session },
      )) as CommissionApproval | null;
    if (!approvedCommissionSetting(setting, asOf)) throw new Error('COMMISSION_RULES_CLOSED');

    const approvedRuleIds = (setting.activeRuleIds as unknown[]).map(
      (id) => new Types.ObjectId(String(id)),
    );
    const rules = (await CommissionRuleModel.find(
      adminScope({ _id: { $in: approvedRuleIds }, active: true }, actor),
    )
      .session(session)
      .lean()
      .exec()) as unknown as (CommissionRuleCandidate & { _id: Types.ObjectId })[];
    if (rules.length !== approvedRuleIds.length) throw new Error('COMMISSION_RULES_CLOSED');
    const service = await ServiceModel.findOne(
      adminScope({ _id: order.serviceId, active: true, needsReview: false }, actor),
    )
      .session(session)
      .lean()
      .exec();
    if (!service) throw new Error('COMMISSION_SERVICE_NOT_ELIGIBLE');

    const chain = await this.activePartnerChain(actor, order.partnerId, session);
    const serviceId = String(order.serviceId);
    const categoryId = String(service.categoryId);
    const planId = chain[0]?.planId ? String(chain[0].planId) : undefined;
    const basePaise = order.pricePaise;
    if (!Number.isSafeInteger(basePaise) || basePaise < 0)
      throw new Error('INVALID_COMMISSION_BASE');

    let count = 0;
    for (let level = 0; level < chain.length; level += 1) {
      const recipient = chain[level];
      if (!recipient) continue;
      const resolved = resolveCommissionRules(
        rules.map((rule) => ({ ...rule, id: String(rule._id) })),
        {
          serviceId,
          categoryId,
          planId,
          tier: recipient.tier,
          asOf,
        },
      ).find((item) => item.level === level);
      if (!resolved) continue;
      const amountPaise = commissionAmountPaise(resolved.rule, basePaise);
      if (amountPaise === 0) continue;

      const existing = await CommissionEntryModel.findOne(
        adminScope({ orderId: order._id, partnerId: recipient._id, level }, actor),
      )
        .session(session)
        .lean()
        .exec();
      if (existing) {
        if (
          String(existing.ruleId) !== resolved.rule.id ||
          existing.amountPaise !== amountPaise ||
          existing.status !== 'earned' ||
          !existing.ledgerEntryId
        )
          throw new Error('COMMISSION_ENTRY_CONFLICT');
        count += 1;
        continue;
      }

      const [entry] = await CommissionEntryModel.create(
        [
          {
            orderId: order._id,
            partnerId: recipient._id,
            ruleId: new Types.ObjectId(resolved.rule.id),
            level,
            amountPaise,
            status: 'earned',
          },
        ],
        { session },
      );
      if (!entry) throw new Error('COMMISSION_ENTRY_CREATE_FAILED');
      const wallet = await WalletModel.findOne(scopeToActor({ partnerId: recipient._id }, actor))
        .session(session)
        .lean()
        .exec();
      if (!wallet) throw new Error('COMMISSION_WALLET_NOT_FOUND');
      const posted = await this.ledger.postInTransaction(
        actor,
        {
          walletId: String(wallet._id),
          type: 'commission',
          amountPaise,
          referenceType: 'commission',
          referenceId: String(entry._id),
          idempotencyKey: `commission:${order._id}:${recipient._id}:${level}`,
          memo: 'Completed order commission credit',
        },
        session,
      );
      await CommissionEntryModel.updateOne(
        adminScope({ _id: entry._id, status: 'earned' }, actor),
        { $set: { ledgerEntryId: posted.entry._id } },
        { session },
      ).exec();
      count += 1;
    }
    return { count };
  }

  async reverseForRefund(actor: Actor, orderId: Types.ObjectId, session: ClientSession) {
    if (actor.kind !== 'admin') throw new Error('COMMISSION_ADMIN_ACTOR_REQUIRED');
    const entries = await CommissionEntryModel.find(
      adminScope({ orderId, status: { $in: ['earned', 'paid'] as const } }, actor),
    )
      .sort({ level: 1, _id: 1 })
      .session(session)
      .lean()
      .exec();
    let count = 0;
    for (const entry of entries) {
      if (entry.status === 'paid') throw new Error('COMMISSION_ALREADY_PAID');
      if (!entry.ledgerEntryId) throw new Error('COMMISSION_LEDGER_LINK_MISSING');
      const wallet = await WalletModel.findOne(scopeToActor({ partnerId: entry.partnerId }, actor))
        .session(session)
        .lean()
        .exec();
      if (!wallet) throw new Error('COMMISSION_WALLET_NOT_FOUND');
      const posted = await this.ledger.postInTransaction(
        actor,
        {
          walletId: String(wallet._id),
          type: 'commission_reversal',
          amountPaise: -entry.amountPaise,
          referenceType: 'commission',
          referenceId: String(entry._id),
          idempotencyKey: `commission-refund:${orderId}:${entry.partnerId}:${entry.level}`,
          memo: 'Refund commission reversal',
        },
        session,
      );
      const updated = await CommissionEntryModel.updateOne(
        scopeToActor({ _id: entry._id, status: 'earned' }, actor),
        { $set: { status: 'reversed', reversalLedgerEntryId: posted.entry._id } },
        { session },
      ).exec();
      if (updated.modifiedCount !== 1) throw new Error('COMMISSION_ENTRY_CONFLICT');
      count += 1;
    }
    return { count };
  }

  private async activePartnerChain(
    actor: Actor,
    partnerId: Types.ObjectId,
    session: ClientSession,
  ) {
    const chain: Array<{
      _id: Types.ObjectId;
      parentId?: Types.ObjectId;
      planId?: Types.ObjectId;
      tier: string;
    }> = [];
    const visited = new Set<string>();
    let nextId: Types.ObjectId | undefined = partnerId;
    while (nextId) {
      const key = String(nextId);
      if (visited.has(key) || chain.length >= 100)
        throw new Error('COMMISSION_PARTNER_TREE_INVALID');
      visited.add(key);
      const partner = await PartnerModel.findOne(
        adminScope({ _id: nextId, status: 'active' as const, needsReview: false }, actor),
      )
        .select('_id parentId planId tier')
        .session(session)
        .lean()
        .exec();
      if (!partner) throw new Error('COMMISSION_PARTNER_NOT_ELIGIBLE');
      chain.push(partner);
      nextId = partner.parentId;
    }
    return chain;
  }
}
