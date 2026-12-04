import { Types, type ClientSession } from 'mongoose';
import { InvoiceLineModel, InvoiceModel, type InvoiceKind } from './models.js';

export type InvoiceDraftLine = Readonly<{
  description: string;
  quantity: number;
  unitPaise: number;
  gstRateBp: number;
}>;

export type InvoicePartySnapshot = Readonly<{
  name: string;
  address: string;
  state: string;
  gstin?: string;
}>;

export type CreateInvoiceDraft = Readonly<{
  kind: 'plan' | 'order';
  partnerId?: string;
  orderId?: string;
  buyer: InvoicePartySnapshot;
  lines: readonly InvoiceDraftLine[];
}>;

export class MongooseInvoiceRepository {
  async findOrderInvoice(orderId: string, transactionSession?: ClientSession) {
    if (!Types.ObjectId.isValid(orderId)) return null;
    return InvoiceModel.findOne({ kind: 'order', orderId: new Types.ObjectId(orderId) })
      .session(transactionSession ?? null)
      .lean()
      .exec();
  }

  async createDraft(input: CreateInvoiceDraft, transactionSession?: ClientSession) {
    validateDraft(input);
    const subtotalPaise = sumSafe(
      input.lines.map((line) => multiplySafe(line.quantity, line.unitPaise)),
    );
    const session = transactionSession ?? (await InvoiceModel.startSession());
    try {
      let created:
        { invoice: Record<string, unknown>; lines: Array<Record<string, unknown>> } | undefined;
      const create = async () => {
        const [invoice] = await InvoiceModel.create(
          [
            {
              kind: input.kind,
              ...(input.partnerId ? { partnerId: new Types.ObjectId(input.partnerId) } : {}),
              ...(input.orderId ? { orderId: new Types.ObjectId(input.orderId) } : {}),
              subtotalPaise,
              taxPaise: 0,
              cgstPaise: 0,
              sgstPaise: 0,
              igstPaise: 0,
              totalPaise: subtotalPaise,
              status: 'draft',
              buyerSnapshot: input.buyer,
            },
          ],
          { session },
        );
        if (!invoice) throw new Error('INVOICE_DRAFT_CREATE_FAILED');
        const lines = await InvoiceLineModel.create(
          input.lines.map((line) => ({ invoiceId: invoice._id, ...line })),
          { session },
        );
        created = {
          invoice: invoice.toObject() as Record<string, unknown>,
          lines: lines.map((line) => line.toObject() as Record<string, unknown>),
        };
      };
      if (transactionSession) await create();
      else await session.withTransaction(create);
      if (!created) throw new Error('INVOICE_DRAFT_CREATE_FAILED');
      return created;
    } finally {
      if (!transactionSession) await session.endSession();
    }
  }

  async findDraft(id: string, transactionSession?: ClientSession) {
    if (!Types.ObjectId.isValid(id)) return null;
    const invoice = await InvoiceModel.findOne({ _id: id, status: 'draft' })
      .session(transactionSession ?? null)
      .lean()
      .exec();
    if (!invoice) return null;
    const lines = await InvoiceLineModel.find({ invoiceId: invoice._id })
      .session(transactionSession ?? null)
      .sort({ _id: 1 })
      .lean()
      .exec();
    return { invoice, lines };
  }

  async updateDraft(id: string, patch: Readonly<{ buyer?: InvoicePartySnapshot }>) {
    if (!Types.ObjectId.isValid(id)) return null;
    return InvoiceModel.findOneAndUpdate(
      { _id: id, status: 'draft', invoiceNumber: { $exists: false } },
      { $set: patch.buyer ? { buyerSnapshot: patch.buyer } : {} },
      { returnDocument: 'after', runValidators: true },
    )
      .lean()
      .exec();
  }

