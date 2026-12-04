import { Types, type ClientSession } from 'mongoose';
import {
  KycDocumentModel,
  PartnerApplicationModel,
  PartnerModel,
  PartnerSeatModel,
} from './models.js';
import { PlanModel } from '../billing/models.js';
import type { ApplicationStatus } from '@crm/shared';

const reviewable: ApplicationStatus[] = ['submitted', 'needs_info'];
type ApplicationDecision = Readonly<{
  before: { _id: Types.ObjectId; status: string };
  updated: {
    _id: Types.ObjectId;
    status: string;
    decisionReason?: string;
    partnerId?: Types.ObjectId;
  };
}>;

export type DraftPartnerTier = 'master_distributor' | 'distributor' | 'retailer';
const tierRank: Readonly<Record<DraftPartnerTier, number>> = {
  master_distributor: 0,
  distributor: 1,
  retailer: 2,
};

export class MongooseAdminApplicationsRepository {
  async createDraftQuote(
    id: string,
    planId: string,
    pricePaise: number,
    reviewerId: string,
    idempotencyKeyHash: string,
  ) {
    if (!Types.ObjectId.isValid(id) || !Types.ObjectId.isValid(planId))
      return { kind: 'not_found' as const };
    const plan = await PlanModel.findOne({
      _id: planId,
      active: false,
      needsReview: true,
      archivedAt: { $exists: false },
    })
      .select('_id priceMinPaise priceMaxPaise')
      .lean()
      .exec();
    if (!plan) return { kind: 'plan_not_found' as const };
    if (pricePaise < plan.priceMinPaise || pricePaise > plan.priceMaxPaise)
      return { kind: 'outside_band' as const };
    const application = await PartnerApplicationModel.findOne({
      _id: id,
      emailVerifiedAt: { $exists: true },
      status: { $in: reviewable },
    })
      .select('_id planId quotedPricePaise quoteSetBy quoteSetAt +quoteIdempotencyKeyHash')
      .lean()
      .exec();
    if (!application) return { kind: 'application_not_found' as const };
    if (application.quoteIdempotencyKeyHash) {
      if (
        application.quoteIdempotencyKeyHash === idempotencyKeyHash &&
        String(application.planId) === planId &&
        application.quotedPricePaise === pricePaise
      ) {
        return {
          kind: 'replay' as const,
          quote: {
            applicationId: id,
            planId,
            pricePaise,
            quotedBy: String(application.quoteSetBy),
            quotedAt: application.quoteSetAt,
          },
        };
      }
      return { kind: 'already_quoted' as const };
    }
    const updated = await PartnerApplicationModel.findOneAndUpdate(
      {
        _id: id,
        emailVerifiedAt: { $exists: true },
        status: { $in: reviewable },
        quoteIdempotencyKeyHash: { $exists: false },
      },
      {
        $set: {
          planId: new Types.ObjectId(planId),
          quotedPricePaise: pricePaise,
          quoteSetBy: new Types.ObjectId(reviewerId),
          quoteSetAt: new Date(),
          quoteIdempotencyKeyHash: idempotencyKeyHash,
        },
      },
      { returnDocument: 'after', runValidators: true },
    )
      .select('_id planId quotedPricePaise quoteSetBy quoteSetAt')
      .lean()
      .exec();
    if (!updated) {
      const current = await PartnerApplicationModel.findById(id)
        .select('_id planId quotedPricePaise quoteSetBy quoteSetAt +quoteIdempotencyKeyHash')
        .lean()
        .exec();
      if (
        current?.quoteIdempotencyKeyHash === idempotencyKeyHash &&
        String(current.planId) === planId &&
        current.quotedPricePaise === pricePaise
      ) {
        return {
          kind: 'replay' as const,
          quote: {
            applicationId: id,
            planId,
            pricePaise,
            quotedBy: String(current.quoteSetBy),
            quotedAt: current.quoteSetAt,
          },
        };
      }
      return { kind: 'already_quoted' as const };
    }
    return {
      kind: 'created' as const,
      quote: {
        applicationId: id,
        planId,
        pricePaise,
        quotedBy: String(updated.quoteSetBy),
        quotedAt: updated.quoteSetAt,
      },
    };
  }

  async list(status: 'submitted' | 'needs_info' | undefined, page: number, pageSize: number) {
    const filter = {
      emailVerifiedAt: { $exists: true },
      status: status ? status : { $in: reviewable },
    };
    const [items, total] = await Promise.all([
      PartnerApplicationModel.find(filter)
        .sort({ createdAt: 1, _id: 1 })
        .skip((page - 1) * pageSize)
        .limit(pageSize)
        .lean()
        .exec(),
      PartnerApplicationModel.countDocuments(filter).exec(),
    ]);
    return { items, page, pageSize, total };
  }

  async findVerified(id: string) {
    if (!Types.ObjectId.isValid(id)) return null;
    const application = await PartnerApplicationModel.findOne({
      _id: id,
      emailVerifiedAt: { $exists: true },
    })
      .lean()
      .exec();
    if (!application) return null;
    const documents = await KycDocumentModel.find({
      ownerType: 'application',
      ownerId: application._id,
    })
      .sort({ createdAt: 1, _id: 1 })
      .lean()
      .exec();
    const invitation = application.partnerSeatId
      ? await PartnerSeatModel.findById(application.partnerSeatId)
          .select('ownerPartnerId tier')
          .lean()
          .exec()
      : null;
    return { application, documents, invitation };
  }

