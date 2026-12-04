import type { UserKind } from './models.js';

export type Actor = Readonly<{
  userId: string;
  kind: UserKind;
  roleIds: readonly string[];
  partnerId?: string;
}>;

export interface ActorRepository {
  findActor(userId: string, kind: UserKind, authVersion?: number): Promise<Actor | null>;
}

export function createActor(
  identity: Readonly<{ userId: string; kind: UserKind }>,
  options: Readonly<{ roleIds?: readonly string[]; partnerId?: string }> = {},
): Actor {
  if (!identity.userId) throw new TypeError('Actor userId is required');
  if (identity.kind === 'admin' && options.partnerId) {
    throw new TypeError('Admin actors cannot carry partner scope');
  }
  return {
    userId: identity.userId,
    kind: identity.kind,
    roleIds: [...(options.roleIds ?? [])],
    ...(options.partnerId ? { partnerId: options.partnerId } : {}),
  };
}

/**
 * Constrain a repository filter to the authenticated partner. Partner hierarchy
 * expansion is intentionally deferred until M2, when partner paths are modeled.
 */
export function scopeToActor<TFilter extends Record<string, unknown>>(
  filter: TFilter,
  actor: Actor | undefined,
): TFilter | { $and: [TFilter, { partnerId: string }] } {
  if (!actor?.userId) throw new TypeError('An authenticated Actor is required');
  if (actor.kind === 'admin') return { ...filter };
  if (!actor.partnerId) throw new TypeError('Partner Actor is missing partner scope');
  return { $and: [filter, { partnerId: actor.partnerId }] };
}
