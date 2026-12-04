export const permissionKeys = [
  'applications.view',
  'applications.review',
  'partners.view',
  'partners.create',
  'partners.update',
  'partners.suspend',
  'partners.approve',
  'users.view',
  'users.manage',
  'roles.manage',
  'audit.view',
  'plans.view',
  'plans.manage',
  'invoices.view',
  'invoices.manage',
  'wallet.view',
  'wallet.topup',
  'wallet.approve',
  'wallet.adjust',
  'services.view',
  'services.manage',
  'orders.create',
  'orders.view',
  'orders.assign',
  'orders.process',
  'orders.status_link.manage',
  'orders.refund',
  'customers.view',
  'customers.manage',
  'leads.view',
  'leads.manage',
  'commissions.view',
  'commissions.manage',
  'payouts.view',
  'payouts.manage',
  'support.view',
  'support.manage',
  'reports.view',
  'content.manage',
  'settings.manage',
  'files.manage',
] as const;

export type PermissionKey = (typeof permissionKeys)[number];

export const partnerStatuses = ['pending_payment', 'active', 'suspended', 'closed'] as const;
export type PartnerStatus = (typeof partnerStatuses)[number];

export const applicationStatuses = ['submitted', 'needs_info', 'approved', 'rejected'] as const;
export type ApplicationStatus = (typeof applicationStatuses)[number];

export const orderStatuses = [
  'draft',
  'submitted',
  'assigned',
  'in_process',
  'query',
  'completed',
  'rejected',
  'cancelled',
  'refunded',
] as const;
export type OrderStatus = (typeof orderStatuses)[number];

export const topUpStatuses = ['requested', 'approved', 'rejected', 'credited'] as const;
export type TopUpStatus = (typeof topUpStatuses)[number];

export type Money = Readonly<{ paise: number }>;

export type GstSplit = Readonly<{
  cgstPaise: number;
  sgstPaise: number;
  igstPaise: number;
  totalPaise: number;
}>;

export function money(paise: number): Money {
  if (!Number.isSafeInteger(paise)) {
    throw new TypeError('Money must be a safe integer number of paise');
  }
  return Object.freeze({ paise });
}

function roundedTaxPaise(taxablePaise: number, rateBasisPoints: number): number {
  if (!Number.isSafeInteger(taxablePaise)) {
    throw new TypeError('Taxable amount must be a safe integer number of paise');
  }
  if (!Number.isSafeInteger(rateBasisPoints) || rateBasisPoints < 0) {
    throw new RangeError('GST rate must be a non-negative integer number of basis points');
  }

  const numerator = BigInt(taxablePaise) * BigInt(rateBasisPoints);
  const denominator = 10_000n;
  const sign = numerator < 0n ? -1n : 1n;
  const absoluteNumerator = numerator < 0n ? -numerator : numerator;
  const rounded = (absoluteNumerator + denominator / 2n) / denominator;
  const result = Number(sign * rounded);
  if (!Number.isSafeInteger(result)) {
    throw new RangeError('GST result exceeds the safe integer range');
  }
  return result;
}

/** Calculate GST to the nearest paisa, with an exact half paise rounded away from zero. */
export function splitGst(taxable: Money, rateBasisPoints: number, intrastate: boolean): GstSplit {
  const totalPaise = roundedTaxPaise(taxable.paise, rateBasisPoints);
  if (!intrastate) {
    return Object.freeze({ cgstPaise: 0, sgstPaise: 0, igstPaise: totalPaise, totalPaise });
  }

  // When the total is an odd paise, assign the remainder to SGST.
  const sign = totalPaise < 0 ? -1 : 1;
  const half = Math.floor(Math.abs(totalPaise) / 2);
  const cgstPaise = sign * half;
  const sgstPaise = totalPaise - cgstPaise;
  return Object.freeze({ cgstPaise, sgstPaise, igstPaise: 0, totalPaise });
}
export { formFieldSchema, serviceFormSchema } from './forms.js';
export type { ServiceFormField, ServiceFormSchema } from './forms.js';
