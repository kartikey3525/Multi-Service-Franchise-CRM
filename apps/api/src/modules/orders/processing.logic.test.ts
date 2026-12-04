import { describe, expect, it } from 'vitest';
import {
  activeSlaDueAt,
  closeOrderQuery,
  hasUploadedOutputDocument,
  openOrderQuery,
} from './queue.logic.js';

describe('order processing lifecycle', () => {
  it('requires a completed private output document before completion', () => {
    const outputs = [
      { id: 'output-1', purpose: 'output', status: 'uploaded' },
      { id: 'input-1', purpose: 'input', status: 'uploaded' },
      { id: 'pending', purpose: 'output', status: 'pending_upload' },
    ];
    expect(hasUploadedOutputDocument(outputs)).toBe(true);
    expect(hasUploadedOutputDocument(outputs.slice(1))).toBe(false);
  });

  it('pauses SLA while a query is open and resumes from the answer time', () => {
    const openedAt = new Date('2026-11-28T10:00:00.000Z');
    const dueAt = new Date('2026-11-29T10:00:00.000Z');
    const order = { slaDueAt: dueAt, queries: [{ openedAt }] };
    expect(activeSlaDueAt(order, new Date('2026-11-28T11:00:00.000Z'))?.toISOString()).toBe(
      '2026-11-29T11:00:00.000Z',
    );
    const updated = closeOrderQuery(
      order as typeof order & {
        queries: { openedAt: Date; dueAt: Date; reason: string; raisedBy: string }[];
      },
      new Date('2026-11-28T13:30:00.000Z'),
      'Synthetic answer',
    );
    expect(updated.slaDueAt.toISOString()).toBe('2026-11-29T13:30:00.000Z');
    expect(updated.slaPausedTotalSubmittedSec).toBe(12_600);
  });

  it('does not allow a query answer before its opening time', () => {
    const query = {
      raisedBy: 'actor',
      reason: 'Details',
      openedAt: new Date('2026-11-28T10:00:00Z'),
      dueAt: new Date('2026-11-29T10:00:00Z'),
    };
    expect(() =>
      closeOrderQuery(
        { slaDueAt: new Date('2026-11-29T10:00:00Z'), queries: [query] },
        new Date('2026-11-28T09:00:00Z'),
      ),
    ).toThrow();
    expect(() =>
      openOrderQuery(
        { slaDueAt: new Date('2026-11-29T10:00:00Z'), queries: [] },
        '2026-11-28T10:00:00Z',
        'Details',
        'actor',
        new Date('2026-11-29T10:00:00Z'),
      ),
    ).not.toThrow();
  });
});
