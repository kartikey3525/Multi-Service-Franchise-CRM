import { Types } from 'mongoose';
import { UserModel } from '../identity/models.js';
import { PartnerModel, PartnerUserModel, type Partner } from './models.js';
import type { PartnerStatus } from '@crm/shared';

type PartnerTreeNode = {
  id: string;
  code: string;
  tier: string;
  status: string;
  needsReview: boolean;
  children: PartnerTreeNode[];
};

export class MongooseAdminPartnersRepository {
  async list(status: string | undefined, page: number, pageSize: number) {
    const filter: Partial<Pick<Partner, 'status'>> = status
      ? { status: status as PartnerStatus }
      : {};
    const [partners, total] = await Promise.all([
      PartnerModel.find(filter)
        .select('code parentId path tier status needsReview businessName createdAt')
        .sort({ createdAt: -1, _id: 1 })
        .skip((page - 1) * pageSize)
        .limit(pageSize)
        .lean()
        .exec(),
      PartnerModel.countDocuments(filter).exec(),
    ]);
    return {
      items: partners.map((partner) => ({
        id: String(partner._id),
        code: partner.code,
        parentId: partner.parentId ? String(partner.parentId) : null,
        tier: partner.tier,
        status: partner.status,
        needsReview: partner.needsReview,
        businessName: partner.businessName,
        createdAt: partner.createdAt,
      })),
      page,
      pageSize,
      total,
    };
  }

  async find(id: string) {
    if (!Types.ObjectId.isValid(id)) return null;
    const partner = await PartnerModel.findById(id)
      .select(
        'code parentId path tier status needsReview businessName legalType address pin state territoryId createdAt',
      )
      .lean()
      .exec();
    if (!partner) return null;
    return {
      id: String(partner._id),
      code: partner.code,
      parentId: partner.parentId ? String(partner.parentId) : null,
      path: partner.path,
      tier: partner.tier,
      status: partner.status,
      needsReview: partner.needsReview,
      businessName: partner.businessName,
      legalType: partner.legalType,
      address: partner.address,
      pin: partner.pin,
      state: partner.state,
      territoryId: partner.territoryId ? String(partner.territoryId) : null,
      createdAt: partner.createdAt,
    };
  }

  async tree() {
    const partners = await PartnerModel.find({})
      .select('code parentId tier status needsReview')
      .sort({ code: 1, _id: 1 })
      .lean()
      .exec();
    const nodes = new Map(
      partners.map((partner) => [
        String(partner._id),
        {
          id: String(partner._id),
          code: partner.code,
          tier: partner.tier,
          status: partner.status,
          needsReview: partner.needsReview,
          children: [] as PartnerTreeNode[],
        },
      ]),
    );
    const roots: PartnerTreeNode[] = [];
    for (const partner of partners) {
      const node = nodes.get(String(partner._id));
      if (!node) continue;
      const parent = partner.parentId ? nodes.get(String(partner.parentId)) : undefined;
      if (parent) parent.children.push(node);
      else roots.push(node);
    }
    return roots;
  }

  async changeStatus(id: string, status: 'suspended' | 'active') {
    if (!Types.ObjectId.isValid(id)) return null;
    const allowedFrom: PartnerStatus[] = status === 'suspended' ? ['active'] : ['suspended'];
    if (status === 'active') {
      const partner = await PartnerModel.findOne({
        _id: id,
        status: 'suspended',
        needsReview: false,
      })
        .select('_id')
        .lean()
        .exec();
      if (!partner) return null;
    }
    return PartnerModel.findOneAndUpdate(
      {
        _id: id,
        status: { $in: allowedFrom },
        ...(status === 'active' ? { needsReview: false } : {}),
      },
      { $set: { status } },
      { returnDocument: 'after', runValidators: true },
    )
      .select('code status needsReview')
      .lean()
      .exec();
  }

  async resetOwnerTwoFactor(partnerId: string) {
    if (!Types.ObjectId.isValid(partnerId)) return null;
    const owner = await PartnerUserModel.findOne({ partnerId, role: 'owner' })
      .select('userId')
      .lean()
      .exec();
    if (!owner) return null;
    const user = await UserModel.findOneAndUpdate(
      { _id: owner.userId, kind: 'partner' },
      {
        $set: { totpEnabled: false },
        $unset: { totpSecretEnc: '', recoveryCodeHashes: '' },
        $inc: { authVersion: 1 },
      },
      { returnDocument: 'after' },
    )
      .select('_id authVersion')
      .lean()
      .exec();
    return user ? { userId: String(user._id), authVersion: user.authVersion ?? 1 } : null;
  }
}
