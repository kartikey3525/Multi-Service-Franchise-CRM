import { UserModel } from '../identity/models.js';
import type { Actor } from '../identity/actor.js';

export const emailTypes = ['orders', 'support', 'kyc', 'payouts'] as const;
export type EmailType = (typeof emailTypes)[number];

const orderTemplates = new Set([
  'order_submitted',
  'order_assigned',
  'order_start',
  'order_query_raised',
  'order_query_answered',
  'order_complete',
  'order_reject',
  'order_cancel',
  'order_refunded',
]);

export function optionalEmailType(key: string): EmailType | undefined {
  if (orderTemplates.has(key)) return 'orders';
  if (key === 'support_ticket_update') return 'support';
  if (key === 'partner_kyc_expiry') return 'kyc';
  if (key === 'payout_paid') return 'payouts';
  return undefined;
}

export async function emailOptedOut(key: string, address: string) {
  const type = optionalEmailType(key);
  if (!type) return false;
  return Boolean(
    await UserModel.exists({
      email: address.trim().toLowerCase(),
      [`notificationEmail.${type}`]: false,
    }),
  );
}

export async function readEmailPreferences(actor: Actor) {
  const user = await UserModel.findOne({ _id: actor.userId, kind: actor.kind })
    .select('notificationEmail')
    .lean();
  return Object.fromEntries(
    emailTypes.map((type) => [type, user?.notificationEmail?.[type] !== false]),
  );
}

export async function writeEmailPreference(actor: Actor, type: EmailType, enabled: boolean) {
  await UserModel.updateOne(
    { _id: actor.userId, kind: actor.kind },
    { $set: { [`notificationEmail.${type}`]: enabled } },
  ).exec();
}
