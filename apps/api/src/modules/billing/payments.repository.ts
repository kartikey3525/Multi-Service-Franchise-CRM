import { randomUUID } from 'node:crypto';
import mongoose, { Types } from 'mongoose';
import { InvoiceModel, PaymentModel, PaymentProofModel } from './models.js';

export type NewPaymentProof = Readonly<{
  invoiceId: string;
  uploadedBy: string;
  contentType: string;
  size: number;
}>;

export type NewPayment = Readonly<{
  invoiceId: string;
  amountPaise: number;
  method: string;
  reference: string;
  proofId: string;
  recordedBy: string;
  paidAt: Date;
  idempotencyKeyHash: string;
  payloadHash: string;
}>;

export class MongoosePaymentsRepository {
  async createProof(input: NewPaymentProof) {
    if (!Types.ObjectId.isValid(input.invoiceId) || !Types.ObjectId.isValid(input.uploadedBy))
      throw new Error('INVOICE_NOT_FOUND');
    const invoice = await InvoiceModel.findOne({
      _id: input.invoiceId,
      kind: 'plan',
      status: 'issued',
    })
      .select('_id')
      .lean()
      .exec();
    if (!invoice) throw new Error('INVOICE_NOT_PAYABLE');
    const fileKey = `payments/${input.invoiceId}/${randomUUID()}`;
    const proof = await PaymentProofModel.create({
      invoiceId: invoice._id,
      uploadedBy: new Types.ObjectId(input.uploadedBy),
      fileKey,
      contentType: input.contentType,
      size: input.size,
      status: 'pending_upload',
    });
    return { id: String(proof._id), fileKey };
  }

  async completeProof(proofId: string, uploadedBy: string): Promise<boolean> {
    if (!Types.ObjectId.isValid(proofId) || !Types.ObjectId.isValid(uploadedBy)) return false;
    const changed = await PaymentProofModel.updateOne(
      {
        _id: new Types.ObjectId(proofId),
        uploadedBy: new Types.ObjectId(uploadedBy),
        status: 'pending_upload',
      },
      { $set: { status: 'uploaded' } },
    ).exec();
    return changed.modifiedCount === 1;
  }

  async findPendingProofFileKey(proofId: string, uploadedBy: string): Promise<string | null> {
    if (!Types.ObjectId.isValid(proofId) || !Types.ObjectId.isValid(uploadedBy)) return null;
    const proof = await PaymentProofModel.findOne({
      _id: new Types.ObjectId(proofId),
      uploadedBy: new Types.ObjectId(uploadedBy),
      status: 'pending_upload',
    })
      .select('fileKey')
      .lean()
      .exec();
    return proof?.fileKey ?? null;
  }

  async invoiceNumber(invoiceId: string): Promise<number | undefined> {
    if (!Types.ObjectId.isValid(invoiceId)) return undefined;
    const invoice = await InvoiceModel.findById(invoiceId).select('invoiceNumber').lean().exec();
    return invoice?.invoiceNumber;
  }

  async findPayment(paymentId: string) {
    if (!Types.ObjectId.isValid(paymentId)) return null;
    return PaymentModel.findById(paymentId).lean().exec();
  }

  async proofForPayment(paymentId: string) {
    if (!Types.ObjectId.isValid(paymentId)) return null;
    const payment = await PaymentModel.findById(paymentId).select('proofFileKey').lean().exec();
    if (!payment?.proofFileKey) return null;
    return { fileKey: payment.proofFileKey, paymentId: String(payment._id) };
  }

  async record(
    input: NewPayment,
  ): Promise<{ payment: Record<string, unknown>; replayed: boolean }> {
    if (
      !Types.ObjectId.isValid(input.invoiceId) ||
      !Types.ObjectId.isValid(input.proofId) ||
      !Types.ObjectId.isValid(input.recordedBy)
    )
      throw new Error('INVOICE_NOT_PAYABLE');
    const prior = await PaymentModel.findOne({
      recordedBy: new Types.ObjectId(input.recordedBy),
      idempotencyKeyHash: input.idempotencyKeyHash,
    })
      .lean()
      .exec();
    if (prior) return replayOrConflict(prior, input.payloadHash);

    const session = await PaymentModel.startSession();
    try {
      let result: { payment: Record<string, unknown>; replayed: boolean } | undefined;
      await session.withTransaction(async () => {
        const sameRequest = await PaymentModel.findOne({
          recordedBy: new Types.ObjectId(input.recordedBy),
          idempotencyKeyHash: input.idempotencyKeyHash,
        })
          .session(session)
          .lean()
          .exec();
        if (sameRequest) {
          result = replayOrConflict(sameRequest, input.payloadHash);
          return;
        }
        const invoice = await InvoiceModel.findOne({
          _id: new Types.ObjectId(input.invoiceId),
          kind: 'plan',
          status: 'issued',
          totalPaise: input.amountPaise,
        })
          .session(session)
          .lean()
          .exec();
        if (!invoice) throw new Error('INVOICE_NOT_PAYABLE');
        const proof = await PaymentProofModel.findOne({
          _id: new Types.ObjectId(input.proofId),
          invoiceId: invoice._id,
          uploadedBy: new Types.ObjectId(input.recordedBy),
          status: 'uploaded',
        })
          .session(session)
          .lean()
          .exec();
        if (!proof) throw new Error('PAYMENT_PROOF_NOT_FOUND');
        const [created] = await PaymentModel.create(
          [
            {
              invoiceId: invoice._id,
              amountPaise: input.amountPaise,
              method: input.method,
              reference: input.reference,
              proofFileKey: proof.fileKey,
              recordedBy: new Types.ObjectId(input.recordedBy),
              paidAt: input.paidAt,
              idempotencyKeyHash: input.idempotencyKeyHash,
              payloadHash: input.payloadHash,
            },
          ],
          { session },
        );
        if (!created) throw new Error('PAYMENT_RECORD_FAILED');
        const invoiceChanged = await InvoiceModel.updateOne(
          { _id: invoice._id, status: 'issued' },
          { $set: { status: 'paid' } },
          { session },
        ).exec();
        if (invoiceChanged.modifiedCount !== 1) throw new Error('INVOICE_NOT_PAYABLE');
        const proofChanged = await PaymentProofModel.updateOne(
          { _id: proof._id, status: 'uploaded' },
          { $set: { status: 'attached' } },
          { session },
        ).exec();
        if (proofChanged.modifiedCount !== 1) throw new Error('PAYMENT_PROOF_NOT_FOUND');
        result = { payment: created.toObject(), replayed: false };
      });
      if (!result) throw new Error('PAYMENT_RECORD_FAILED');
      return result;
    } catch (error) {
      if (isDuplicateKey(error)) {
        const duplicate = await PaymentModel.findOne({
          recordedBy: new Types.ObjectId(input.recordedBy),
          idempotencyKeyHash: input.idempotencyKeyHash,
        })
          .lean()
          .exec();
        if (duplicate) return replayOrConflict(duplicate, input.payloadHash);
        throw new Error('PAYMENT_REFERENCE_ALREADY_USED');
      }
      throw error;
    } finally {
      await session.endSession();
    }
  }
}

function replayOrConflict(
  payment: Record<string, unknown>,
  payloadHash: string,
): { payment: Record<string, unknown>; replayed: boolean } {
  if (payment.payloadHash !== payloadHash) throw new Error('IDEMPOTENCY_KEY_REUSED');
  return { payment, replayed: true };
}

function isDuplicateKey(error: unknown): boolean {
  return (
    error instanceof mongoose.mongo.MongoServerError &&
    (error.code === 11000 || error.code === 11001)
  );
}
