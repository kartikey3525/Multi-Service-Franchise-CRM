import { describe, expect, it } from 'vitest';
import { createActor, scopeToActor } from './actor.js';

describe('actor-scoped repository filters', () => {
  it('keeps admin filters unscoped', () => {
    const filter = { status: 'active' };
    const scoped = scopeToActor(filter, createActor({ userId: 'admin-1', kind: 'admin' }));
    expect(scoped).toEqual(filter);
    expect(scoped).not.toBe(filter);
  });

  it('intersects partner filters with the actor partner id', () => {
    const filter = { $or: [{ status: 'active' }, { status: 'pending' }] };
    const actor = createActor(
      { userId: 'partner-user-1', kind: 'partner' },
      { partnerId: 'partner-001', roleIds: ['role-retailer'] },
    );
    expect(scopeToActor(filter, actor)).toEqual({
      $and: [filter, { partnerId: 'partner-001' }],
    });
  });

  it('does not widen a caller filter containing a conflicting partner id', () => {
    const filter = { partnerId: 'partner-attacker' };
    const actor = createActor(
      { userId: 'partner-user-1', kind: 'partner' },
      { partnerId: 'partner-001' },
    );
    expect(scopeToActor(filter, actor)).toEqual({
      $and: [filter, { partnerId: 'partner-001' }],
    });
  });

  it('fails closed when actor or partner scope is missing', () => {
    expect(() => scopeToActor({}, undefined)).toThrow('authenticated Actor');
    expect(() =>
      scopeToActor({}, createActor({ userId: 'partner-user-2', kind: 'partner' })),
    ).toThrow('missing partner scope');
  });
});
