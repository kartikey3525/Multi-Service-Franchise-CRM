import { createHash } from 'node:crypto';
import { Types } from 'mongoose';
import type { AuditRepository } from '../audit/audit.repository.js';
import type { Actor } from '../identity/actor.js';
import type { PermissionResolver } from '../identity/permissions.js';
import type { InvoiceSettingsProvider } from './invoice-settings.repository.js';
import { MongoosePaymentsRepository } from './payments.repository.js';

const allowedTypes = new Set(['application/pdf', 'image/jpeg', 'image/png']);
const maxProofSize = 10 * 1024 * 1024;

export interface PaymentFileSigner {
  signPut(key: string, contentType: string, size: number): Promise<string>;
  signGet(key: string): Promise<string>;
  objectExists(key: string): Promise<boolean>;
}

export type PaymentInput = Readonly<{
  invoiceId: string;
  amountPaise: number;
  method: string;
  reference: string;
  proofId: string;
  paidAt?: Date;
  idempotencyKey: string;
}>;

export class PaymentsService {
  constructor(
    private readonly repository: MongoosePaymentsRepository,
    private readonly settings: InvoiceSettingsProvider,
    private readonly permissions: PermissionResolver,
    private readonly files: PaymentFileSigner,
    private readonly audit: AuditRepository,
  ) {}

  async prepareProofUpload(
    actor: Actor,
    input: Readonly<{ invoiceId: string; contentType: string; size: number }>,
  ) {
    await this.authorize(actor);
    await this.assertEnabled();
    if (
      !Types.ObjectId.isValid(input.invoiceId) ||
      !allowedTypes.has(input.contentType) ||
      !Number.isSafeInteger(input.size) ||
      input.size <= 0 ||
      input.size > maxProofSize
    )
      throw new Error('INVALID_PAYMENT_PROOF');
    const proof = await this.repository.createProof({
      invoiceId: input.invoiceId,
      uploadedBy: actor.userId,
      contentType: input.contentType,
      size: input.size,
    });
    try {
      const uploadUrl = await this.files.signPut(proof.fileKey, input.contentType, input.size);
      return {
        proofId: proof.id,
        uploadUrl,
        headers: { 'content-type': input.contentType },
      };
    } catch {
      throw new Error('PAYMENT_PROOF_STORAGE_UNAVAILABLE');
    }
  }

  async completeProofUpload(actor: Actor, proofId: string): Promise<void> {
    await this.authorize(actor);
    await this.assertEnabled();
    const fileKey = await this.repository.findPendingProofFileKey(proofId, actor.userId);
    if (!fileKey || !(await this.files.objectExists(fileKey)))
      throw new Error('PAYMENT_PROOF_NOT_FOUND');
    if (!(await this.repository.completeProof(proofId, actor.userId)))
      throw new Error('PAYMENT_PROOF_NOT_FOUND');
  }

  async record(actor: Actor, input: PaymentInput) {
    await this.authorize(actor);
    await this.assertEnabled();
    validatePaymentInput(input);
    const keyHash = sha256(input.idempotencyKey);
    const payloadHash = sha256(
      JSON.stringify({
        invoiceId: input.invoiceId,
        amountPaise: input.amountPaise,
        method: input.method.trim(),
        reference: input.reference.trim(),
        proofId: input.proofId,
        ...(input.paidAt ? { paidAt: input.paidAt.toISOString() } : {}),
      }),
    );
    const { payment, replayed } = await this.repository.record({
      invoiceId: input.invoiceId,
      amountPaise: input.amountPaise,
      method: input.method.trim(),
      reference: input.reference.trim(),
      proofId: input.proofId,
      recordedBy: actor.userId,
      paidAt: input.paidAt ?? new Date(),
      idempotencyKeyHash: keyHash,
      payloadHash,
    });
    if (!replayed) {
      const paymentId = String(payment._id);
      const invoiceNumber = await this.repository.invoiceNumber(input.invoiceId);
      await this.audit.append({
        actorUserId: new Types.ObjectId(actor.userId),
        action: 'invoice.payment.recorded',
        entity: 'payment',
        entityId: paymentId,
        after: {
          paymentId,
          invoiceId: input.invoiceId,
          ...(invoiceNumber ? { invoiceNumber } : {}),
          amountPaise: input.amountPaise,
        },
      });
    }
    return { paymentId: String(payment._id), replayed };
  }

  async proofDownloadUrl(actor: Actor, paymentId: string): Promise<string> {
    await this.authorize(actor);
    await this.assertEnabled();
    const payment = await this.repository.proofForPayment(paymentId);
    if (!payment || !(await this.files.objectExists(payment.fileKey)))
      throw new Error('PAYMENT_PROOF_NOT_FOUND');
    return this.files.signGet(payment.fileKey);
  }

  private async authorize(actor: Actor): Promise<void> {
    if (!actor?.userId || actor.kind !== 'admin') throw new Error('FORBIDDEN');
    const permissions = await this.permissions.permissionsForUser(actor.userId, actor.kind);
    if (!permissions.has('invoices.manage')) throw new Error('FORBIDDEN');
  }

  private async assertEnabled(): Promise<void> {
    if (!(await this.settings.getInvoiceCompanySettings())) throw new Error('PAYMENTS_DISABLED');
  }
}

function validatePaymentInput(input: PaymentInput): void {
  if (
    !Types.ObjectId.isValid(input.invoiceId) ||
    !Types.ObjectId.isValid(input.proofId) ||
    !Number.isSafeInteger(input.amountPaise) ||
    input.amountPaise <= 0 ||
    !/^[a-z][a-z0-9_-]{1,39}$/u.test(input.method.trim()) ||
    input.reference.trim().length < 1 ||
    input.reference.trim().length > 160 ||
    input.idempotencyKey.length < 16 ||
    input.idempotencyKey.length > 200 ||
    (input.paidAt && !Number.isFinite(input.paidAt.getTime()))
  )
    throw new Error('INVALID_PAYMENT');
}

function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}
