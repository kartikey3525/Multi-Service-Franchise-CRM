import { describe, expect, it } from 'vitest';
import {
  createCustomerStatusToken,
  hashCustomerStatusToken,
  safePublicEvent,
} from './status-links.logic.js';

describe('customer status link primitives', () => {
  it('creates high-entropy URL-safe tokens and stores a one-way digest', () => {
    const tokens = Array.from({ length: 20 }, createCustomerStatusToken);
    expect(tokens.every((token) => /^[A-Za-z0-9_-]{43}$/u.test(token))).toBe(true);
    expect(new Set(tokens).size).toBe(tokens.length);
    for (const token of tokens) {
      const digest = hashCustomerStatusToken(token);
      expect(digest).toMatch(/^[a-f\d]{64}$/u);
      expect(digest).not.toContain(token);
    }
  });

  it('normalizes unknown event types and never carries event details into the public timeline', () => {
    expect(safePublicEvent('order_complete', 'completed')).toBe('completed');
    expect(safePublicEvent('unknown_with_private_reason', undefined)).toBe('update');
  });
});
