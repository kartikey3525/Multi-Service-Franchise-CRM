import { RoleModel, UserRoleModel } from './models.js';
import type { PermissionResolver } from './permissions.js';
import { permissionKeys, type PermissionKey } from '@crm/shared';
import { PartnerUserModel } from '../partners/models.js';

const adminRoles = [
  { key: 'super_admin', name: 'Super admin', kind: 'admin', permissions: '*' },
  {
    key: 'kyc_reviewer',
    name: 'KYC reviewer',
    kind: 'admin',
    permissions: ['applications.view', 'applications.review', 'partners.view'],
  },
  {
    key: 'finance',
    name: 'Finance',
    kind: 'admin',
    permissions: [
      'invoices.view',
      'invoices.manage',
      'orders.refund',
      'wallet.view',
      'wallet.approve',
      'wallet.adjust',
      'payouts.view',
      'payouts.manage',
      'commissions.view',
      'payouts.view',
      'payouts.manage',
    ],
  },
  {
    key: 'processor',
    name: 'Processor',
    kind: 'admin',
    permissions: [
      'partners.view',
      'services.view',
      'orders.view',
      'orders.assign',
      'orders.process',
    ],
  },
  {
    key: 'support',
    name: 'Support',
    kind: 'admin',
    permissions: ['partners.view', 'orders.view', 'support.view', 'support.manage'],
  },
  {
    key: 'content_manager',
    name: 'Content manager',
    kind: 'admin',
    permissions: ['content.manage', 'services.view', 'services.manage'],
  },
  {
    key: 'sales',
    name: 'Sales',
    kind: 'admin',
    permissions: ['applications.view', 'partners.view', 'leads.view', 'leads.manage'],
  },
] as const;

const partnerRoles = [
  {
    key: 'master_distributor',
    name: 'Master distributor',
    kind: 'partner',
    permissions: [
      'partners.view',
      'partners.create',
      'partners.update',
      'orders.create',
      'orders.view',
      'support.view',
      'support.manage',
      'orders.status_link.manage',
      'customers.view',
      'customers.manage',
      'wallet.view',
      'wallet.topup',
      'invoices.view',
      'commissions.view',
      'payouts.view',
      'payouts.manage',
    ],
  },
  {
    key: 'distributor',
    name: 'Distributor',
    kind: 'partner',
    permissions: [
      'partners.view',
      'partners.create',
      'partners.update',
      'orders.create',
      'orders.view',
      'support.view',
      'support.manage',
      'orders.status_link.manage',
      'customers.view',
      'customers.manage',
      'wallet.view',
      'wallet.topup',
      'invoices.view',
      'commissions.view',
      'payouts.view',
      'payouts.manage',
    ],
  },
  {
    key: 'retailer',
    name: 'Retailer',
    kind: 'partner',
    permissions: [
      'partners.view',
      'orders.create',
      'orders.view',
      'support.view',
      'support.manage',
      'orders.status_link.manage',
      'wallet.view',
      'wallet.topup',
      'invoices.view',
      'commissions.view',
      'payouts.view',
      'payouts.manage',
    ],
  },
  {
    key: 'partner_staff',
    name: 'Partner staff',
    kind: 'partner',
    permissions: [
      'orders.create',
      'orders.view',
      'support.view',
      'support.manage',
      'orders.status_link.manage',
      'customers.view',
      'customers.manage',
      'wallet.view',
    ],
  },
] as const;

export const seededRoles = [...adminRoles, ...partnerRoles] as const;

export async function seedRoles(): Promise<void> {
  for (const role of seededRoles) {
    const permissions: PermissionKey[] =
      role.permissions === '*' ? [...permissionKeys] : [...role.permissions];
    await RoleModel.updateOne(
      { key: role.key },
      { $set: { name: role.name, kind: role.kind, permissions } },
      { upsert: true },
    ).exec();
  }
}

export class MongoosePermissionResolver implements PermissionResolver {
  async permissionsForUser(
    userId: string,
    kind: 'admin' | 'partner',
  ): Promise<ReadonlySet<PermissionKey>> {
    const assignments = await UserRoleModel.find({ userId }).select('roleId').lean().exec();
    if (!assignments.length) return new Set();
    const roles = await RoleModel.find({
      _id: { $in: assignments.map(({ roleId }) => roleId) },
      kind,
    })
      .select('permissions')
      .lean()
      .exec();
    const granted = new Set(roles.flatMap((role) => role.permissions));
    if (kind !== 'partner') return granted;
    const membership = await PartnerUserModel.findOne({ userId })
      .select('role staffPermissions')
      .lean()
      .exec();
    if (membership?.role !== 'staff') return granted;
    const explicit = new Set(membership.staffPermissions);
    return new Set([...granted].filter((permission) => explicit.has(permission)));
  }
}
