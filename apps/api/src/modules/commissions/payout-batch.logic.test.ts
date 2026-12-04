import { describe, expect, it } from 'vitest';
import { buildPayoutCsv, calculatePayoutItem } from './payout-batch.logic.js';

describe('payout batch calculations', () => {
  it('applies configured integer TDS only at and above the threshold', () => {
    expect(calculatePayoutItem(999, 1_000, 1_000)).toEqual({ tdsPaise: 0, netPaise: 999 });
    expect(calculatePayoutItem(1_000, 1_000, 1_000)).toEqual({ tdsPaise: 100, netPaise: 900 });
    expect(calculatePayoutItem(1_001, 1_000, 1_000)).toEqual({ tdsPaise: 100, netPaise: 901 });
  });

  it('rejects invalid or overflowing values', () => {
    expect(() => calculatePayoutItem(-1, 0, 0)).toThrow('INVALID_PAYOUT_AMOUNT');
    expect(() => calculatePayoutItem(10, -1, 0)).toThrow('INVALID_TDS_SETTINGS');
    expect(() => calculatePayoutItem(Number.MAX_SAFE_INTEGER, 0, 10_000)).toThrow(
      'INVALID_PAYOUT_AMOUNT',
    );
  });

  it('quotes CSV fields and neutralizes spreadsheet formula prefixes', () => {
    expect(
      buildPayoutCsv([
        {
          requestId: 'r-1',
          partnerCode: '=HYPERLINK("x")',
          bankAccount: '**** 1234',
          ifsc: '+CMD',
          netPaise: 12_345,
        },
      ]),
    ).toBe(
      'request_id,partner_code,bank_account,ifsc,net_paise\r\n' +
        '"r-1","\'=HYPERLINK(""x"")","**** 1234","\'+CMD",12345\r\n',
    );
  });

  it('rejects control characters that could corrupt or append CSV rows', () => {
    expect(() =>
      buildPayoutCsv([
        {
          requestId: 'r-1',
          partnerCode: 'P-1',
          bankAccount: '1234\r\nattacker,record',
          ifsc: 'ABCD0123456',
          netPaise: 100,
        },
      ]),
    ).toThrow('UNSAFE_BANK_EXPORT_VALUE');
  });
});
