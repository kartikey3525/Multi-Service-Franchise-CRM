import { createHash, randomBytes } from 'node:crypto';
import { orderStatuses, type OrderStatus } from '@crm/shared';

export function createCustomerStatusToken(): string {
  return randomBytes(32).toString('base64url');
}

export function hashCustomerStatusToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export function safePublicEvent(eventType: string, toStatus?: string): string {
  if (toStatus && orderStatuses.includes(toStatus as OrderStatus) && toStatus !== 'draft') {
    return toStatus;
  }
  const allowed = new Set([
    'order_start',
    'order_query_raised',
    'order_query_answered',
    'order_complete',
    'order_reject',
    'order_cancel',
  ]);
  return allowed.has(eventType) ? eventType : 'update';
}
