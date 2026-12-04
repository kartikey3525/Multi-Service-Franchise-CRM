import { Types } from 'mongoose';
import { InvoiceModel } from './models.js';

export type AdminInvoiceRow = Readonly<{
  id: string;
  financialYear?: string;
  invoiceNumber?: number;
  kind: string;
  partnerId?: string;
  subtotalPaise: number;
  taxPaise: number;
  totalPaise: number;
  status: string;
  issuedAt?: Date;
}>;

export class MongooseAdminInvoicesRepository {
  async list(page: number, pageSize: number) {
    const filter = {};
    const [invoices, total] = await Promise.all([
      InvoiceModel.find(filter)
        .select(
          'financialYear invoiceNumber kind partnerId subtotalPaise taxPaise totalPaise status issuedAt',
        )
        .sort({ createdAt: -1, _id: -1 })
        .skip((page - 1) * pageSize)
        .limit(pageSize)
        .lean()
        .exec(),
      InvoiceModel.countDocuments(filter).exec(),
    ]);
    return {
      items: invoices.map((invoice) => ({
        id: String(invoice._id),
        ...(invoice.financialYear ? { financialYear: invoice.financialYear } : {}),
        ...(invoice.invoiceNumber ? { invoiceNumber: invoice.invoiceNumber } : {}),
        kind: invoice.kind,
        ...(invoice.partnerId ? { partnerId: String(invoice.partnerId) } : {}),
        subtotalPaise: invoice.subtotalPaise,
        taxPaise: invoice.taxPaise,
        totalPaise: invoice.totalPaise,
        status: invoice.status,
        ...(invoice.issuedAt ? { issuedAt: invoice.issuedAt } : {}),
      })),
      page,
      pageSize,
      total,
    };
  }

  async find(id: string) {
    if (!Types.ObjectId.isValid(id)) return null;
    return InvoiceModel.findById(id)
      .select('kind partnerId status invoiceNumber financialYear totalPaise creditNoteForId')
      .lean()
      .exec();
  }

  async voidDraft(id: string) {
    if (!Types.ObjectId.isValid(id)) return null;
    return InvoiceModel.findOneAndUpdate(
      {
        _id: id,
        status: 'draft',
        invoiceNumber: { $exists: false },
        financialYear: { $exists: false },
      },
      { $set: { status: 'void' } },
      { returnDocument: 'after', runValidators: true },
    )
      .select('kind status totalPaise')
      .lean()
      .exec();
  }

  async findCreditNoteFor(originalInvoiceId: string) {
    if (!Types.ObjectId.isValid(originalInvoiceId)) return null;
    return InvoiceModel.findOne({ kind: 'credit_note', creditNoteForId: originalInvoiceId })
      .select('_id kind status invoiceNumber financialYear totalPaise')
      .lean()
      .exec();
  }
}
