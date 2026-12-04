import mongoose, { Schema, type Model } from 'mongoose';

export type Plan = Readonly<{
  key: string;
  name: string;
  tier: string;
  priceMinPaise: number;
  priceMaxPaise: number;
  idQuota: number | null;
  gstRateBp: number;
  features: Record<string, unknown>;
  active: boolean;
  needsReview: boolean;
  archivedAt?: Date;
}>;

export type InvoiceKind = 'plan' | 'order' | 'credit_note';
export type InvoiceStatus = 'draft' | 'issued' | 'paid' | 'void';
export type Invoice = Readonly<{
  financialYear?: string;
  invoiceNumber?: number;
  kind: InvoiceKind;
  partnerId?: mongoose.Types.ObjectId;
  orderId?: mongoose.Types.ObjectId;
  creditNoteForId?: mongoose.Types.ObjectId;
  subtotalPaise: number;
  taxPaise: number;
  cgstPaise: number;
  sgstPaise: number;
  igstPaise: number;
  totalPaise: number;
  status: InvoiceStatus;
  pdfKey?: string;
  issuedAt?: Date;
  buyerSnapshot?: Record<string, unknown>;
  sellerSnapshot?: Record<string, unknown>;
}>;

export type InvoiceLine = Readonly<{
  invoiceId: mongoose.Types.ObjectId;
  description: string;
  quantity: number;
  unitPaise: number;
  gstRateBp: number;
  subtotalPaise?: number;
  cgstPaise?: number;
  sgstPaise?: number;
  igstPaise?: number;
}>;

export type Payment = Readonly<{
  invoiceId: mongoose.Types.ObjectId;
  amountPaise: number;
  method: string;
  reference: string;
  proofFileKey?: string;
  recordedBy: mongoose.Types.ObjectId;
  paidAt: Date;
  idempotencyKeyHash?: string;
  payloadHash?: string;
}>;

export type PaymentProof = Readonly<{
  invoiceId: mongoose.Types.ObjectId;
  uploadedBy: mongoose.Types.ObjectId;
  fileKey: string;
  contentType: string;
  size: number;
  status: 'pending_upload' | 'uploaded' | 'attached';
}>;

export type InvoiceSequence = Readonly<{
  financialYear: string;
  lastNumber: number;
}>;

const planSchema = new Schema<Plan>(
  {
    key: { type: String, required: true, lowercase: true, trim: true, maxlength: 80 },
    name: { type: String, required: true, trim: true, maxlength: 160 },
    tier: { type: String, required: true, trim: true, maxlength: 80 },
    priceMinPaise: { type: Number, required: true, min: 0, validate: Number.isSafeInteger },
    priceMaxPaise: { type: Number, required: true, min: 0, validate: Number.isSafeInteger },
    idQuota: {
      type: Number,
      min: 0,
      validate: (value: number | null | undefined) => value == null || Number.isSafeInteger(value),
      default: null,
    },
    gstRateBp: {
      type: Number,
      required: true,
      min: 0,
      max: 100_000,
      validate: Number.isSafeInteger,
    },
    features: { type: Schema.Types.Mixed, default: {} },
    active: { type: Boolean, default: false, required: true },
    needsReview: { type: Boolean, default: true, required: true },
    archivedAt: Date,
  },
  { timestamps: true, versionKey: false, collection: 'plans' },
);
planSchema.index({ key: 1 }, { unique: true, name: 'plans_key_unique' });
planSchema.index({ active: 1, needsReview: 1, tier: 1 }, { name: 'plans_active_review_tier' });

const invoiceSchema = new Schema<Invoice>(
  {
    financialYear: { type: String, match: /^\d{4}-\d{2}$/ },
    invoiceNumber: { type: Number, min: 1, validate: Number.isSafeInteger },
    kind: { type: String, enum: ['plan', 'order', 'credit_note'], required: true },
    partnerId: { type: Schema.Types.ObjectId },
    orderId: { type: Schema.Types.ObjectId },
    creditNoteForId: { type: Schema.Types.ObjectId },
    subtotalPaise: { type: Number, required: true, min: 0, validate: Number.isSafeInteger },
    taxPaise: { type: Number, required: true, min: 0, validate: Number.isSafeInteger },
    cgstPaise: { type: Number, min: 0, validate: Number.isSafeInteger, default: 0 },
    sgstPaise: { type: Number, min: 0, validate: Number.isSafeInteger, default: 0 },
    igstPaise: { type: Number, min: 0, validate: Number.isSafeInteger, default: 0 },
    totalPaise: { type: Number, required: true, min: 0, validate: Number.isSafeInteger },
    status: {
      type: String,
      enum: ['draft', 'issued', 'paid', 'void'],
      default: 'draft',
      required: true,
    },
    pdfKey: { type: String, trim: true, maxlength: 512 },
    issuedAt: Date,
    buyerSnapshot: { type: Schema.Types.Mixed },
    sellerSnapshot: { type: Schema.Types.Mixed },
  },
  { timestamps: true, versionKey: false, collection: 'invoices' },
);
invoiceSchema.index(
  { financialYear: 1, invoiceNumber: 1 },
  {
    unique: true,
    partialFilterExpression: {
      financialYear: { $type: 'string' },
      invoiceNumber: { $type: 'number' },
    },
    name: 'invoices_fy_number_unique',
  },
);
invoiceSchema.index({ partnerId: 1, createdAt: -1 }, { name: 'invoices_partner_created' });
invoiceSchema.index({ status: 1, createdAt: -1 }, { name: 'invoices_status_created' });
invoiceSchema.index(
  { orderId: 1 },
  {
    unique: true,
    partialFilterExpression: { kind: 'order', orderId: { $type: 'objectId' } },
    name: 'invoices_order_unique',
  },
);
invoiceSchema.index(
  { creditNoteForId: 1 },
  {
    unique: true,
    partialFilterExpression: { creditNoteForId: { $type: 'objectId' } },
    name: 'invoices_credit_note_origin_unique',
  },
);

