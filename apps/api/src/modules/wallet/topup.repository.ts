import { Types, type Model } from 'mongoose';
import { scopeToActor, type Actor } from '../identity/actor.js';
import { TopupRequestModel, type TopupRequest } from './models.js';

export type TopupDraft = Readonly<{
  partnerId: string;
  amountPaise: number;
  paidOn: Date;
  reference: string;
  proofFileKey: string;
  proofContentType: TopupRequest['proofContentType'];
  proofSize: number;
}>;

export class MongooseTopupRepository {
  constructor(private readonly model: Model<TopupRequest> = TopupRequestModel) {}

  async create(actor: Actor, input: TopupDraft) {
    assertPartnerScope(actor, input.partnerId);
    const request = await this.model.create({
      ...input,
      partnerId: new Types.ObjectId(input.partnerId),
    });
    if (!request) throw new Error('TOPUP_REQUEST_CREATE_FAILED');
    return {
      _id: request._id,
      amountPaise: request.amountPaise,
      paidOn: request.paidOn,
      reference: request.reference,
      proofStatus: request.proofStatus,
      status: request.status,
    };
  }

  async pendingUpload(actor: Actor, requestId: string) {
    if (!actor?.partnerId || !Types.ObjectId.isValid(requestId)) return null;
    return this.model
      .findOne(
        scopeToActor(
          { _id: new Types.ObjectId(requestId), proofStatus: 'pending_upload', status: 'pending' },
          actor,
        ) as unknown as Parameters<Model<TopupRequest>['findOne']>[0],
      )
      .select('_id proofFileKey')
      .lean()
      .exec();
  }

  async complete(actor: Actor, requestId: string) {
    if (!actor?.partnerId || !Types.ObjectId.isValid(requestId)) return false;
    const result = await this.model
      .updateOne(
        scopeToActor(
          { _id: new Types.ObjectId(requestId), proofStatus: 'pending_upload', status: 'pending' },
          actor,
        ) as unknown as Parameters<Model<TopupRequest>['updateOne']>[0],
        { $set: { proofStatus: 'uploaded' } },
      )
      .exec();
    return result.modifiedCount === 1;
  }

  async list(actor: Actor) {
    if (!actor?.partnerId) throw new Error('WALLET_SCOPE_REQUIRED');
    return this.model
      .find(scopeToActor({}, actor) as Parameters<Model<TopupRequest>['find']>[0])
      .select('-proofFileKey')
      .sort({ createdAt: -1, _id: -1 })
      .lean()
      .exec();
  }
}

function assertPartnerScope(actor: Actor, partnerId: string): void {
  if (!actor?.userId || actor.kind !== 'partner' || !actor.partnerId) throw new Error('FORBIDDEN');
  if (actor.partnerId !== partnerId) throw new Error('WALLET_SCOPE_DENIED');
  if (!Types.ObjectId.isValid(partnerId)) throw new Error('WALLET_SCOPE_REQUIRED');
}
