import mongoose, { Schema, type Connection, type Model } from 'mongoose';
import { orderStatuses, type OrderStatus } from '@crm/shared';

export type Customer = Readonly<{
  partnerId: mongoose.Types.ObjectId;
  sourceLeadId?: mongoose.Types.ObjectId;
  name: string;
  mobile: string;
  email?: string;
  businessName?: string;
  billingAddress?: string;
  billingState?: string;
  gstin?: string;
  businesses?: readonly Readonly<{
    name: string;
    gstin?: string;
    billingAddress?: string;
    billingState?: string;
  }>[];
  panEnc?: string;
  notes?: string;
  status: 'active' | 'inactive';
}>;

export type Order = Readonly<{
  number: string;
  partnerId: mongoose.Types.ObjectId;
  clientDraftKey?: string;
  recurrenceSourceOrderId?: mongoose.Types.ObjectId;
  submissionIdempotencyHash?: string;
  termsVersion?: string;
  customerId: mongoose.Types.ObjectId;
  serviceId: mongoose.Types.ObjectId;
  formVersion: number;
  formData: Record<string, unknown>;
  status: OrderStatus;
  pricePaise: number;
  gstPaise: number;
  customerFeePaise: number;
  documents: readonly Readonly<{
    _id?: mongoose.Types.ObjectId;
    purpose?: 'input' | 'query_answer' | 'output';
    documentType: string;
    fileKey: string;
    fileName: string;
    contentType: string;
    size: number;
    status: 'pending_upload' | 'uploaded';
  }>[];
  holdEntryId?: mongoose.Types.ObjectId;
  assignedTo?: mongoose.Types.ObjectId;
  slaDueAt?: Date;
  slaPausedTotalSubmittedSec: number;
  queries: readonly Readonly<{
    _id?: mongoose.Types.ObjectId;
    raisedBy: mongoose.Types.ObjectId;
    reason: string;
    dueAt: Date;
    openedAt: Date;
    answeredAt?: Date;
    answer?: string;
    documentIds?: readonly mongoose.Types.ObjectId[];
  }>[];
  submittedAt?: Date;
  completedAt?: Date;
  createdAt?: Date;
}>;

export type OrderEvent = Readonly<{
  orderId: mongoose.Types.ObjectId;
  partnerId: mongoose.Types.ObjectId;
  actorId: mongoose.Types.ObjectId;
  actorKind: 'partner' | 'admin' | 'system';
  eventType: string;
  fromStatus?: OrderStatus;
  toStatus?: OrderStatus;
  details?: Record<string, unknown>;
}>;

const customerSchema = new Schema<Customer>(
  {
    partnerId: { type: Schema.Types.ObjectId, required: true },
    sourceLeadId: Schema.Types.ObjectId,
    name: { type: String, required: true, trim: true, maxlength: 160 },
    mobile: { type: String, required: true, trim: true, maxlength: 32 },
    email: { type: String, lowercase: true, trim: true, maxlength: 320 },
    businessName: { type: String, trim: true, maxlength: 200 },
    billingAddress: { type: String, trim: true, maxlength: 1_000 },
    billingState: { type: String, trim: true, maxlength: 80 },
    gstin: { type: String, uppercase: true, trim: true, maxlength: 32 },
    businesses: {
      type: [
        new Schema(
          {
            name: { type: String, required: true, trim: true, maxlength: 200 },
            gstin: { type: String, uppercase: true, trim: true, maxlength: 32 },
            billingAddress: { type: String, trim: true, maxlength: 1_000 },
            billingState: { type: String, trim: true, maxlength: 80 },
          },
          { _id: true, versionKey: false },
        ),
      ],
      default: [],
      validate: [(value: unknown[]) => value.length <= 20, 'At most 20 businesses are allowed'],
    },
    panEnc: { type: String, select: false },
    notes: { type: String, trim: true, maxlength: 4_000 },
    status: { type: String, enum: ['active', 'inactive'], required: true, default: 'active' },
  },
  { timestamps: true, versionKey: false, collection: 'customers' },
);
customerSchema.index({ partnerId: 1, createdAt: -1 }, { name: 'customers_partner_created' });
customerSchema.index({ partnerId: 1, mobile: 1 }, { name: 'customers_partner_mobile' });
customerSchema.index({ partnerId: 1, gstin: 1 }, { name: 'customers_partner_gstin' });
customerSchema.index(
  { partnerId: 1, sourceLeadId: 1 },
  {
    unique: true,
    partialFilterExpression: { sourceLeadId: { $type: 'objectId' } },
    name: 'customers_partner_source_lead_unique',
  },
);

