import { Types } from 'mongoose';
import type { Actor } from '../identity/actor.js';
import type { AuditLogEntry } from '../identity/models.js';
import type { AuditRepository } from './audit.repository.js';

const sensitiveKey =
  /password|totp|recovery|token|secret|pan|bank|account|authorization|cookie|email|mobile|phone|address|name/iu;

export function redactAuditSnapshot(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(redactAuditSnapshot);
  if (
    !value ||
    typeof value !== 'object' ||
    value instanceof Date ||
    value instanceof Types.ObjectId
  ) {
    return value;
  }
  return Object.fromEntries(
    Object.entries(value).flatMap(([key, nested]) =>
      sensitiveKey.test(key) ? [] : [[key, redactAuditSnapshot(nested)]],
    ),
  );
}

export type AuditedMutation<T> = Readonly<{
  result: T;
  after?: Record<string, unknown>;
}>;

export type AuditMutationContext = Readonly<{
  actor: Actor;
  action: string;
  entity: string;
  entityId: string;
  before?: Record<string, unknown>;
  ip?: string;
  userAgent?: string;
}>;

/** Run a repository mutation and append its audit entry before the handler returns. */
export async function runAuditedMutation<T>(
  repository: AuditRepository,
  context: AuditMutationContext,
  operation: () => Promise<AuditedMutation<T>>,
): Promise<T> {
  if (!context.actor?.userId) throw new TypeError('Audited mutations require an Actor');
  if (!Types.ObjectId.isValid(context.actor.userId)) {
    throw new TypeError('Audited mutations require a MongoDB user ID');
  }
  const mutation = await operation();
  const entry: AuditLogEntry = {
    actorUserId: new Types.ObjectId(context.actor.userId),
    action: context.action,
    entity: context.entity,
    entityId: context.entityId,
    ...(context.before
      ? { before: redactAuditSnapshot(context.before) as Record<string, unknown> }
      : {}),
    ...(mutation.after
      ? { after: redactAuditSnapshot(mutation.after) as Record<string, unknown> }
      : {}),
    ...(context.ip ? { ip: context.ip } : {}),
    ...(context.userAgent ? { userAgent: context.userAgent.slice(0, 512) } : {}),
  };
  await repository.append(entry);
  return mutation.result;
}
