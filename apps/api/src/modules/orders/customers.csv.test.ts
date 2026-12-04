import { describe, expect, it } from 'vitest';
import { customerCsvCell, parseCustomerCsv } from './customers.csv.js';

describe('customer CSV', () => {
  it('parses quoted fields and reports row-level errors without echoing personal values', () => {
    const result = parseCustomerCsv(
      'name,mobile,email,businessName,gstin,notes\n"Synthetic, Person",+910001112222,,Synthetic Co,SYNTH-GST,\nSynthetic Invalid,invalid,,Bad,,',
    );
    expect(result.valid).toHaveLength(1);
    expect(result.valid[0]?.value.name).toBe('Synthetic, Person');
    expect(result.issues).toEqual([{ row: 3, field: 'mobile', code: 'INVALID' }]);
    expect(JSON.stringify(result.issues)).not.toContain('Synthetic');
  });

  it('rejects unknown headers, oversized input and malformed quoting', () => {
    expect(() => parseCustomerCsv('name,mobile\n')).toThrow('CSV_INVALID_HEADER');
    expect(() =>
      parseCustomerCsv(`name,mobile,email,businessName,gstin,notes\n${'x'.repeat(5_000_001)}`),
    ).toThrow('CSV_TOO_LARGE');
    expect(() => parseCustomerCsv('name,mobile,email,businessName,gstin,notes\n"open')).toThrow(
      'CSV_UNCLOSED_QUOTE',
    );
    const validRow = 'Synthetic,+910001112222,,,,\n';
    expect(() =>
      parseCustomerCsv(`name,mobile,email,businessName,gstin,notes\n${validRow.repeat(5_001)}`),
    ).toThrow('CSV_TOO_MANY_ROWS');
    expect(
      parseCustomerCsv(`name,mobile,email,businessName,gstin,notes\n${validRow.repeat(5_000)}`)
        .valid,
    ).toHaveLength(5_000);
  });

  it('escapes CSV exports', () => {
    expect(customerCsvCell('Name, Inc.')).toBe('"Name, Inc."');
    expect(customerCsvCell('He said "yes"')).toBe('"He said ""yes"""');
    expect(customerCsvCell('=HYPERLINK("https://example.test")')).toBe(
      '"\'=HYPERLINK(""https://example.test"")"',
    );
    expect(customerCsvCell('  @SUM(1,1)')).toBe('"\'  @SUM(1,1)"');
  });
});