const orderSchema = new Schema<Order>(
  {
    number: { type: String, required: true, trim: true, maxlength: 80 },
    partnerId: { type: Schema.Types.ObjectId, required: true },
    clientDraftKey: { type: String, trim: true, maxlength: 36 },
    recurrenceSourceOrderId: Schema.Types.ObjectId,
    submissionIdempotencyHash: { type: String, match: /^[a-f0-9]{64}$/u },
    termsVersion: { type: String, trim: true, maxlength: 100 },
    customerId: { type: Schema.Types.ObjectId, required: true },
    serviceId: { type: Schema.Types.ObjectId, required: true },
    formVersion: { type: Number, required: true, min: 1, validate: Number.isSafeInteger },
    formData: { type: Schema.Types.Mixed, required: true, default: {} },
    status: { type: String, enum: orderStatuses, required: true, default: 'draft' },
    pricePaise: { type: Number, required: true, min: 0, validate: Number.isSafeInteger },
    gstPaise: { type: Number, required: true, min: 0, validate: Number.isSafeInteger },
    customerFeePaise: {
      type: Number,
      required: true,
      min: 0,
      validate: Number.isSafeInteger,
      default: 0,
    },
    documents: {
      type: [
        new Schema(
          {
            documentType: { type: String, required: true, trim: true, maxlength: 100 },
            purpose: {
              type: String,
              enum: ['input', 'query_answer', 'output'],
              default: 'input',
            },
            fileKey: { type: String, required: true, select: false },
            fileName: { type: String, required: true, trim: true, maxlength: 180 },
            contentType: {
              type: String,
              required: true,
              enum: ['application/pdf', 'image/jpeg', 'image/png'],
            },
            size: {
              type: Number,
              required: true,
              min: 1,
              max: 10 * 1024 * 1024,
              validate: Number.isSafeInteger,
            },
            status: { type: String, required: true, enum: ['pending_upload', 'uploaded'] },
          },
          { _id: true, versionKey: false },
        ),
      ],
      default: [],
    },
    holdEntryId: Schema.Types.ObjectId,
    assignedTo: Schema.Types.ObjectId,
    slaDueAt: Date,
    slaPausedTotalSubmittedSec: {
      type: Number,
      min: 0,
      validate: Number.isSafeInteger,
      default: 0,
    },
    queries: {
      type: [
        new Schema(
          {
            raisedBy: { type: Schema.Types.ObjectId, required: true },
            reason: { type: String, required: true, trim: true, maxlength: 2_000 },
            dueAt: { type: Date, required: true },
            openedAt: { type: Date, required: true },
            answeredAt: Date,
            answer: { type: String, trim: true, maxlength: 4_000 },
            documentIds: [{ type: Schema.Types.ObjectId }],
          },
          { _id: true, versionKey: false },
        ),
      ],
      default: [],
    },
    submittedAt: Date,
    completedAt: Date,
  },
  { timestamps: true, versionKey: false, collection: 'orders' },
);
orderSchema.index({ number: 1 }, { unique: true, name: 'orders_number_unique' });
orderSchema.index({ partnerId: 1, createdAt: -1 }, { name: 'orders_partner_created' });
orderSchema.index(
  { partnerId: 1, clientDraftKey: 1 },
  {
    unique: true,
    partialFilterExpression: { clientDraftKey: { $type: 'string' } },
    name: 'orders_partner_draft_key_unique',
  },
);
orderSchema.index(
  { recurrenceSourceOrderId: 1 },
  {
    unique: true,
    partialFilterExpression: { recurrenceSourceOrderId: { $type: 'objectId' } },
    name: 'orders_recurrence_source_unique',
  },
);
orderSchema.index(
  { partnerId: 1, submissionIdempotencyHash: 1 },
  {
    unique: true,
    partialFilterExpression: { submissionIdempotencyHash: { $type: 'string' } },
    name: 'orders_partner_submit_idempotency_unique',
  },
);
orderSchema.index(
  { partnerId: 1, status: 1, createdAt: -1 },
  { name: 'orders_partner_status_created' },
);
orderSchema.index({ status: 1, createdAt: -1 }, { name: 'orders_status_created' });
orderSchema.index(
  { assignedTo: 1, status: 1, createdAt: -1 },
  { name: 'orders_assignee_status_created' },
);
orderSchema.index({ customerId: 1, createdAt: -1 }, { name: 'orders_customer_created' });

const orderEventSchema = new Schema<OrderEvent>(
  {
    orderId: { type: Schema.Types.ObjectId, required: true },
    partnerId: { type: Schema.Types.ObjectId, required: true },
    actorId: { type: Schema.Types.ObjectId, required: true },
    actorKind: { type: String, enum: ['partner', 'admin', 'system'], required: true },
    eventType: { type: String, required: true, trim: true, maxlength: 80 },
    fromStatus: { type: String, enum: orderStatuses },
    toStatus: { type: String, enum: orderStatuses },
    details: Schema.Types.Mixed,
  },
  { timestamps: true, versionKey: false, collection: 'order_events' },
);
orderEventSchema.index(
  { orderId: 1, createdAt: 1, _id: 1 },
  { name: 'order_events_order_timeline' },
);
orderEventSchema.index({ partnerId: 1, createdAt: -1 }, { name: 'order_events_partner_created' });

function getModel<T>(connection: Connection, name: string, schema: Schema<T>, collection: string) {
  return (
    (connection.models[name] as Model<T> | undefined) ??
    connection.model<T>(name, schema, collection)
  );
}

export function orderModelsFor(connection: Connection) {
  return {
    customers: getModel(connection, 'Customer', customerSchema, 'customers'),
    orders: getModel(connection, 'Order', orderSchema, 'orders'),
    events: getModel(connection, 'OrderEvent', orderEventSchema, 'order_events'),
  } as const;
}

export const {
  customers: CustomerModel,
  orders: OrderModel,
  events: OrderEventModel,
} = orderModelsFor(mongoose.connection);
