import { describe, expect, it } from 'vitest';
import { supportPolicy } from './policy.js';

describe('support policy', () => {
  const id = '507f1f77bcf86cd799439011';
  const now = new Date('2026-12-03T00:00:00Z');
  const policy = {
    approved: true,
    needsReview: false,
    approvedAt: now,
    approvedBy: id,
    agents: [id],
    categories: [{ key: 'synthetic', slaMinutes: 1 }],
    email: false,
  };
  it('requires reviewed policy and bounded integer SLA', () => {
    expect(supportPolicy(policy, now)?.categories[0]?.slaMinutes).toBe(1);
    for (const slaMinutes of [0, 1.5, 525601]) {
      expect(
        supportPolicy({ ...policy, categories: [{ key: 'synthetic', slaMinutes }] }, now),
      ).toBeNull();
    }
    expect(supportPolicy({ ...policy, needsReview: true }, now)).toBeNull();
    expect(supportPolicy({ ...policy, approvedAt: new Date(+now + 1) }, now)).toBeNull();
  });
});