const invoiceLineSchema = new Schema<InvoiceLine>(
  {
    invoiceId: { type: Schema.Types.ObjectId, required: true },
    description: { type: String, required: true, trim: true, maxlength: 500 },
    quantity: { type: Number, required: true, min: 1, validate: Number.isSafeInteger },
    unitPaise: { type: Number, required: true, min: 0, validate: Number.isSafeInteger },
    gstRateBp: {
      type: Number,
      required: true,
      min: 0,
      max: 100_000,
      validate: Number.isSafeInteger,
    },
    subtotalPaise: { type: Number, min: 0, validate: Number.isSafeInteger },
    cgstPaise: { type: Number, min: 0, validate: Number.isSafeInteger },
    sgstPaise: { type: Number, min: 0, validate: Number.isSafeInteger },
    igstPaise: { type: Number, min: 0, validate: Number.isSafeInteger },
  },
  { timestamps: true, versionKey: false, collection: 'invoice_lines' },
);
invoiceLineSchema.index({ invoiceId: 1, _id: 1 }, { name: 'invoice_lines_invoice' });

const paymentSchema = new Schema<Payment>(
  {
    invoiceId: { type: Schema.Types.ObjectId, required: true },
    amountPaise: { type: Number, required: true, min: 1, validate: Number.isSafeInteger },
    method: { type: String, required: true, trim: true, maxlength: 80 },
    reference: { type: String, required: true, trim: true, maxlength: 160 },
    proofFileKey: { type: String, trim: true, maxlength: 512 },
    recordedBy: { type: Schema.Types.ObjectId, required: true },
    paidAt: { type: Date, required: true },
    idempotencyKeyHash: { type: String, match: /^[a-f0-9]{64}$/u },
    payloadHash: { type: String, match: /^[a-f0-9]{64}$/u },
  },
  { timestamps: true, versionKey: false, collection: 'payments' },
);
paymentSchema.index(
  { reference: 1, method: 1 },
  { unique: true, name: 'payments_reference_method_unique' },
);
paymentSchema.index({ invoiceId: 1, paidAt: -1 }, { name: 'payments_invoice_paid' });
paymentSchema.index(
  { recordedBy: 1, idempotencyKeyHash: 1 },
  {
    unique: true,
    partialFilterExpression: { idempotencyKeyHash: { $type: 'string' } },
    name: 'payments_actor_idempotency_unique',
  },
);

const paymentProofSchema = new Schema<PaymentProof>(
  {
    invoiceId: { type: Schema.Types.ObjectId, required: true },
    uploadedBy: { type: Schema.Types.ObjectId, required: true },
    fileKey: { type: String, required: true, trim: true, maxlength: 512 },
    contentType: { type: String, required: true, maxlength: 100 },
    size: { type: Number, required: true, min: 1, validate: Number.isSafeInteger },
    status: {
      type: String,
      enum: ['pending_upload', 'uploaded', 'attached'],
      default: 'pending_upload',
      required: true,
    },
  },
  { timestamps: true, versionKey: false, collection: 'payment_proofs' },
);
paymentProofSchema.index({ fileKey: 1 }, { unique: true, name: 'payment_proofs_file_unique' });
paymentProofSchema.index(
  { invoiceId: 1, uploadedBy: 1, createdAt: -1 },
  { name: 'payment_proofs_invoice_actor' },
);

const invoiceSequenceSchema = new Schema<InvoiceSequence>(
  {
    financialYear: { type: String, required: true, match: /^\d{4}-\d{2}$/ },
    lastNumber: { type: Number, required: true, min: 0, validate: Number.isSafeInteger },
  },
  { versionKey: false, collection: 'invoice_sequences' },
);
invoiceSequenceSchema.index(
  { financialYear: 1 },
  { unique: true, name: 'invoice_sequences_fy_unique' },
);

function model<T>(name: string, schema: Schema<T>, collection: string): Model<T> {
  return (
    (mongoose.models[name] as Model<T> | undefined) ?? mongoose.model<T>(name, schema, collection)
  );
}

export const PlanModel = model<Plan>('Plan', planSchema, 'plans');
export const InvoiceModel = model<Invoice>('Invoice', invoiceSchema, 'invoices');
export const InvoiceLineModel = model<InvoiceLine>(
  'InvoiceLine',
  invoiceLineSchema,
  'invoice_lines',
);
export const PaymentModel = model<Payment>('Payment', paymentSchema, 'payments');
export const PaymentProofModel = model<PaymentProof>(
  'PaymentProof',
  paymentProofSchema,
  'payment_proofs',
);
export const InvoiceSequenceModel = model<InvoiceSequence>(
  'InvoiceSequence',
  invoiceSequenceSchema,
  'invoice_sequences',
);
