import { describe, expect, it } from 'vitest';
import {
  nextRecurrenceDueOn,
  recurrenceNoopCode,
  recurrencePreview,
  recurrenceRetryState,
} from './recurrence.logic.js';

describe('recurrence date calculation', () => {
  it('adds calendar intervals in Asia/Kolkata and subtracts lead time', () => {
    expect(
      nextRecurrenceDueOn(new Date('2026-01-30T18:30:00.000Z'), { unit: 'months', interval: 1 }, 3),
    ).toEqual(new Date('2026-02-24T18:30:00.000Z'));
  });
  it('clamps month-end and leap-day anniversaries', () => {
    expect(
      nextRecurrenceDueOn(new Date('2025-01-30T18:30:00.000Z'), { unit: 'months', interval: 1 }, 0),
    ).toEqual(new Date('2025-02-27T18:30:00.000Z'));
    expect(
      nextRecurrenceDueOn(new Date('2024-02-28T18:30:00.000Z'), { unit: 'years', interval: 1 }, 0),
    ).toEqual(new Date('2025-02-27T18:30:00.000Z'));
  });
  it('adds day and week intervals without drifting from IST midnight', () => {
    const anchor = new Date('2026-03-01T18:30:00.000Z');
    expect(nextRecurrenceDueOn(anchor, { unit: 'days', interval: 7 }, 0)).toEqual(
      new Date('2026-03-08T18:30:00.000Z'),
    );
    expect(nextRecurrenceDueOn(anchor, { unit: 'weeks', interval: 2 }, 0)).toEqual(
      new Date('2026-03-15T18:30:00.000Z'),
    );
  });
  it('uses stable no-op codes for missing, unapproved and disabled service settings', () => {
    expect(recurrenceNoopCode(undefined)).toBe('RECURRENCE_SETTINGS_MISSING');
    expect(recurrenceNoopCode({ approved: false, recurring: true })).toBe(
      'RECURRENCE_SETTINGS_UNAPPROVED',
    );
    expect(recurrenceNoopCode({ approved: true, recurring: false })).toBe(
      'RECURRENCE_NOT_ENABLED_FOR_SERVICE',
    );
    expect(recurrenceNoopCode({ approved: true, recurring: true })).toBe(
      'RECURRENCE_CADENCE_MISSING',
    );
  });
  it('previews each recurrence from the prior service date without accumulating lead time', () => {
    expect(
      recurrencePreview(new Date('2026-01-30T18:30:00.000Z'), { unit: 'months', interval: 1 }, 3),
    ).toEqual([
      new Date('2026-02-24T18:30:00.000Z'),
      new Date('2026-03-24T18:30:00.000Z'),
      new Date('2026-04-24T18:30:00.000Z'),
    ]);
  });
  it('moves repeated handoff failures to dead-letter at the bounded retry limit', () => {
    expect(recurrenceRetryState(7)).toBe('pending');
    expect(recurrenceRetryState(8)).toBe('dead');
  });
});
