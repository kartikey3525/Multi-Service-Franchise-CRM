import { describe, expect, it } from 'vitest';
import { decodeBase32, encodeBase32, totpCode, verifyTotp } from './totp.js';

describe('TOTP', () => {
  it('matches the RFC 6238 SHA-1 test vector at 59 seconds', () => {
    const secret = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';
    expect(totpCode(secret, 59_000)).toBe('287082');
    expect(verifyTotp(secret, '287082', 59_000)).toBe(true);
  });

  it('round trips unpadded Base32 secrets', () => {
    const bytes = Buffer.from('franchise-crm');
    expect(decodeBase32(encodeBase32(bytes))).toEqual(bytes);
  });
});
