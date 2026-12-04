import { PlanModel, type Plan } from './models.js';

export type PlanDraftInput = Pick<
  Plan,
  'key' | 'name' | 'tier' | 'priceMinPaise' | 'priceMaxPaise' | 'idQuota' | 'gstRateBp'
> & { features?: Record<string, unknown> };

function toPlan(value: Plan & { _id: unknown }) {
  return {
    id: String(value._id),
    key: value.key,
    name: value.name,
    tier: value.tier,
    priceMinPaise: value.priceMinPaise,
    priceMaxPaise: value.priceMaxPaise,
    idQuota: value.idQuota,
    gstRateBp: value.gstRateBp,
    features: value.features,
    active: value.active,
    needsReview: value.needsReview,
    archivedAt: value.archivedAt ?? null,
  };
}

export class MongoosePlanRepository {
  async listPublic() {
    const plans = await PlanModel.find({
      active: true,
      needsReview: false,
      archivedAt: { $exists: false },
    })
      .select('key name tier priceMinPaise priceMaxPaise idQuota gstRateBp features')
      .sort({ priceMinPaise: 1, key: 1 })
      .lean()
      .exec();
    return plans.map((plan) => ({ ...plan, id: String(plan._id) }));
  }

  async listDrafts() {
    const plans = await PlanModel.find({}).sort({ tier: 1, key: 1 }).lean().exec();
    return plans.map(toPlan);
  }

  async find(id: string) {
    const plan = await PlanModel.findOne({ _id: id, archivedAt: { $exists: false } })
      .lean()
      .exec();
    return plan ? toPlan(plan) : null;
  }

  async createDraft(input: PlanDraftInput) {
    const plan = await PlanModel.create({
      ...input,
      features: input.features ?? {},
      active: false,
      needsReview: true,
    });
    return toPlan(plan.toObject());
  }

  async updateDraft(id: string, input: Partial<PlanDraftInput>) {
    const plan = await PlanModel.findOneAndUpdate(
      { _id: id, archivedAt: { $exists: false } },
      { $set: { ...input, active: false, needsReview: true } },
      { new: true, runValidators: true },
    )
      .lean()
      .exec();
    return plan ? toPlan(plan) : null;
  }

  async archiveDraft(id: string) {
    const plan = await PlanModel.findOneAndUpdate(
      { _id: id, archivedAt: { $exists: false } },
      { $set: { active: false, needsReview: true, archivedAt: new Date() } },
      { new: true },
    )
      .lean()
      .exec();
    return plan ? toPlan(plan) : null;
  }
}

const placeholderPlans: PlanDraftInput[] = [
  {
    key: 'retailer',
    name: 'Retailer (draft)',
    tier: 'retailer',
    priceMinPaise: 0,
    priceMaxPaise: 0,
    idQuota: null,
    gstRateBp: 0,
    features: { placeholder: true },
  },
  {
    key: 'distributor',
    name: 'Distributor (draft)',
    tier: 'distributor',
    priceMinPaise: 0,
    priceMaxPaise: 0,
    idQuota: null,
    gstRateBp: 0,
    features: { placeholder: true },
  },
  {
    key: 'master_distributor',
    name: 'Master distributor (draft)',
    tier: 'master_distributor',
    priceMinPaise: 0,
    priceMaxPaise: 0,
    idQuota: null,
    gstRateBp: 0,
    features: { placeholder: true },
  },
];

/** Insert conspicuous, disabled placeholders without overwriting owner edits. */
export async function seedPlaceholderPlans(): Promise<void> {
  for (const plan of placeholderPlans) {
    await PlanModel.updateOne(
      { key: plan.key },
      { $setOnInsert: { ...plan, active: false, needsReview: true } },
      { upsert: true },
    ).exec();
  }
}
