import { expect, it } from 'vitest';
import { optionalEmailType } from './preferences.js';

it('restricts preferences to optional account updates', () => {
  expect(optionalEmailType('order_complete')).toBe('orders');
  expect(optionalEmailType('support_ticket_update')).toBe('support');
  expect(optionalEmailType('partner_kyc_expiry')).toBe('kyc');
  expect(optionalEmailType('payout_paid')).toBe('payouts');
  for (const key of [
    'password_reset',
    'application_email_verification',
    'crm_customer_reminder',
    'order_unknown',
  ])
    expect(optionalEmailType(key)).toBeUndefined();
});
