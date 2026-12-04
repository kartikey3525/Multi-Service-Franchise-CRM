import { Types } from 'mongoose';
import { CommissionRuleModel, type CommissionRule } from './models.js';
import { scopeToActor, type Actor } from '../identity/actor.js';

export type CommissionRuleDraft = Omit<CommissionRule, 'active'>;

function dto(rule: CommissionRule & { _id: unknown; createdAt?: Date; updatedAt?: Date }) {
  return {
    id: String(rule._id),
    scope: rule.scope,
    ...(rule.serviceId ? { serviceId: String(rule.serviceId) } : {}),
    ...(rule.categoryId ? { categoryId: String(rule.categoryId) } : {}),
    ...(rule.planId ? { planId: String(rule.planId) } : {}),
    ...(rule.tier ? { tier: rule.tier } : {}),
    type: rule.type,
    value: rule.value,
    uplineLevel: rule.uplineLevel,
    priority: rule.priority,
    active: false,
    validFrom: rule.validFrom ?? null,
    validTo: rule.validTo ?? null,
    createdAt: rule.createdAt ?? null,
    updatedAt: rule.updatedAt ?? null,
  };
}

export class MongooseCommissionAdminRepository {
  async list(actor: Actor) {
    const filter = scopeToActor({}, actor);
    const rows = await CommissionRuleModel.find({ $and: [filter, { active: false }] })
      .sort({ createdAt: -1, _id: 1 })
      .lean()
      .exec();
    return rows.map((row) => dto({ ...row, active: false } as CommissionRule & { _id: unknown }));
  }

  async create(actor: Actor, value: CommissionRuleDraft) {
    const filter = scopeToActor({}, actor);
    if ('$and' in filter) throw new TypeError('Admin Actor is required');
    const created = await CommissionRuleModel.create([{ ...value, active: false }]);
    const saved = created[0];
    if (!saved) throw new Error('COMMISSION_RULE_CREATE_FAILED');
    return dto(saved.toObject() as CommissionRule & { _id: unknown });
  }

  async update(actor: Actor, id: string, value: Partial<CommissionRuleDraft>) {
    const filter = scopeToActor({ _id: new Types.ObjectId(id) }, actor);
    if ('$and' in filter) throw new TypeError('Admin Actor is required');
    const updated = await CommissionRuleModel.findOneAndUpdate(
      { $and: [filter, { active: false }] },
      { $set: { ...value, active: false } },
      { new: true, runValidators: true },
    )
      .lean()
      .exec();
    return updated ? dto({ ...updated, active: false } as CommissionRule & { _id: unknown }) : null;
  }

  async previewCandidates(
    actor: Actor,
    input: {
      serviceId?: string | undefined;
      categoryId?: string | undefined;
      planId?: string | undefined;
      tier: string;
    },
  ) {
    const filter = scopeToActor({ active: false }, actor);
    if ('$and' in filter) throw new TypeError('Admin Actor is required');
    const query: Record<string, unknown>[] = [{ scope: 'tier', tier: input.tier }];
    if (input.serviceId)
      query.push({ scope: 'service', serviceId: new Types.ObjectId(input.serviceId) });
    if (input.categoryId)
      query.push({ scope: 'category', categoryId: new Types.ObjectId(input.categoryId) });
    if (input.planId) query.push({ scope: 'plan', planId: new Types.ObjectId(input.planId) });
    const rows = await CommissionRuleModel.find({ $and: [filter, { $or: query }] })
      .lean()
      .exec();
    return rows.map((row) => ({
      ...row,
      active: false,
      id: String(row._id),
    })) as (CommissionRule & { id: string })[];
  }
}
