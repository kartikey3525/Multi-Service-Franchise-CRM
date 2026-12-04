import { describe, expect, it } from 'vitest';
import { previewCommissionRules } from './admin.logic.js';

describe('draft commission preview', () => {
  it('matches synthetic scope candidates and computes paise/basis-points without writes', () => {
    const rules = [
      {
        id: 'svc',
        scope: 'service',
        serviceId: 's1',
        type: 'percent',
        value: 1250,
        uplineLevel: 0,
        priority: 1,
        active: false,
      },
      {
        id: 'tier',
        scope: 'tier',
        tier: 'distributor',
        type: 'flat',
        value: 450,
        uplineLevel: 1,
        priority: 0,
        active: false,
      },
      {
        id: 'other',
        scope: 'tier',
        tier: 'retailer',
        type: 'flat',
        value: 900,
        uplineLevel: 0,
        priority: 9,
        active: false,
      },
    ] as never;
    expect(
      previewCommissionRules(rules, {
        servicePricePaise: 20_000,
        serviceId: 's1',
        tier: 'distributor',
      }),
    ).toEqual([
      {
        level: 0,
        candidates: [
          { ruleId: 'svc', type: 'percent', value: 1250, estimatedPaise: 2500, active: false },
        ],
      },
      {
        level: 1,
        candidates: [
          { ruleId: 'tier', type: 'flat', value: 450, estimatedPaise: 450, active: false },
        ],
      },
    ]);
  });

  it('uses only scope matches and returns an empty preview when no draft applies', () => {
    expect(previewCommissionRules([], { servicePricePaise: 1, tier: 'retailer' })).toEqual([]);
  });

  it('rejects a synthetic estimate that cannot be represented as safe integer paise', () => {
    const rules = [
      {
        id: 'large',
        scope: 'tier',
        tier: 'retailer',
        type: 'percent',
        value: 10_001,
        uplineLevel: 0,
        priority: 0,
        active: false,
      },
    ] as never;
    expect(() =>
      previewCommissionRules(rules, {
        servicePricePaise: Number.MAX_SAFE_INTEGER,
        tier: 'retailer',
      }),
    ).toThrow('COMMISSION_PREVIEW_OVERFLOW');
  });

  it('includes only rules valid at the supplied sample date (start inclusive, end exclusive)', () => {
    const rules = [
      {
        id: 'current',
        scope: 'tier',
        tier: 'retailer',
        type: 'flat',
        value: 100,
        uplineLevel: 0,
        priority: 0,
        active: false,
        validFrom: new Date('2030-01-01T00:00:00Z'),
        validTo: new Date('2030-02-01T00:00:00Z'),
      },
      {
        id: 'future',
        scope: 'tier',
        tier: 'retailer',
        type: 'flat',
        value: 200,
        uplineLevel: 0,
        priority: 0,
        active: false,
        validFrom: new Date('2030-02-02T00:00:00Z'),
      },
      {
        id: 'expired',
        scope: 'tier',
        tier: 'retailer',
        type: 'flat',
        value: 300,
        uplineLevel: 0,
        priority: 0,
        active: false,
        validTo: new Date('2030-01-31T00:00:00Z'),
      },
    ] as never;
    const result = previewCommissionRules(rules, {
      servicePricePaise: 1000,
      tier: 'retailer',
      asOf: new Date('2030-01-31T00:00:00Z'),
    });
    expect(result.flatMap(({ candidates }) => candidates.map(({ ruleId }) => ruleId))).toEqual([
      'current',
    ]);
  });
});
