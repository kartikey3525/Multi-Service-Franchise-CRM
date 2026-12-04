import { money, splitGst } from '@crm/shared';
import type { ClientSession } from 'mongoose';
import type { Invoice, InvoiceLine } from './models.js';
import {
  MongooseInvoiceRepository,
  type CreateInvoiceDraft,
  type InvoicePartySnapshot,
} from './invoice.repository.js';
import { MongooseInvoiceNumberRepository } from './invoice-number.repository.js';
import {
  MongooseInvoiceSettingsProvider,
  type InvoiceCompanySettings,
  type InvoiceSettingsProvider,
} from './invoice-settings.repository.js';

export type CalculatedInvoiceLine = Readonly<{
  subtotalPaise: number;
  cgstPaise: number;
  sgstPaise: number;
  igstPaise: number;
}>;

export function calculateInvoiceLines(
  lines: readonly Pick<InvoiceLine, 'quantity' | 'unitPaise' | 'gstRateBp'>[],
  intrastate: boolean,
): Readonly<{
  subtotalPaise: number;
  taxPaise: number;
  totalPaise: number;
  lines: CalculatedInvoiceLine[];
}> {
  const calculated = lines.map((line) => {
    const subtotalPaise = line.quantity * line.unitPaise;
    if (!Number.isSafeInteger(subtotalPaise)) throw new Error('INVOICE_AMOUNT_OUT_OF_RANGE');
    const split = splitGst(money(subtotalPaise), line.gstRateBp, intrastate);
    return {
      subtotalPaise,
      cgstPaise: split.cgstPaise,
      sgstPaise: split.sgstPaise,
      igstPaise: split.igstPaise,
    };
  });
  const subtotalPaise = safeSum(calculated.map((line) => line.subtotalPaise));
  const cgstPaise = safeSum(calculated.map((line) => line.cgstPaise));
  const sgstPaise = safeSum(calculated.map((line) => line.sgstPaise));
  const igstPaise = safeSum(calculated.map((line) => line.igstPaise));
  const taxPaise = safeSum([cgstPaise, sgstPaise, igstPaise]);
  return {
    subtotalPaise,
    taxPaise,
    totalPaise: safeSum([subtotalPaise, taxPaise]),
    lines: calculated,
  };
}

const ones = [
  'zero',
  'one',
  'two',
  'three',
  'four',
  'five',
  'six',
  'seven',
  'eight',
  'nine',
  'ten',
  'eleven',
  'twelve',
  'thirteen',
  'fourteen',
  'fifteen',
  'sixteen',
  'seventeen',
  'eighteen',
  'nineteen',
];
const tens = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
const indianScales = ['', 'thousand', 'lakh', 'crore', 'arab', 'kharab', 'neel'];

export function amountInWordsINR(amountPaise: number): string {
  if (!Number.isSafeInteger(amountPaise) || amountPaise < 0)
    throw new RangeError('Amount must be a non-negative safe integer number of paise');
  const amount = BigInt(amountPaise);
  const rupees = amount / 100n;
  const paise = Number(amount % 100n);
  const rupeeWords = indianNumberWords(rupees);
  const paiseWords = indianNumberWords(BigInt(paise));
  return `Rupees ${titleCase(rupeeWords)} and Paise ${titleCase(paiseWords)} Only`;
}

export function renderInvoicePdf(
  input: Readonly<{
    invoice: Pick<
      Invoice,
      | 'financialYear'
      | 'invoiceNumber'
      | 'kind'
      | 'subtotalPaise'
      | 'cgstPaise'
      | 'sgstPaise'
      | 'igstPaise'
      | 'totalPaise'
      | 'issuedAt'
    >;
    seller: InvoiceCompanySettings;
    buyer: InvoicePartySnapshot;
    lines: readonly (Pick<InvoiceLine, 'description' | 'quantity' | 'unitPaise'> & {
      subtotalPaise: number;
    })[];
  }>,
): Buffer {
  const { invoice, seller, buyer } = input;
  const rows = [
    seller.legalName,
    seller.address,
    `${seller.state} · GSTIN ${seller.gstin}`,
    invoice.kind === 'credit_note' ? 'CREDIT NOTE' : 'TAX INVOICE',
    `Invoice ${invoice.financialYear ?? ''}/${invoice.invoiceNumber ?? ''}`,
    `Issued ${invoice.issuedAt?.toISOString() ?? ''}`,
    `Bill to: ${buyer.name}`,
    buyer.address,
    buyer.state,
    ...input.lines.map(
      (line, index) =>
        `${index + 1}. ${line.description} | qty ${line.quantity} | ${formatPaise(line.unitPaise)} | ${formatPaise(line.subtotalPaise)}`,
    ),
    `Subtotal: ${formatPaise(invoice.subtotalPaise)}`,
    `CGST: ${formatPaise(invoice.cgstPaise)}`,
    `SGST: ${formatPaise(invoice.sgstPaise)}`,
    `IGST: ${formatPaise(invoice.igstPaise)}`,
    `Total: ${formatPaise(invoice.totalPaise)}`,
    amountInWordsINR(invoice.totalPaise),
  ];
  return createTextPdf(rows.flatMap(wrapPdfText));
}

