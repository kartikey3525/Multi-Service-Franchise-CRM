import { Types } from 'mongoose';
import type { Actor } from '../identity/actor.js';
import { PartnerModel } from './models.js';

export type PartnerTreeNode = Readonly<{
  id: string;
  code: string;
  tier: string;
  status: string;
  needsReview: boolean;
  directChildrenCount: number;
  descendantCount: number;
  children: PartnerTreeNode[];
}>;
type MutablePartnerTreeNode = Omit<
  PartnerTreeNode,
  'directChildrenCount' | 'descendantCount' | 'children'
> & {
  children: MutablePartnerTreeNode[];
};

export class MongoosePartnerHierarchyRepository {
  async treeForActor(actor: Actor): Promise<PartnerTreeNode | null> {
    if (actor.kind !== 'partner' || !actor.partnerId || !Types.ObjectId.isValid(actor.partnerId))
      return null;
    const root = await PartnerModel.findById(actor.partnerId).lean().exec();
    if (!root || root.status === 'suspended' || root.status === 'closed') return null;
    const descendants = await PartnerModel.find({ path: new RegExp(`^${escapeRegExp(root.path)}`) })
      .sort({ path: 1, _id: 1 })
      .lean()
      .exec();
    const nodes = new Map<string, MutablePartnerTreeNode>();
    const parents = new Map<string, string>();
    const asNode = (partner: (typeof descendants)[number]): MutablePartnerTreeNode => ({
      id: String(partner._id),
      code: partner.code,
      tier: partner.tier,
      status: partner.status,
      needsReview: partner.needsReview,
      children: [],
    });
    const rootNode = asNode(root);
    nodes.set(rootNode.id, rootNode);
    for (const partner of descendants) {
      if (String(partner._id) === rootNode.id) continue;
      const node = asNode(partner);
      nodes.set(node.id, node);
      if (partner.parentId) parents.set(node.id, String(partner.parentId));
    }
    for (const [id, parentId] of parents) {
      const node = nodes.get(id);
      const parent = nodes.get(parentId);
      if (node && parent) parent.children.push(node);
    }
    const countDescendants = (node: MutablePartnerTreeNode): PartnerTreeNode => {
      const children = node.children.map(countDescendants);
      return {
        ...node,
        directChildrenCount: children.length,
        descendantCount: children.reduce((total, child) => total + 1 + child.descendantCount, 0),
        children,
      };
    };
    return countDescendants(rootNode);
  }
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
}