  async findDocument(id: string, documentId: string) {
    if (!Types.ObjectId.isValid(id) || !Types.ObjectId.isValid(documentId)) return null;
    const application = await PartnerApplicationModel.exists({
      _id: id,
      emailVerifiedAt: { $exists: true },
    });
    if (!application) return null;
    return KycDocumentModel.findOne({
      _id: documentId,
      ownerType: 'application',
      ownerId: new Types.ObjectId(id),
    })
      .select('docFileKey')
      .lean()
      .exec();
  }

  async markDocumentUploaded(id: string, documentId: string): Promise<void> {
    await KycDocumentModel.updateOne(
      { _id: documentId, ownerType: 'application', ownerId: new Types.ObjectId(id) },
      { $set: { status: 'uploaded' } },
    ).exec();
  }

  async decide(
    id: string,
    reviewerId: string,
    status: 'approved' | 'rejected' | 'needs_info',
    reason?: string,
    partner?: Readonly<{ tier: DraftPartnerTier; parentId?: string }>,
    queueEmail?: (session: ClientSession) => Promise<void>,
  ): Promise<ApplicationDecision | null> {
    if (!Types.ObjectId.isValid(id) || !Types.ObjectId.isValid(reviewerId)) return null;
    const session = await PartnerApplicationModel.startSession();
    try {
      let result: ApplicationDecision | null = null;
      await session.withTransaction(async () => {
        const before = await PartnerApplicationModel.findOne({
          _id: id,
          emailVerifiedAt: { $exists: true },
          status: { $in: reviewable },
        })
          .session(session)
          .lean()
          .exec();
        if (!before) return;
        let createdPartner: { _id: Types.ObjectId } | undefined;
        if (status === 'approved') {
          if (!partner) throw new Error('APPROVAL_TIER_REQUIRED');
          const invitation = before.partnerSeatId
            ? await PartnerSeatModel.findOne({
                _id: before.partnerSeatId,
                applicationId: before._id,
                status: 'application_pending',
                expiresAt: { $gt: new Date() },
              })
                .session(session)
                .lean()
                .exec()
            : null;
          if (before.partnerSeatId && !invitation) throw new Error('INVALID_INVITATION');
          const partnerTier = invitation ? (invitation.tier as DraftPartnerTier) : partner.tier;
          const parentId = invitation ? String(invitation.ownerPartnerId) : partner.parentId;
          let parent: {
            _id: Types.ObjectId;
            path: string;
            tier: string;
            status: string;
            needsReview: boolean;
          } | null = null;
          if (parentId) {
            if (!Types.ObjectId.isValid(parentId)) throw new Error('INVALID_PARTNER_PARENT');
            parent = await PartnerModel.findOne({ _id: parentId })
              .select('_id path tier status needsReview')
              .session(session)
              .lean()
              .exec();
            if (!parent) throw new Error('INVALID_PARTNER_PARENT');
            if (invitation && (parent.status !== 'active' || parent.needsReview))
              throw new Error('INVALID_INVITATION');
            if (
              !Object.hasOwn(tierRank, parent.tier) ||
              !Object.hasOwn(tierRank, partnerTier) ||
              tierRank[parent.tier as DraftPartnerTier] >= tierRank[partnerTier]
            )
              throw new Error('INVALID_PARTNER_PARENT_TIER');
          } else if (partnerTier !== 'master_distributor') {
            throw new Error('PARTNER_PARENT_REQUIRED');
          }
          const code = `PAR-${before._id.toHexString().slice(-8).toUpperCase()}`;
          const [created] = await PartnerModel.create(
            [
              {
                code,
                ...(parent ? { parentId: parent._id } : {}),
                path: `${parent?.path ?? '/'}${code}/`,
                tier: partnerTier,
                status: 'pending_payment',
                needsReview: true,
                ...(before.planId ? { planId: before.planId } : {}),
                businessName: before.businessName,
                legalType: 'needs_review',
                address: `needs_review · ${before.city}`,
                pin: before.pin,
                state: before.state,
              },
            ],
            { session },
          );
          createdPartner = created;
          if (invitation) {
            const claimed = await PartnerSeatModel.updateOne(
              { _id: invitation._id, status: 'application_pending', applicationId: before._id },
              { $set: { status: 'assigned', assignedPartnerId: created!._id } },
              { session },
            ).exec();
            if (claimed.modifiedCount !== 1) throw new Error('INVALID_INVITATION');
          }
        }
        const updated = await PartnerApplicationModel.findOneAndUpdate(
          { _id: id, emailVerifiedAt: { $exists: true }, status: { $in: reviewable } },
          {
            $set: {
              status,
              reviewerId: new Types.ObjectId(reviewerId),
              ...(reason ? { decisionReason: reason } : {}),
              ...(createdPartner ? { partnerId: createdPartner._id } : {}),
            },
            ...(status === 'approved' && !reason ? { $unset: { decisionReason: '' } } : {}),
          },
          { returnDocument: 'after', runValidators: true, session },
        )
          .lean()
          .exec();
        if (!updated) return;
        await queueEmail?.(session);
        result = {
          before: { _id: before._id, status: before.status },
          updated: {
            _id: updated._id,
            status: updated.status,
            ...(updated.decisionReason ? { decisionReason: updated.decisionReason } : {}),
            ...(updated.partnerId ? { partnerId: updated.partnerId } : {}),
          },
        };
      });
      return result;
    } finally {
      await session.endSession();
    }
  }
}