export class InvoiceService {
  constructor(
    private readonly invoices = new MongooseInvoiceRepository(),
    private readonly numbers = new MongooseInvoiceNumberRepository(),
    private readonly settings: InvoiceSettingsProvider = new MongooseInvoiceSettingsProvider(),
  ) {}

  createDraft(input: CreateInvoiceDraft, transactionSession?: ClientSession) {
    return this.invoices.createDraft(input, transactionSession);
  }

  getInvoiceCompanySettings(transactionSession?: ClientSession) {
    return this.settings.getInvoiceCompanySettings(transactionSession);
  }

  async issueDraft(invoiceId: string, issueAt = new Date(), transactionSession?: ClientSession) {
    const settings = await this.settings.getInvoiceCompanySettings(transactionSession);
    if (!settings || !isValidCompanySettings(settings))
      throw new Error('INVOICE_ISSUANCE_DISABLED');
    const draft = await this.invoices.findDraft(invoiceId, transactionSession);
    if (!draft) throw new Error('INVOICE_NOT_DRAFT');
    const buyer = asBuyer(draft.invoice.buyerSnapshot);
    const intrastate = normalizeState(settings.state) === normalizeState(buyer.state);
    const totals = calculateInvoiceLines(draft.lines, intrastate);
    const lineTaxes = draft.lines.map((line, index) => {
      const tax = totals.lines[index];
      if (!tax) throw new Error('INVOICE_LINES_CHANGED');
      return { lineId: String(line._id), ...tax };
    });
    const invoice = await this.numbers.issueDraftInvoice(
      invoiceId,
      {
        subtotalPaise: totals.subtotalPaise,
        taxPaise: totals.taxPaise,
        cgstPaise: safeSum(totals.lines.map((line) => line.cgstPaise)),
        sgstPaise: safeSum(totals.lines.map((line) => line.sgstPaise)),
        igstPaise: safeSum(totals.lines.map((line) => line.igstPaise)),
        totalPaise: totals.totalPaise,
        sellerSnapshot: settings,
        buyerSnapshot: buyer,
      },
      lineTaxes,
      issueAt,
      transactionSession,
    );
    const pdf = renderInvoicePdf({
      invoice,
      seller: settings,
      buyer,
      lines: draft.lines.map((line, index) => ({
        description: line.description,
        quantity: line.quantity,
        unitPaise: line.unitPaise,
        subtotalPaise: totals.lines[index]?.subtotalPaise ?? 0,
      })),
    });
    return { invoice, pdf };
  }

