import { Types } from 'mongoose';
import {
  LeadActivityModel,
  LeadModel,
  type Lead,
  type LeadActivity,
  leadStages,
} from './models.js';
import { PartnerUserModel } from '../partners/models.js';
import { UserModel } from '../identity/models.js';
import { CustomerModel } from '../orders/models.js';
import { scopeToActor, type Actor } from '../identity/actor.js';

function requirePartner(actor: Actor | undefined): asserts actor is Actor & { partnerId: string } {
  if (
    !actor?.userId ||
    actor.kind !== 'partner' ||
    !actor.partnerId ||
    !Types.ObjectId.isValid(actor.partnerId)
  )
    throw new Error('PARTNER_ACTOR_REQUIRED');
}

function leadDto(row: Lead & { _id: Types.ObjectId; createdAt?: Date; updatedAt?: Date }) {
  return {
    id: String(row._id),
    source: row.source,
    name: row.name,
    mobile: row.mobile,
    email: row.email ?? null,
    serviceId: row.serviceId ? String(row.serviceId) : null,
    stage: row.stage,
    ownerUserId: row.ownerUserId ? String(row.ownerUserId) : null,
    nextFollowupAt: row.nextFollowupAt ?? null,
    notes: row.notes ?? null,
    customerId: row.customerId ? String(row.customerId) : null,
    createdAt: row.createdAt ?? null,
    updatedAt: row.updatedAt ?? null,
  };
}

export class MongooseLeadsRepository {
  async convertToCustomer(actor: Actor | undefined, leadId: string) {
    requirePartner(actor);
    const partnerId = new Types.ObjectId(actor.partnerId);
    const leadObjectId = new Types.ObjectId(leadId);
    const session = await LeadModel.db.startSession();
    let customer: { id: string; name: string; mobile: string; email: string | null } | undefined;
    try {
      await session.withTransaction(async () => {
        const lead = await LeadModel.findOne(scopeToActor({ _id: leadObjectId }, actor))
          .session(session)
          .lean()
          .exec();
        if (!lead) throw new Error('LEAD_NOT_FOUND');
        if (lead.customerId) {
          const existing = await CustomerModel.findOne(
            scopeToActor({ _id: lead.customerId }, actor),
          )
            .session(session)
            .lean()
            .exec();
          if (!existing) throw new Error('LEAD_CUSTOMER_LINK_INVALID');
          customer = {
            id: String(existing._id),
            name: existing.name,
            mobile: existing.mobile,
            email: existing.email ?? null,
          };
          return;
        }

        const mobile = lead.mobile.replace(/[\s().-]/gu, '');
        let existing = await CustomerModel.findOne(scopeToActor({ mobile }, actor))
          .sort({ createdAt: 1, _id: 1 })
          .session(session)
          .lean()
          .exec();
        if (!existing) {
          const [created] = await CustomerModel.create(
            [
              {
                partnerId,
                sourceLeadId: leadObjectId,
                name: lead.name,
                mobile,
                ...(lead.email ? { email: lead.email } : {}),
                status: 'active',
              },
            ],
            { session },
          );
          existing = created!.toObject();
        }
        const linked = await LeadModel.findOneAndUpdate(
          scopeToActor({ _id: leadObjectId, customerId: { $exists: false } }, actor),
          { $set: { customerId: existing._id, stage: 'won' } },
          { session, returnDocument: 'after', runValidators: true },
        )
          .lean()
          .exec();
        if (!linked) throw new Error('LEAD_CONVERSION_CONFLICT');
        customer = {
          id: String(existing._id),
          name: existing.name,
          mobile: existing.mobile,
          email: existing.email ?? null,
        };
      });
    } catch (error) {
      const duplicateSource =
        error && typeof error === 'object' && 'code' in error && error.code === 11000;
      const competingConversion =
        error instanceof Error && error.message === 'LEAD_CONVERSION_CONFLICT';
      if (!duplicateSource && !competingConversion) throw error;
      const lead = await LeadModel.findOne(scopeToActor({ _id: leadObjectId }, actor))
        .select('customerId')
        .lean()
        .exec();
      const replay = lead?.customerId
        ? await CustomerModel.findOne(scopeToActor({ _id: lead.customerId }, actor))
            .lean()
            .exec()
        : null;
      if (!replay) throw error;
      customer = {
        id: String(replay._id),
        name: replay.name,
        mobile: replay.mobile,
        email: replay.email ?? null,
      };
    } finally {
      await session.endSession();
    }
    if (!customer) throw new Error('LEAD_CONVERSION_RESULT_MISSING');
    return customer;
  }

  async staff(actor: Actor | undefined) {
    requirePartner(actor);
    const memberships = await PartnerUserModel.find({
      partnerId: new Types.ObjectId(actor.partnerId),
      role: 'staff',
    })
      .select('userId')
      .lean()
      .exec();
    const ids = memberships.map((item) => item.userId);
    if (!ids.length) return [];
    const users = await UserModel.find({ _id: { $in: ids }, kind: 'partner', status: 'active' })
      .select('_id name')
      .sort({ name: 1, _id: 1 })
      .lean()
      .exec();
    return users.map((user) => ({ id: String(user._id), name: user.name }));
  }

