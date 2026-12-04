import { describe, expect, it } from 'vitest';
import {
  activeSlaDueAt,
  closeOrderQuery,
  nextRoundRobinIndex,
  openOrderQuery,
} from './queue.logic.js';

describe('order queue logic', () => {
  it('adds turnaround to submission time for SLA due time', () => {
    const submittedAt = new Date('2026-01-01T00:00:00.000Z');
    expect(activeSlaDueAt({ slaDueAt: new Date(submittedAt.getTime() + 3_600_000) })).toEqual(
      new Date('2026-01-01T01:00:00.000Z'),
    );
  });

  it('pauses the SLA while the latest query is unanswered, then shifts its due time on close', () => {
    const order = { slaDueAt: new Date('2026-01-01T12:00:00.000Z'), queries: [] };
    const opened = openOrderQuery(
      order,
      '2026-01-01T08:00:00.000Z',
      'Synthetic review note',
      'synthetic-admin',
      new Date('2026-01-03T08:00:00.000Z'),
    );
    expect(activeSlaDueAt(opened, new Date('2026-01-01T10:00:00.000Z'))).toEqual(
      new Date('2026-01-01T14:00:00.000Z'),
    );
    const closed = closeOrderQuery(opened, '2026-01-01T10:30:00.000Z', 'Synthetic response');
    expect(closed.slaDueAt).toEqual(new Date('2026-01-01T14:30:00.000Z'));
    expect(closed.slaPausedTotalSubmittedSec).toBe(9_000);
    expect(activeSlaDueAt(closed, new Date('2026-01-01T11:00:00.000Z'))).toEqual(
      new Date('2026-01-01T14:30:00.000Z'),
    );
  });

  it('keeps round-robin selection deterministic for concurrent cursor values', () => {
    expect([0, 1, 2, 3, 4].map((cursor) => nextRoundRobinIndex(cursor, 3))).toEqual([
      0, 1, 2, 0, 1,
    ]);
    expect(nextRoundRobinIndex(9, 0)).toBeNull();
  });
});