  async createCreditNoteDraft(originalInvoiceId: string, transactionSession?: ClientSession) {
    return this.invoices.createCreditNoteDraft(originalInvoiceId, transactionSession);
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isValidCompanySettings(value: InvoiceCompanySettings): boolean {
  return (
    value.reviewStatus === 'approved' &&
    value.planTermsApproved === true &&
    value.countryCode === 'IN' &&
    Boolean(value.legalName.trim()) &&
    Boolean(value.address.trim()) &&
    Boolean(value.state.trim()) &&
    Boolean(value.gstin.trim())
  );
}

function asBuyer(value: unknown): InvoicePartySnapshot {
  if (!isRecord(value)) throw new Error('INVOICE_BUYER_SNAPSHOT_MISSING');
  const buyer = {
    name: value.name,
    address: value.address,
    state: value.state,
    ...(typeof value.gstin === 'string' ? { gstin: value.gstin } : {}),
  };
  if (
    typeof buyer.name !== 'string' ||
    typeof buyer.address !== 'string' ||
    typeof buyer.state !== 'string' ||
    !buyer.name.trim() ||
    !buyer.address.trim() ||
    !buyer.state.trim()
  )
    throw new Error('INVOICE_BUYER_SNAPSHOT_MISSING');
  return buyer as InvoicePartySnapshot;
}

function normalizeState(state: string): string {
  return state.normalize('NFKC').trim().toLocaleLowerCase('en-IN');
}

function safeSum(values: readonly number[]): number {
  const result = values.reduce((sum, value) => sum + value, 0);
  if (!Number.isSafeInteger(result)) throw new Error('INVOICE_AMOUNT_OUT_OF_RANGE');
  return result;
}

function indianNumberWords(value: bigint): string {
  if (value === 0n) return 'zero';
  const groups = [Number(value % 1_000n)];
  value /= 1_000n;
  while (value > 0n) {
    groups.push(Number(value % 100n));
    value /= 100n;
  }
  const words: string[] = [];
  for (let index = groups.length - 1; index >= 0; index -= 1) {
    const group = groups[index] ?? 0;
    if (!group) continue;
    if (index >= indianScales.length) throw new RangeError('Amount exceeds INR words range');
    words.push(
      `${underOneThousandWords(group)}${indianScales[index] ? ` ${indianScales[index]}` : ''}`,
    );
  }
  return words.join(' ');
}

function underOneThousandWords(value: number): string {
  const words: string[] = [];
  if (value >= 100) {
    words.push(`${ones[Math.floor(value / 100)]} hundred`);
    value %= 100;
  }
  if (value >= 20) {
    words.push(tens[Math.floor(value / 10)] ?? '');
    value %= 10;
  }
  if (value > 0) words.push(ones[value] ?? '');
  return words.filter(Boolean).join(' ');
}

function titleCase(value: string): string {
  return value.replace(/\b[a-z]/gu, (letter) => letter.toLocaleUpperCase('en-IN'));
}

function formatPaise(value: number): string {
  return `INR ${Math.floor(value / 100)}.${String(value % 100).padStart(2, '0')}`;
}

function wrapPdfText(row: string): string[] {
  const clean = row.normalize('NFKD').replace(/[^\x20-\x7e]/gu, ' ');
  const words = clean.split(/\s+/u);
  const wrapped: string[] = [];
  let current = '';
  for (const word of words) {
    if (!word) continue;
    if (word.length > 88) {
      if (current) wrapped.push(current);
      current = '';
      for (let index = 0; index < word.length; index += 88)
        wrapped.push(word.slice(index, index + 88));
      continue;
    }
    const candidate = current ? `${current} ${word}` : word;
    if (candidate.length > 88 && current) {
      wrapped.push(current);
      current = word;
    } else current = candidate;
  }
  if (current) wrapped.push(current);
  return wrapped;
}

export function createTextPdf(rows: readonly string[]): Buffer {
  const pageRows: string[][] = [];
  for (let index = 0; index < rows.length; index += 52)
    pageRows.push(rows.slice(index, index + 52));
  if (!pageRows.length) pageRows.push([]);
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  const pageRefs = pageRows.map((_, index) => `${4 + index * 2} 0 R`).join(' ');
  objects[1] = `<< /Type /Pages /Kids [${pageRefs}] /Count ${pageRows.length} >>`;
  pageRows.forEach((page, index) => {
    const pageObjectId = 4 + index * 2;
    const contentObjectId = pageObjectId + 1;
    const content = [
      'BT',
      '/F1 10 Tf',
      '50 790 Td',
      '14 TL',
      ...page.flatMap((row, rowIndex) => [...(rowIndex ? ['T*'] : []), `(${escapePdf(row)}) Tj`]),
      'ET',
    ].join('\n');
    objects.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 842] /Resources << /Font << /F1 3 0 R >> >> /Contents ${contentObjectId} 0 R >>`,
      `<< /Length ${Buffer.byteLength(content, 'ascii')} >>\nstream\n${content}\nendstream`,
    );
  });
  let pdf = '%PDF-1.4\n';
  const offsets = [0];
  for (const [index, object] of objects.entries()) {
    offsets.push(Buffer.byteLength(pdf, 'ascii'));
    pdf += `${index + 1} 0 obj\n${object}\nendobj\n`;
  }
  const xrefOffset = Buffer.byteLength(pdf, 'ascii');
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  pdf += offsets
    .slice(1)
    .map((offset) => `${String(offset).padStart(10, '0')} 00000 n \n`)
    .join('');
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`;
  return Buffer.from(pdf, 'ascii');
}

function escapePdf(value: string): string {
  return value.replaceAll('\\', '\\\\').replaceAll('(', '\\(').replaceAll(')', '\\)');
}
