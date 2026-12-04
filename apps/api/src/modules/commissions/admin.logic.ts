import type { CommissionRule } from './models.js';

export type CommissionPreviewInput = Readonly<{
  servicePricePaise: number;
  serviceId?: string | undefined;
  categoryId?: string | undefined;
  planId?: string | undefined;
  tier: string;
  asOf?: Date | undefined;
}>;

/** Draft-only preview. No entries or wallet credits are written by this function. */
export function previewCommissionRules(
  rules: readonly (CommissionRule & { id: string })[],
  input: CommissionPreviewInput,
) {
  const asOf = input.asOf ?? new Date();
  const matching = rules.filter((rule) => {
    if (rule.validFrom && rule.validFrom > asOf) return false;
    if (rule.validTo && rule.validTo <= asOf) return false;
    if (rule.scope === 'service')
      return rule.serviceId && String(rule.serviceId) === input.serviceId;
    if (rule.scope === 'category')
      return rule.categoryId && String(rule.categoryId) === input.categoryId;
    if (rule.scope === 'plan') return rule.planId && String(rule.planId) === input.planId;
    return rule.tier === input.tier;
  });
  const byLevel = new Map<number, typeof matching>();
  for (const rule of matching)
    byLevel.set(rule.uplineLevel, [...(byLevel.get(rule.uplineLevel) ?? []), rule]);
  return [...byLevel.entries()]
    .sort(([left], [right]) => left - right)
    .map(([level, candidates]) => ({
      level,
      candidates: candidates
        .sort((a, b) => b.priority - a.priority || a.id.localeCompare(b.id))
        .map((rule) => {
          const estimated =
            rule.type === 'flat'
              ? BigInt(rule.value)
              : (BigInt(input.servicePricePaise) * BigInt(rule.value)) / 10_000n;
          if (estimated > BigInt(Number.MAX_SAFE_INTEGER))
            throw new RangeError('COMMISSION_PREVIEW_OVERFLOW');
          return {
            ruleId: rule.id,
            type: rule.type,
            value: rule.value,
            estimatedPaise: Number(estimated),
            active: false as const,
          };
        }),
    }));
}
