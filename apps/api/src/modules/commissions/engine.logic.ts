import type { CommissionRule } from './models.js';

export function commissionAmountPaise(
  rule: Pick<CommissionRule, 'type' | 'value'>,
  commissionableBasePaise: number,
) {
  if (!Number.isSafeInteger(commissionableBasePaise) || commissionableBasePaise < 0)
    throw new RangeError('INVALID_COMMISSION_BASE');
  if (!Number.isSafeInteger(rule.value) || rule.value < 0)
    throw new RangeError('INVALID_COMMISSION_VALUE');
  const amount =
    rule.type === 'flat'
      ? BigInt(rule.value)
      : (BigInt(commissionableBasePaise) * BigInt(rule.value)) / 10_000n;
  if (amount > BigInt(Number.MAX_SAFE_INTEGER)) throw new RangeError('COMMISSION_AMOUNT_OVERFLOW');
  return Number(amount);
}