  async list(
    actor: Actor | undefined,
    filters: Readonly<{
      stage?: string | undefined;
      ownerUserId?: string | undefined;
      q?: string | undefined;
    }>,
  ) {
    requirePartner(actor);
    const filter: Record<string, unknown> = {};
    if (filters.stage && leadStages.includes(filters.stage as (typeof leadStages)[number]))
      filter.stage = filters.stage as (typeof leadStages)[number];
    if (filters.ownerUserId && Types.ObjectId.isValid(filters.ownerUserId))
      filter.ownerUserId = new Types.ObjectId(filters.ownerUserId);
    if (filters.q) {
      const escaped = filters.q.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
      filter.$or = [
        { name: { $regex: escaped, $options: 'i' } },
        { mobile: { $regex: escaped, $options: 'i' } },
        { email: { $regex: escaped, $options: 'i' } },
      ];
    }
    const rows = await LeadModel.find(scopeToActor(filter, actor))
      .sort({ createdAt: -1, _id: -1 })
      .limit(500)
      .lean()
      .exec();
    return rows.map((row) =>
      leadDto(row as Lead & { _id: Types.ObjectId; createdAt?: Date; updatedAt?: Date }),
    );
  }

  async create(
    actor: Actor | undefined,
    input: Omit<Lead, 'partnerId' | 'stage'>,
    id = new Types.ObjectId(),
  ) {
    requirePartner(actor);
    if (input.ownerUserId && !(await this.isStaff(actor, input.ownerUserId.toHexString())))
      throw new Error('LEAD_OWNER_NOT_ELIGIBLE');
    const [row] = await LeadModel.create([
      {
        _id: id,
        ...input,
        partnerId: new Types.ObjectId(actor.partnerId),
        source: input.source.trim() || 'manual',
        stage: 'new',
      },
    ]);
    return leadDto(
      row!.toObject() as Lead & { _id: Types.ObjectId; createdAt?: Date; updatedAt?: Date },
    );
  }

  async update(
    actor: Actor | undefined,
    id: string,
    input: Partial<{
      stage: Lead['stage'];
      ownerUserId: Types.ObjectId | null;
      nextFollowupAt: Date | null;
      notes: string | null;
    }>,
  ) {
    requirePartner(actor);
    if (input.ownerUserId && !(await this.isStaff(actor, input.ownerUserId.toHexString())))
      throw new Error('LEAD_OWNER_NOT_ELIGIBLE');
    const row = await LeadModel.findOneAndUpdate(
      scopeToActor({ _id: new Types.ObjectId(id) }, actor),
      { $set: input },
      { returnDocument: 'after', runValidators: true },
    )
      .lean()
      .exec();
    return row
      ? leadDto(row as Lead & { _id: Types.ObjectId; createdAt?: Date; updatedAt?: Date })
      : null;
  }

  async activities(actor: Actor | undefined, leadId: string) {
    requirePartner(actor);
    const lead = await LeadModel.findOne(scopeToActor({ _id: new Types.ObjectId(leadId) }, actor))
      .select('_id')
      .lean()
      .exec();
    if (!lead) return null;
    const rows = await LeadActivityModel.find(scopeToActor({ leadId: lead._id }, actor))
      .sort({ at: -1, _id: -1 })
      .limit(100)
      .lean()
      .exec();
    return rows.map((row) => ({ id: String(row._id), type: row.type, note: row.note, at: row.at }));
  }

  async addActivity(
    actor: Actor | undefined,
    leadId: string,
    activity: Pick<LeadActivity, 'type' | 'note' | 'at'>,
  ) {
    requirePartner(actor);
    const lead = await LeadModel.findOne(scopeToActor({ _id: new Types.ObjectId(leadId) }, actor))
      .select('_id')
      .lean()
      .exec();
    if (!lead) return null;
    const [row] = await LeadActivityModel.create([
      {
        partnerId: new Types.ObjectId(actor.partnerId),
        leadId: lead._id,
        ...activity,
        byUserId: new Types.ObjectId(actor.userId),
      },
    ]);
    return { id: String(row!._id), type: row!.type, note: row!.note, at: row!.at };
  }

  private async isStaff(actor: Actor, userId: string) {
    if (!Types.ObjectId.isValid(userId)) return false;
    const membership = await PartnerUserModel.exists({
      partnerId: new Types.ObjectId(actor.partnerId),
      userId: new Types.ObjectId(userId),
      role: 'staff',
    });
    if (!membership) return false;
    return Boolean(
      await UserModel.exists({
        _id: new Types.ObjectId(userId),
        kind: 'partner',
        status: 'active',
      }),
    );
  }
}
