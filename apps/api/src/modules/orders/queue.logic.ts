export type OrderQueryState = Readonly<{
  raisedBy: string | { toString(): string };
  reason: string;
  dueAt: Date;
  openedAt: Date;
  answeredAt?: Date;
  answer?: string;
}>;

export type SlaOrderState = Readonly<{
  slaDueAt?: Date;
  slaPausedTotalSubmittedSec?: number;
  queries?: readonly OrderQueryState[];
}>;

export function hasUploadedOutputDocument(
  documents: readonly Readonly<{ purpose?: string; status: string }>[],
) {
  return documents.some(
    (document) => document.purpose === 'output' && document.status === 'uploaded',
  );
}

export function activeSlaDueAt(order: SlaOrderState, now = new Date()): Date | undefined {
  if (!order.slaDueAt) return undefined;
  const openQuery = [...(order.queries ?? [])].reverse().find((query) => !query.answeredAt);
  if (!openQuery) return new Date(order.slaDueAt);
  return new Date(
    order.slaDueAt.getTime() + Math.max(0, now.getTime() - openQuery.openedAt.getTime()),
  );
}

export function openOrderQuery<T extends SlaOrderState>(
  order: T,
  openedAt: Date | string,
  reason: string,
  raisedBy = 'synthetic-admin',
  dueAt: Date,
): T & { queries: OrderQueryState[] } {
  if ((order.queries ?? []).some((query) => !query.answeredAt))
    throw new Error('ORDER_QUERY_ALREADY_OPEN');
  const opened = new Date(openedAt);
  if (!Number.isFinite(opened.getTime()) || !Number.isFinite(dueAt.getTime()) || !reason.trim())
    throw new Error('INVALID_ORDER_QUERY');
  return {
    ...order,
    queries: [
      ...(order.queries ?? []),
      { raisedBy, reason: reason.trim(), dueAt, openedAt: opened },
    ],
  };
}

export function closeOrderQuery<T extends SlaOrderState>(
  order: T & { queries: OrderQueryState[] },
  answeredAt: Date | string,
  answer: string,
): T & { queries: OrderQueryState[]; slaPausedTotalSubmittedSec: number } {
  const answered = new Date(answeredAt);
  const reverseIndex = [...order.queries].reverse().findIndex((query) => !query.answeredAt);
  const index = reverseIndex < 0 ? -1 : order.queries.length - 1 - reverseIndex;
  if (index < 0) throw new Error('ORDER_QUERY_NOT_OPEN');
  const query = order.queries[index]!;
  const durationMs = Math.max(0, answered.getTime() - query.openedAt.getTime());
  if (
    !Number.isFinite(answered.getTime()) ||
    answered.getTime() < query.openedAt.getTime() ||
    !answer.trim()
  )
    throw new Error('INVALID_QUERY_ANSWER');
  const queries = [...order.queries];
  queries[index] = { ...query, answeredAt: answered, answer: answer.trim() };
  return {
    ...order,
    queries,
    slaDueAt: order.slaDueAt ? new Date(order.slaDueAt.getTime() + durationMs) : undefined,
    slaPausedTotalSubmittedSec:
      (order.slaPausedTotalSubmittedSec ?? 0) + Math.floor(durationMs / 1000),
  };
}

export function nextRoundRobinIndex(cursor: number, eligibleCount: number): number | null {
  if (
    !Number.isSafeInteger(cursor) ||
    cursor < 0 ||
    !Number.isSafeInteger(eligibleCount) ||
    eligibleCount < 1
  )
    return null;
  return cursor % eligibleCount;
}
