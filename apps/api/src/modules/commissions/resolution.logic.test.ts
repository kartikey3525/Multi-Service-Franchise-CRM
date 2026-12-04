import { describe, expect, it } from 'vitest';
import { resolveCommissionRules } from './resolution.logic.js';
import type { CommissionRule } from './models.js';

type Candidate = CommissionRule & { id: string; createdAt: Date };

function candidate(overrides: Partial<Candidate> & Pick<Candidate, 'id' | 'scope'>): Candidate {
  return {
    type: 'flat',
    value: 100,
    uplineLevel: 0,
    priority: 0,
    active: true,
    createdAt: new Date('2030-01-01T00:00:00.000Z'),
    ...overrides,
  } as Candidate;
}

const context = {
  serviceId: 'svc-a',
  categoryId: 'cat-a',
  planId: 'plan-a',
  tier: 'retailer',
  asOf: new Date('2030-01-15T00:00:00.000Z'),
};

describe('commission rule resolution', () => {
  it.each([
    ['service over category', 'service', 'category'],
    ['service over plan', 'service', 'plan'],
    ['service over tier', 'service', 'tier'],
    ['category over plan', 'category', 'plan'],
    ['category over tier', 'category', 'tier'],
    ['plan over tier', 'plan', 'tier'],
  ] as const)('selects the more specific scope: %s', (_name, winnerScope, otherScope) => {
    const winner = candidate({
      id: 'specific',
      scope: winnerScope,
      serviceId: winnerScope === 'service' ? 'svc-a' : undefined,
      categoryId: winnerScope === 'category' ? 'cat-a' : undefined,
      planId: winnerScope === 'plan' ? 'plan-a' : undefined,
      tier: winnerScope === 'tier' ? 'retailer' : undefined,
      createdAt: new Date('2030-01-01T00:00:00.000Z'),
    });
    const other = candidate({
      id: 'less-specific',
      scope: otherScope,
      serviceId: otherScope === 'service' ? 'svc-a' : undefined,
      categoryId: otherScope === 'category' ? 'cat-a' : undefined,
      planId: otherScope === 'plan' ? 'plan-a' : undefined,
      tier: otherScope === 'tier' ? 'retailer' : undefined,
      createdAt: new Date('2030-02-01T00:00:00.000Z'),
    });
    expect(resolveCommissionRules([other, winner], context).map((item) => item.rule.id)).toEqual([
      'specific',
    ]);
  });

  it.each([
    ['newest tier candidate', 'tier', 'retailer'],
    ['newest plan candidate', 'plan', 'plan-a'],
    ['newest category candidate', 'category', 'cat-a'],
    ['newest service candidate', 'service', 'svc-a'],
  ] as const)('uses creation time for an equal-specificity tie: %s', (_name, scope, value) => {
    const selector =
      scope === 'service'
        ? { serviceId: value }
        : scope === 'category'
          ? { categoryId: value }
          : scope === 'plan'
            ? { planId: value }
            : { tier: value };
    const oldRule = candidate({
      id: 'older',
      scope,
      ...selector,
      createdAt: new Date('2030-01-01T00:00:00.000Z'),
    });
    const newRule = candidate({
      id: 'newer',
      scope,
      ...selector,
      createdAt: new Date('2030-01-02T00:00:00.000Z'),
    });
    expect(resolveCommissionRules([newRule, oldRule], context)[0]?.rule.id).toBe('newer');
  });

  it.each([
    ['ignores a rule before validFrom', { validFrom: new Date('2030-01-16T00:00:00Z') }],
    ['includes exact validFrom', { validFrom: new Date('2030-01-15T00:00:00Z') }],
    ['includes just before validTo', { validTo: new Date('2030-01-15T00:00:00.001Z') }],
    ['excludes exact validTo', { validTo: new Date('2030-01-15T00:00:00Z') }],
    ['ignores inactive rules', { active: false }],
  ] as const)('applies eligibility date/status: %s', (_name, overrides) => {
    const rule = candidate({ id: 'candidate', scope: 'tier', tier: 'retailer', ...overrides });
    const expected =
      _name === 'includes exact validFrom' || _name === 'includes just before validTo';
    expect(resolveCommissionRules([rule], context)).toHaveLength(expected ? 1 : 0);
  });

  it.each([
    ['service selector mismatch', { scope: 'service', serviceId: 'svc-other' }],
    ['category selector mismatch', { scope: 'category', categoryId: 'cat-other' }],
    ['plan selector mismatch', { scope: 'plan', planId: 'plan-other' }],
    ['tier selector mismatch', { scope: 'tier', tier: 'distributor' }],
  ] as const)('does not match a different selector: %s', (_name, selector) => {
    expect(resolveCommissionRules([candidate({ id: 'other', ...selector })], context)).toEqual([]);
  });

  it('is deterministic for identical timestamps and does not use priority to override the documented newest tie-break', () => {
    const lowerId = candidate({
      id: 'a-rule',
      scope: 'tier',
      tier: 'retailer',
      priority: -10,
      createdAt: new Date('2030-01-01T00:00:00Z'),
    });
    const higherId = candidate({
      id: 'z-rule',
      scope: 'tier',
      tier: 'retailer',
      priority: 999,
      createdAt: new Date('2030-01-01T00:00:00Z'),
    });
    expect(resolveCommissionRules([higherId, lowerId], context)[0]?.rule.id).toBe('a-rule');
  });

  it('resolves each upline level independently and returns levels in order', () => {
    const rules = [
      candidate({ id: 'level-2', scope: 'tier', tier: 'retailer', uplineLevel: 2 }),
      candidate({ id: 'level-0', scope: 'tier', tier: 'retailer', uplineLevel: 0 }),
      candidate({ id: 'level-1', scope: 'tier', tier: 'retailer', uplineLevel: 1 }),
    ];
    expect(
      resolveCommissionRules(rules, context).map(({ level, rule }) => [level, rule.id]),
    ).toEqual([
      [0, 'level-0'],
      [1, 'level-1'],
      [2, 'level-2'],
    ]);
  });

  it('returns no winners when there are no eligible rules', () => {
    expect(resolveCommissionRules([], context)).toEqual([]);
  });
});