  async createCreditNoteDraft(originalInvoiceId: string, transactionSession?: ClientSession) {
    if (!Types.ObjectId.isValid(originalInvoiceId)) throw new Error('ORIGINAL_INVOICE_NOT_FOUND');
    const original = await InvoiceModel.findOne({
      _id: originalInvoiceId,
      status: { $in: ['issued', 'paid'] },
      invoiceNumber: { $exists: true },
    })
      .session(transactionSession ?? null)
      .lean()
      .exec();
    if (!original) throw new Error('ORIGINAL_INVOICE_NOT_ISSUED');
    if (await InvoiceModel.exists({ kind: 'credit_note', creditNoteForId: original._id }).exec())
      throw new Error('CREDIT_NOTE_ALREADY_EXISTS');
    const originalLines = await InvoiceLineModel.find({ invoiceId: original._id })
      .session(transactionSession ?? null)
      .sort({ _id: 1 })
      .lean()
      .exec();
    if (originalLines.length === 0) throw new Error('ORIGINAL_INVOICE_HAS_NO_LINES');
    const session = transactionSession ?? (await InvoiceModel.startSession());
    try {
      let created: Record<string, unknown> | undefined;
      const create = async () => {
        if (
          await InvoiceModel.exists({ kind: 'credit_note', creditNoteForId: original._id })
            .session(session)
            .exec()
        )
          throw new Error('CREDIT_NOTE_ALREADY_EXISTS');
        const [creditNote] = await InvoiceModel.create(
          [
            {
              kind: 'credit_note' satisfies InvoiceKind,
              creditNoteForId: original._id,
              ...(original.partnerId ? { partnerId: original.partnerId } : {}),
              ...(original.orderId ? { orderId: original.orderId } : {}),
              subtotalPaise: original.subtotalPaise,
              taxPaise: 0,
              cgstPaise: 0,
              sgstPaise: 0,
              igstPaise: 0,
              totalPaise: original.subtotalPaise,
              status: 'draft',
              buyerSnapshot: original.buyerSnapshot ?? {},
            },
          ],
          { session },
        );
        if (!creditNote) throw new Error('CREDIT_NOTE_CREATE_FAILED');
        await InvoiceLineModel.create(
          originalLines.map((line) => ({
            invoiceId: creditNote._id,
            description: `Credit: ${line.description}`,
            quantity: line.quantity,
            unitPaise: line.unitPaise,
            gstRateBp: line.gstRateBp,
          })),
          { session },
        );
        created = creditNote.toObject() as Record<string, unknown>;
      };
      if (transactionSession) await create();
      else await session.withTransaction(create);
      if (!created) throw new Error('CREDIT_NOTE_CREATE_FAILED');
      return created;
    } catch (error) {
      if (isDuplicateKey(error)) throw new Error('CREDIT_NOTE_ALREADY_EXISTS');
      throw error;
    } finally {
      if (!transactionSession) await session.endSession();
    }
  }
}

function validateDraft(input: CreateInvoiceDraft): void {
  if (input.lines.length < 1 || input.lines.length > 100) throw new Error('INVALID_INVOICE_LINES');
  if (input.partnerId && !Types.ObjectId.isValid(input.partnerId))
    throw new Error('INVALID_PARTNER');
  if (input.orderId && !Types.ObjectId.isValid(input.orderId)) throw new Error('INVALID_ORDER');
  for (const line of input.lines) {
    if (
      !line.description.trim() ||
      line.description.length > 500 ||
      !Number.isSafeInteger(line.quantity) ||
      line.quantity < 1 ||
      !Number.isSafeInteger(line.unitPaise) ||
      line.unitPaise < 0 ||
      !Number.isSafeInteger(line.gstRateBp) ||
      line.gstRateBp < 0 ||
      line.gstRateBp > 100_000
    )
      throw new Error('INVALID_INVOICE_LINES');
    multiplySafe(line.quantity, line.unitPaise);
  }
  if (!input.buyer.name.trim() || !input.buyer.address.trim() || !input.buyer.state.trim())
    throw new Error('INVALID_INVOICE_BUYER');
  if (
    input.buyer.name.length > 160 ||
    input.buyer.address.length > 1_000 ||
    input.buyer.state.length > 80 ||
    (input.buyer.gstin?.length ?? 0) > 32
  )
    throw new Error('INVALID_INVOICE_BUYER');
}

function multiplySafe(left: number, right: number): number {
  const result = left * right;
  if (!Number.isSafeInteger(result)) throw new Error('INVOICE_AMOUNT_OUT_OF_RANGE');
  return result;
}

function sumSafe(values: readonly number[]): number {
  const result = values.reduce((sum, value) => sum + value, 0);
  if (!Number.isSafeInteger(result)) throw new Error('INVOICE_AMOUNT_OUT_OF_RANGE');
  return result;
}

function isDuplicateKey(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === 11000;
}
