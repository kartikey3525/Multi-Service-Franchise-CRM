import { describe, expect, it } from 'vitest';
import {
  annualCommissionCsv,
  financialYearRange,
  type AnnualCommissionSummary,
} from './partner.repository.js';

describe('annual commission summary export', () => {
  it('uses April through March financial-year boundaries', () => {
    const range = financialYearRange('2026-27');
    expect(range.from.toISOString()).toBe('2026-04-01T00:00:00.000Z');
    expect(range.through.toISOString()).toBe('2027-04-01T00:00:00.000Z');
    expect(range.startYear).toBe(2026);
  });

  it('rejects malformed or non-consecutive financial years', () => {
    expect(() => financialYearRange('2026-28')).toThrow('INVALID_COMMISSION_FINANCIAL_YEAR');
    expect(() => financialYearRange('26-27')).toThrow('INVALID_COMMISSION_FINANCIAL_YEAR');
    expect(() => financialYearRange('0000-01')).toThrow('INVALID_COMMISSION_FINANCIAL_YEAR');
  });

  it('exports only generated period labels and integer paise totals', () => {
    const summary: AnnualCommissionSummary = {
      financialYear: '2026-27',
      creditTotalPaise: 10_000,
      reversalTotalPaise: 2_000,
      netPaise: 8_000,
      months: [{ month: '2026-04', creditPaise: 10_000, reversalPaise: 2_000, netPaise: 8_000 }],
    };
    expect(annualCommissionCsv(summary)).toBe(
      'financial_year,month,credits_paise,reversals_paise,net_paise\r\n' +
        '2026-27,2026-04,10000,2000,8000\r\n' +
        '2026-27,TOTAL,10000,2000,8000\r\n',
    );
  });
});
