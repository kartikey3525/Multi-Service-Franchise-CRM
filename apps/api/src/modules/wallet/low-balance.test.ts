import { describe, expect, it } from 'vitest';
import { lowBalanceAlertFor } from './low-balance.service.js';

describe('low-balance alert', () => {
  it('stays inactive without a configured threshold', () => {
    expect(lowBalanceAlertFor(0, null)).toBeNull();
    expect(lowBalanceAlertFor(10_000, undefined)).toBeNull();
  });

  it('activates inclusively at the threshold using available balance', () => {
    expect(lowBalanceAlertFor(2_500, 2_500)).toEqual({
      thresholdPaise: 2_500,
      availablePaise: 2_500,
    });
    expect(lowBalanceAlertFor(2_501, 2_500)).toBeNull();
  });

  it('supports a configured zero threshold and stable repeated reads', () => {
    expect(lowBalanceAlertFor(1, 0)).toBeNull();
    const first = lowBalanceAlertFor(0, 0);
    const replay = lowBalanceAlertFor(0, 0);
    expect(first).toEqual({ thresholdPaise: 0, availablePaise: 0 });
    expect(replay).toEqual(first);
  });
});
