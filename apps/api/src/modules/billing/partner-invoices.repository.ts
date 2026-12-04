import { Types } from 'mongoose';
import { scopeToActor, type Actor } from '../identity/actor.js';
import { InvoiceLineModel, InvoiceModel } from './models.js';
import { renderInvoicePdf } from './invoice.service.js';
import type { InvoiceCompanySettings } from './invoice-settings.repository.js';
import type { InvoicePartySnapshot } from './invoice.repository.js';

export type PartnerInvoiceListItem = Readonly<{
  id: string;
  financialYear: string;
  invoiceNumber: number;
  kind: string;
  subtotalPaise: number;
  taxPaise: number;
  totalPaise: number;
  status: 'issued' | 'paid';
  issuedAt: Date;
}>;

export class MongoosePartnerInvoicesRepository {
  async list(actor: Actor): Promise<PartnerInvoiceListItem[]> {
    const partnerId = requirePartnerActor(actor);
    const invoices = await InvoiceModel.find(
      actorFilter(
        { partnerId: new Types.ObjectId(partnerId), status: { $in: ['issued', 'paid'] as const } },
        actor,
      ),
    )
      .select('financialYear invoiceNumber kind subtotalPaise taxPaise totalPaise status issuedAt')
      .sort({ issuedAt: -1, financialYear: -1, invoiceNumber: -1 })
      .lean()
      .exec();
    return invoices.flatMap((invoice) =>
      typeof invoice.financialYear === 'string' &&
      Number.isSafeInteger(invoice.invoiceNumber) &&
      invoice.issuedAt instanceof Date
        ? [
            {
              id: String(invoice._id),
              financialYear: invoice.financialYear,
              invoiceNumber: invoice.invoiceNumber!,
              kind: invoice.kind,
              subtotalPaise: invoice.subtotalPaise,
              taxPaise: invoice.taxPaise,
              totalPaise: invoice.totalPaise,
              status: invoice.status as 'issued' | 'paid',
              issuedAt: invoice.issuedAt,
            },
          ]
        : [],
    );
  }

  async pdf(actor: Actor, invoiceId: string): Promise<Buffer | null> {
    const partnerId = requirePartnerActor(actor);
    if (!Types.ObjectId.isValid(invoiceId)) return null;
    const invoice = await InvoiceModel.findOne(
      actorFilter(
        {
          _id: new Types.ObjectId(invoiceId),
          partnerId: new Types.ObjectId(partnerId),
          status: { $in: ['issued', 'paid'] as const },
        },
        actor,
      ),
    )
      .lean()
      .exec();
    if (!invoice || !invoice.financialYear || !invoice.invoiceNumber) return null;
    const seller = parseSellerSnapshot(invoice.sellerSnapshot);
    const buyer = parseBuyerSnapshot(invoice.buyerSnapshot);
    if (!seller || !buyer) return null;
    const lines = await InvoiceLineModel.find({ invoiceId: invoice._id })
      .sort({ _id: 1 })
      .lean()
      .exec();
    if (!lines.length) return null;
    try {
      return renderInvoicePdf({
        invoice,
        seller,
        buyer,
        lines: lines.map((line) => ({
          description: line.description,
          quantity: line.quantity,
          unitPaise: line.unitPaise,
          subtotalPaise: line.subtotalPaise ?? line.quantity * line.unitPaise,
        })),
      });
    } catch {
      return null;
    }
  }
}

function requirePartnerActor(actor: Actor): string {
  if (actor.kind !== 'partner' || !actor.partnerId || !Types.ObjectId.isValid(actor.partnerId))
    throw new Error('PARTNER_ACTOR_REQUIRED');
  return actor.partnerId;
}

function actorFilter(filter: Record<string, unknown>, actor: Actor): never {
  return scopeToActor(filter, actor) as never;
}

function parseSellerSnapshot(value: unknown): InvoiceCompanySettings | null {
  if (!isRecord(value)) return null;
  const seller = {
    reviewStatus: 'approved' as const,
    planTermsApproved: true as const,
    legalName: value.legalName,
    address: value.address,
    state: value.state,
    gstin: value.gstin,
    countryCode: 'IN' as const,
  };
  return [seller.legalName, seller.address, seller.state, seller.gstin].every(
    (field) => typeof field === 'string' && Boolean(field.trim()),
  )
    ? (seller as InvoiceCompanySettings)
    : null;
}

function parseBuyerSnapshot(value: unknown): InvoicePartySnapshot | null {
  if (!isRecord(value)) return null;
  if (
    typeof value.name !== 'string' ||
    typeof value.address !== 'string' ||
    typeof value.state !== 'string'
  )
    return null;
  return {
    name: value.name,
    address: value.address,
    state: value.state,
    ...(typeof value.gstin === 'string' ? { gstin: value.gstin } : {}),
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
