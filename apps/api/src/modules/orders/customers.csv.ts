export type CustomerCsvRow = Readonly<{
  name: string;
  mobile: string;
  email?: string;
  businessName?: string;
  gstin?: string;
  notes?: string;
}>;

export type CustomerCsvIssue = Readonly<{ row: number; field: string; code: string }>;

const headers = ['name', 'mobile', 'email', 'businessName', 'gstin', 'notes'] as const;
const maxBytes = 5_000_000;
const maxRows = 5_000;

function records(source: string): string[][] {
  const result: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let index = 0; index < source.length; index += 1) {
    const char = source[index]!;
    if (quoted) {
      if (char === '"' && source[index + 1] === '"') {
        cell += '"';
        index += 1;
      } else if (char === '"') quoted = false;
      else cell += char;
    } else if (char === '"' && cell.length === 0) quoted = true;
    else if (char === ',') {
      row.push(cell);
      cell = '';
    } else if (char === '\n' || char === '\r') {
      if (char === '\r' && source[index + 1] === '\n') index += 1;
      row.push(cell);
      if (row.some((value) => value.length > 0)) result.push(row);
      row = [];
      cell = '';
    } else cell += char;
  }
  if (quoted) throw new Error('CSV_UNCLOSED_QUOTE');
  row.push(cell);
  if (row.some((value) => value.length > 0)) result.push(row);
  return result;
}

export function parseCustomerCsv(source: string) {
  if (Buffer.byteLength(source, 'utf8') > maxBytes) throw new Error('CSV_TOO_LARGE');
  const rows = records(source);
  if (!rows.length || rows[0]!.map((value) => value.trim()).join(',') !== headers.join(','))
    throw new Error('CSV_INVALID_HEADER');
  if (rows.length - 1 > maxRows) throw new Error('CSV_TOO_MANY_ROWS');
  const valid: { row: number; value: CustomerCsvRow }[] = [];
  const issues: CustomerCsvIssue[] = [];
  rows.slice(1).forEach((cells, index) => {
    const rowNumber = index + 2;
    if (cells.length !== headers.length) {
      issues.push({ row: rowNumber, field: '_row', code: 'COLUMN_COUNT' });
      return;
    }
    const get = (key: (typeof headers)[number]) => cells[headers.indexOf(key)]?.trim() ?? '';
    const values = {
      name: get('name'),
      mobile: get('mobile'),
      email: get('email'),
      businessName: get('businessName'),
      gstin: get('gstin'),
      notes: get('notes'),
    };
    const errors: CustomerCsvIssue[] = [];
    if (!values.name || values.name.length > 160)
      errors.push({ row: rowNumber, field: 'name', code: 'INVALID' });
    if (!/^\+?[0-9][0-9\s().-]{6,30}$/u.test(values.mobile))
      errors.push({ row: rowNumber, field: 'mobile', code: 'INVALID' });
    if (values.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/u.test(values.email))
      errors.push({ row: rowNumber, field: 'email', code: 'INVALID' });
    if (values.businessName.length > 200)
      errors.push({ row: rowNumber, field: 'businessName', code: 'TOO_LONG' });
    if (values.gstin.length > 32) errors.push({ row: rowNumber, field: 'gstin', code: 'TOO_LONG' });
    if (values.notes.length > 4_000)
      errors.push({ row: rowNumber, field: 'notes', code: 'TOO_LONG' });
    if (errors.length) issues.push(...errors);
    else
      valid.push({
        row: rowNumber,
        value: {
          name: values.name,
          mobile: values.mobile,
          ...(values.email ? { email: values.email } : {}),
          ...(values.businessName ? { businessName: values.businessName } : {}),
          ...(values.gstin ? { gstin: values.gstin } : {}),
          ...(values.notes ? { notes: values.notes } : {}),
        },
      });
  });
  return { valid, issues };
}

export function customerCsvCell(value: string | null | undefined) {
  const raw = value ?? '';
  const safe = /^[\s]*[=+@-]/u.test(raw) ? `'${raw}` : raw;
  return `"${safe.replaceAll('"', '""')}"`;
}
