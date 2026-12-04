import type { ActorRepository } from './actor.js';
import { createActor } from './actor.js';
import { UserModel, UserRoleModel } from './models.js';
import { PartnerModel, PartnerUserModel } from '../partners/models.js';

export class MongooseActorRepository implements ActorRepository {
  async findActor(userId: string, kind: 'admin' | 'partner', authVersion?: number) {
    const user = await UserModel.findOne({ _id: userId, kind, status: 'active' })
      .select('_id authVersion')
      .lean()
      .exec();
    if (!user || (authVersion !== undefined && (user.authVersion ?? 0) !== authVersion))
      return null;
    const assignments = await UserRoleModel.find({ userId: user._id })
      .select('roleId')
      .lean()
      .exec();
    let partnerId: string | undefined;
    if (kind === 'partner') {
      const memberships = await PartnerUserModel.find({ userId: user._id })
        .select('partnerId')
        .lean()
        .exec();
      if (memberships.length !== 1) return null;
      partnerId = String(memberships[0]!.partnerId);
      const partner = await PartnerModel.findOne({
        _id: partnerId,
        status: { $nin: ['suspended', 'closed'] },
      })
        .select('_id')
        .lean()
        .exec();
      if (!partner) return null;
    }
    return createActor(
      { userId: String(user._id), kind },
      {
        roleIds: assignments.map(({ roleId }) => String(roleId)),
        ...(partnerId ? { partnerId } : {}),
      },
    );
  }
}
