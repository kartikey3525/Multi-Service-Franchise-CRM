import mongoose from 'mongoose';
import { InvoiceLineModel, InvoiceModel, InvoiceSequenceModel, type Invoice } from './models.js';

export function financialYearFor(date: Date): string {
  if (!Number.isFinite(date.getTime())) throw new Error('INVALID_INVOICE_DATE');
  const startYear = date.getUTCMonth() >= 3 ? date.getUTCFullYear() : date.getUTCFullYear() - 1;
  return `${startYear}-${String((startYear + 1) % 100).padStart(2, '0')}`;
}

/** The invoice row and sequence increment commit together, so aborted work consumes no number. */
export class MongooseInvoiceNumberRepository {
  async createNumberedInvoice(
    invoice: Omit<Invoice, 'financialYear' | 'invoiceNumber' | 'status'> & {
      status: 'issued';
      issuedAt: Date;
    },
    date = new Date(),
  ): Promise<Invoice> {
    const financialYear = financialYearFor(date);
    const session = await InvoiceModel.startSession();
    try {
      let created: Invoice | undefined;
      await session.withTransaction(async () => {
        const sequence = await InvoiceSequenceModel.findOneAndUpdate(
          { financialYear },
          { $inc: { lastNumber: 1 } },
          { upsert: true, returnDocument: 'after', session, setDefaultsOnInsert: true },
        )
          .lean()
          .exec();
        if (!sequence) throw new Error('INVOICE_SEQUENCE_UNAVAILABLE');
        const [row] = await InvoiceModel.create(
          [{ ...invoice, financialYear, invoiceNumber: sequence.lastNumber }],
          { session },
        );
        if (!row) throw new Error('INVOICE_CREATE_FAILED');
        created = row.toObject();
      });
      if (!created) throw new Error('INVOICE_CREATE_FAILED');
      return created;
    } finally {
      await session.endSession();
    }
  }

  /** Assign a number only while issuing an unnumbered draft; all three writes commit together. */
  async issueDraftInvoice(
    invoiceId: string,
    update: Pick<
      Invoice,
      | 'subtotalPaise'
      | 'taxPaise'
      | 'cgstPaise'
      | 'sgstPaise'
      | 'igstPaise'
      | 'totalPaise'
      | 'sellerSnapshot'
      | 'buyerSnapshot'
    >,
    lineTaxes: ReadonlyArray<{
      lineId: string;
      subtotalPaise: number;
      cgstPaise: number;
      sgstPaise: number;
      igstPaise: number;
    }>,
    date = new Date(),
    transactionSession?: mongoose.ClientSession,
  ): Promise<Invoice> {
    if (!mongoose.Types.ObjectId.isValid(invoiceId)) throw new Error('INVOICE_NOT_FOUND');
    const financialYear = financialYearFor(date);
    const session = transactionSession ?? (await InvoiceModel.startSession());
    try {
      let issued: Invoice | undefined;
      const issue = async () => {
        const draft = await InvoiceModel.findOne({
          _id: invoiceId,
          status: 'draft',
          invoiceNumber: { $exists: false },
        })
          .session(session)
          .lean()
          .exec();
        if (!draft) throw new Error('INVOICE_NOT_DRAFT');
        const lines = await InvoiceLineModel.find({ invoiceId: draft._id })
          .session(session)
          .select('_id')
          .lean()
          .exec();
        if (lines.length !== lineTaxes.length) throw new Error('INVOICE_LINES_CHANGED');
        const taxById = new Map(lineTaxes.map((line) => [line.lineId, line]));
        if (lines.some(({ _id }) => !taxById.has(String(_id))))
          throw new Error('INVOICE_LINES_CHANGED');
        const sequence = await InvoiceSequenceModel.findOneAndUpdate(
          { financialYear },
          { $inc: { lastNumber: 1 } },
          { upsert: true, returnDocument: 'after', session, setDefaultsOnInsert: true },
        )
          .lean()
          .exec();
        if (!sequence) throw new Error('INVOICE_SEQUENCE_UNAVAILABLE');
        for (const line of lineTaxes) {
          const changed = await InvoiceLineModel.updateOne(
            { _id: line.lineId, invoiceId: draft._id },
            {
              $set: {
                subtotalPaise: line.subtotalPaise,
                cgstPaise: line.cgstPaise,
                sgstPaise: line.sgstPaise,
                igstPaise: line.igstPaise,
              },
            },
            { session },
          ).exec();
          if (changed.modifiedCount !== 1) throw new Error('INVOICE_LINES_CHANGED');
        }
        const updated = await InvoiceModel.findOneAndUpdate(
          { _id: draft._id, status: 'draft', invoiceNumber: { $exists: false } },
          {
            $set: {
              ...update,
              financialYear,
              invoiceNumber: sequence.lastNumber,
              status: 'issued',
              issuedAt: date,
            },
          },
          { returnDocument: 'after', runValidators: true, session },
        )
          .lean()
          .exec();
        if (!updated) throw new Error('INVOICE_NOT_DRAFT');
        issued = updated;
      };
      if (transactionSession) await issue();
      else await session.withTransaction(issue);
      if (!issued) throw new Error('INVOICE_ISSUE_FAILED');
      return issued;
    } finally {
      if (!transactionSession) await session.endSession();
    }
  }
}

export type NumberedInvoiceInput = Omit<Invoice, 'financialYear' | 'invoiceNumber' | 'status'> & {
  status: 'issued';
  issuedAt: Date;
};
export type BillingMongoSession = mongoose.ClientSession;
