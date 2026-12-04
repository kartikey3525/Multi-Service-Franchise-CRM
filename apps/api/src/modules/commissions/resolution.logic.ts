import type { CommissionRule } from './models.js';

export type CommissionRuleCandidate = CommissionRule & Readonly<{ id: string; createdAt: Date }>;

export type CommissionResolutionInput = Readonly<{
  serviceId?: string | undefined;
  categoryId?: string | undefined;
  planId?: string | undefined;
  tier: string;
  asOf: Date;
}>;

export type ResolvedCommissionRule = Readonly<{
  level: number;
  rule: CommissionRuleCandidate;
}>;

const scopeSpecificity: Record<CommissionRule['scope'], number> = {
  tier: 1,
  plan: 2,
  category: 3,
  service: 4,
};

/**
 * Selects at most one active, date-valid commission rule for each upline level.
 * Scope specificity wins first; creation time wins equal-specificity ties. Priority
 * is deliberately not a resolver input because M8-03 specifies newest as the tie-break.
 */
export function resolveCommissionRules(
  rules: readonly CommissionRuleCandidate[],
  input: CommissionResolutionInput,
): ResolvedCommissionRule[] {
  const asOf = input.asOf.getTime();
  if (!Number.isFinite(asOf)) throw new RangeError('INVALID_COMMISSION_AS_OF');

  const matching = rules.filter((rule) => {
    if (!rule.active || !Number.isSafeInteger(rule.uplineLevel) || rule.uplineLevel < 0)
      return false;
    const createdAt = rule.createdAt?.getTime();
    if (!Number.isFinite(createdAt)) return false;
    if (rule.validFrom && rule.validFrom.getTime() > asOf) return false;
    if (rule.validTo && rule.validTo.getTime() <= asOf) return false;
    if (rule.scope === 'service')
      return Boolean(
        rule.serviceId && input.serviceId && String(rule.serviceId) === input.serviceId,
      );
    if (rule.scope === 'category')
      return Boolean(
        rule.categoryId && input.categoryId && String(rule.categoryId) === input.categoryId,
      );
    if (rule.scope === 'plan')
      return Boolean(rule.planId && input.planId && String(rule.planId) === input.planId);
    return rule.scope === 'tier' && rule.tier === input.tier;
  });

  const winners = new Map<number, CommissionRuleCandidate>();
  for (const candidate of matching) {
    const current = winners.get(candidate.uplineLevel);
    if (!current) {
      winners.set(candidate.uplineLevel, candidate);
      continue;
    }
    const specificityDifference =
      scopeSpecificity[candidate.scope] - scopeSpecificity[current.scope];
    if (specificityDifference > 0) {
      winners.set(candidate.uplineLevel, candidate);
      continue;
    }
    if (specificityDifference < 0) continue;

    const createdDifference = candidate.createdAt.getTime() - current.createdAt.getTime();
    if (createdDifference > 0 || (createdDifference === 0 && candidate.id < current.id))
      winners.set(candidate.uplineLevel, candidate);
  }

  return [...winners.entries()]
    .sort(([left], [right]) => left - right)
    .map(([level, rule]) => ({ level, rule }));
}
