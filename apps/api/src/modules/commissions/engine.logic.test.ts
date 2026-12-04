import { describe, expect, it } from 'vitest';
import { commissionAmountPaise } from './engine.logic.js';

describe('commission amount calculation', () => {
  it.each([
    ['flat paise', 'flat', 275, 13_579, 275],
    ['zero flat', 'flat', 0, 13_579, 0],
    ['percent basis points', 'percent', 1250, 20_000, 2500],
    ['fractional paisa floors', 'percent', 1, 5_000, 0],
    [
      'no floating point for large safe values',
      'percent',
      9999,
      8_000_000_000_000,
      7_999_200_000_000,
    ],
  ] as const)('calculates %s', (_name, type, value, base, expected) => {
    expect(commissionAmountPaise({ type, value } as never, base)).toBe(expected);
  });

  it.each([-1, 1.5, Number.MAX_SAFE_INTEGER + 1])(
    'rejects an invalid commissionable base %s',
    (base) => {
      expect(() => commissionAmountPaise({ type: 'flat', value: 1 } as never, base)).toThrow(
        'INVALID_COMMISSION_BASE',
      );
    },
  );

  it('rejects a calculated value outside safe integer paise', () => {
    expect(() =>
      commissionAmountPaise(
        { type: 'percent', value: Number.MAX_SAFE_INTEGER } as never,
        Number.MAX_SAFE_INTEGER,
      ),
    ).toThrow('COMMISSION_AMOUNT_OVERFLOW');
  });
});
