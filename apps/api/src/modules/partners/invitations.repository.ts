import { createHash, randomBytes } from 'node:crypto';
import mongoose, { Types, type ClientSession } from 'mongoose';
import type { Actor } from '../identity/actor.js';
import type { EmailOutbox } from '../notifications/email.service.js';
import { PartnerModel, PartnerSeatModel } from './models.js';

const invitationTtlMs = 7 * 24 * 60 * 60_000;
const rank = { master_distributor: 0, distributor: 1, retailer: 2 } as const;
type InvitableTier = 'master_distributor' | 'distributor' | 'retailer';

export interface PartnerIdQuotaRepository {
  idQuota(planId: Types.ObjectId, session?: ClientSession): Promise<number | null>;
}

/** Reads the M3 plan contract without introducing a plan model before that milestone. */
export class MongoosePartnerIdQuotaRepository implements PartnerIdQuotaRepository {
  async idQuota(planId: Types.ObjectId, session?: ClientSession): Promise<number | null> {
    const database = mongoose.connection.db;
    if (!database) return null;
    try {
      const plan = await database
        .collection('plans')
        .findOne(
          { _id: planId, active: true, needsReview: false },
          { projection: { idQuota: 1 }, ...(session ? { session } : {}) },
        );
      return plan && Number.isSafeInteger(plan.idQuota) && plan.idQuota >= 0 ? plan.idQuota : null;
    } catch {
      return null;
    }
  }
}

export type InvitationResult = Readonly<{
  id: string;
  tier: InvitableTier;
  status: string;
  expiresAt: Date;
  created: boolean;
}>;

export class MongoosePartnerInvitationsRepository {
  constructor(
    private readonly quotas: PartnerIdQuotaRepository,
    private readonly outbox: EmailOutbox,
    private readonly appBaseUrl: string,
  ) {}

  async invite(actor: Actor, email: string, idempotencyKey: string): Promise<InvitationResult> {
    if (actor.kind !== 'partner' || !actor.partnerId || !Types.ObjectId.isValid(actor.partnerId))
      throw new Error('INVITER_NOT_ELIGIBLE');
    const ownerPartnerId = new Types.ObjectId(actor.partnerId);
    const keyHash = hash(idempotencyKey);
    const token = randomBytes(32).toString('base64url');
    const tokenHash = hash(token);
    const session = await PartnerModel.startSession();
    try {
      let result: InvitationResult | undefined;
      await session.withTransaction(async () => {
        const now = new Date();
        const owner = await PartnerModel.findById(ownerPartnerId).session(session).lean().exec();
        if (!owner || owner.status !== 'active' || owner.needsReview)
          throw new Error('INVITER_NOT_ELIGIBLE');
        const tier =
          owner.tier === 'master_distributor'
            ? 'distributor'
            : owner.tier === 'distributor'
              ? 'retailer'
              : null;
        if (!tier) throw new Error('INVITER_NOT_ELIGIBLE');

        const expired = await PartnerSeatModel.find({
          ownerPartnerId,
          status: { $in: ['invited', 'application_pending'] },
          expiresAt: { $lte: now },
        })
          .select('_id')
          .session(session)
          .lean()
          .exec();
        if (expired.length) {
          const expiredIds = expired.map(({ _id }) => _id);
          await PartnerSeatModel.updateMany(
            { _id: { $in: expiredIds }, status: { $in: ['invited', 'application_pending'] } },
            { $set: { status: 'expired' } },
            { session },
          ).exec();
          await PartnerModel.updateOne(
            { _id: ownerPartnerId },
            { $inc: { seatsReserved: -expired.length } },
            { session },
          ).exec();
        }

        const existing = await PartnerSeatModel.findOne({
          ownerPartnerId,
          idempotencyKeyHash: keyHash,
        })
          .session(session)
          .lean()
          .exec();
        if (existing) {
          if (existing.inviteEmail !== email) throw new Error('IDEMPOTENCY_KEY_REUSED');
          result = {
            id: String(existing._id),
            tier: existing.tier as InvitableTier,
            status: existing.status,
            expiresAt: existing.expiresAt ?? now,
            created: false,
          };
          return;
        }

        if (!owner.planId) throw new Error('PLAN_QUOTA_UNAVAILABLE');
        const quota = await this.quotas.idQuota(owner.planId, session);
        if (quota === null) throw new Error('PLAN_QUOTA_UNAVAILABLE');
        const reserved = await PartnerModel.updateOne(
          {
            _id: ownerPartnerId,
            status: 'active',
            needsReview: false,
            $expr: { $lt: [{ $ifNull: ['$seatsReserved', 0] }, quota] },
          },
          { $inc: { seatsReserved: 1 } },
          { session },
        ).exec();
        if (reserved.modifiedCount !== 1) throw new Error('SEAT_QUOTA_EXHAUSTED');

        const expiresAt = new Date(now.getTime() + invitationTtlMs);
        let seat = await PartnerSeatModel.findOneAndUpdate(
          { ownerPartnerId, status: 'available', tier },
          {
            $set: {
              status: 'invited',
              inviteEmail: email,
              inviteTokenHash: tokenHash,
              idempotencyKeyHash: keyHash,
              quotaSnapshot: quota,
              expiresAt,
            },
          },
          { returnDocument: 'after', session, sort: { quotaSlot: 1 } },
        )
          .lean()
          .exec();
        if (!seat) {
          const createdSeats = await PartnerSeatModel.create(
            [
              {
                ownerPartnerId,
                status: 'invited',
                path: owner.path,
                tier,
                inviteEmail: email,
                inviteTokenHash: tokenHash,
                idempotencyKeyHash: keyHash,
                quotaSnapshot: quota,
                expiresAt,
              },
            ],
            { session },
          );
          seat = createdSeats[0] ?? null;
        }
        if (!seat) throw new Error('INVITATION_SEAT_CREATE_FAILED');
        const inviteLink = new URL(`/apply?invite=${encodeURIComponent(token)}`, this.appBaseUrl);
        await this.outbox.enqueue(
          email,
          'partner_invitation',
          {
            inviteLink: inviteLink.toString(),
            tier: tier.replaceAll('_', ' '),
          },
          session,
        );
        result = { id: String(seat!._id), tier, status: 'invited', expiresAt, created: true };
      });
      if (!result) throw new Error('INVITATION_FAILED');
      return result;
    } catch (error) {
      if (error && typeof error === 'object' && 'code' in error && error.code === 11000) {
        const existing = await PartnerSeatModel.findOne({
          ownerPartnerId,
          idempotencyKeyHash: keyHash,
        })
          .lean()
          .exec();
        if (existing) {
          if (existing.inviteEmail !== email) throw new Error('IDEMPOTENCY_KEY_REUSED');
          return {
            id: String(existing._id),
            tier: existing.tier as InvitableTier,
            status: existing.status,
            expiresAt: existing.expiresAt ?? new Date(),
            created: false,
          };
        }
      }
      throw error;
    } finally {
      await session.endSession();
    }
  }
}

export function hashInvitationValue(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

function hash(value: string): string {
  return hashInvitationValue(value);
}

export const partnerTierRank = rank;
