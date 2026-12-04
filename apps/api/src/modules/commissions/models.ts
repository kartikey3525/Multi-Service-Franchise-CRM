import mongoose, { Schema, type Connection, type Model } from 'mongoose';

export const commissionScopes = ['service', 'category', 'plan', 'tier'] as const;
export const commissionTypes = ['flat', 'percent'] as const;
export const commissionEntryStatuses = ['earned', 'reversed', 'paid'] as const;
export const payoutRequestStatuses = ['requested', 'batched', 'paid', 'rejected'] as const;
export const payoutBatchStatuses = ['draft', 'exported', 'paid'] as const;

export type CommissionRule = Readonly<{
  scope: (typeof commissionScopes)[number];
  serviceId?: mongoose.Types.ObjectId;
  categoryId?: mongoose.Types.ObjectId;
  planId?: mongoose.Types.ObjectId;
  tier?: string;
  type: (typeof commissionTypes)[number];
  /** Integer paise for flat rules or integer basis points for percent rules. */
  value: number;
  uplineLevel: number;
  priority: number;
  active: boolean;
  validFrom?: Date;
  validTo?: Date;
}>;

export type CommissionEntry = Readonly<{
  createdAt?: Date;
  orderId: mongoose.Types.ObjectId;
  partnerId: mongoose.Types.ObjectId;
  ruleId: mongoose.Types.ObjectId;
  level: number;
  amountPaise: number;
  status: (typeof commissionEntryStatuses)[number];
  ledgerEntryId?: mongoose.Types.ObjectId;
  reversalLedgerEntryId?: mongoose.Types.ObjectId;
}>;

export type PayoutRequest = Readonly<{
  createdAt?: Date;
  partnerId: mongoose.Types.ObjectId;
  amountPaise: number;
  status: (typeof payoutRequestStatuses)[number];
  idempotencyKeyHash?: string;
  payloadHash?: string;
}>;

export type PayoutBatch = Readonly<{
  status: (typeof payoutBatchStatuses)[number];
  exportedAt?: Date;
  paidAt?: Date;
  bankReference?: string;
  totalPaise: number;
}>;

export type PayoutItem = Readonly<{
  batchId: mongoose.Types.ObjectId;
  payoutRequestId: mongoose.Types.ObjectId;
  tdsPaise: number;
  netPaise: number;
}>;

function safeInteger(value: number) {
  return Number.isSafeInteger(value);
}

const commissionRuleSchema = new Schema<CommissionRule>(
  {
    scope: { type: String, enum: commissionScopes, required: true },
    serviceId: Schema.Types.ObjectId,
    categoryId: Schema.Types.ObjectId,
    planId: Schema.Types.ObjectId,
    tier: { type: String, trim: true, maxlength: 80 },
    type: { type: String, enum: commissionTypes, required: true },
    value: { type: Number, required: true, min: 0, validate: safeInteger },
    uplineLevel: { type: Number, required: true, min: 0, validate: safeInteger },
    priority: { type: Number, required: true, validate: safeInteger, default: 0 },
    active: { type: Boolean, required: true, default: false },
    validFrom: Date,
    validTo: Date,
  },
  { timestamps: true, versionKey: false, collection: 'commission_rules' },
);
commissionRuleSchema.index(
  { active: 1, scope: 1, validFrom: 1, validTo: 1, priority: -1 },
  { name: 'commission_rules_active_scope_validity' },
);
commissionRuleSchema.index(
  { serviceId: 1, categoryId: 1, planId: 1, tier: 1, uplineLevel: 1 },
  { name: 'commission_rules_resolution_candidates' },
);

const commissionEntrySchema = new Schema<CommissionEntry>(
  {
    orderId: { type: Schema.Types.ObjectId, required: true },
    partnerId: { type: Schema.Types.ObjectId, required: true },
    ruleId: { type: Schema.Types.ObjectId, required: true },
    level: { type: Number, required: true, min: 0, validate: safeInteger },
    amountPaise: { type: Number, required: true, min: 0, validate: safeInteger },
    status: { type: String, enum: commissionEntryStatuses, required: true, default: 'earned' },
    ledgerEntryId: Schema.Types.ObjectId,
    reversalLedgerEntryId: Schema.Types.ObjectId,
  },
  { timestamps: true, versionKey: false, collection: 'commission_entries' },
);
commissionEntrySchema.index(
  { orderId: 1, partnerId: 1, level: 1 },
  { unique: true, name: 'commission_entries_order_partner_level_unique' },
);
commissionEntrySchema.index(
  { partnerId: 1, status: 1, createdAt: -1 },
  { name: 'commission_entries_partner_status_created' },
);
commissionEntrySchema.index(
  { reversalLedgerEntryId: 1 },
  {
    unique: true,
    sparse: true,
    name: 'commission_entries_reversal_ledger_unique',
  },
);

const payoutRequestSchema = new Schema<PayoutRequest>(
  {
    partnerId: { type: Schema.Types.ObjectId, required: true },
    amountPaise: { type: Number, required: true, min: 1, validate: safeInteger },
    status: { type: String, enum: payoutRequestStatuses, required: true, default: 'requested' },
    idempotencyKeyHash: { type: String, select: false, match: /^[a-f0-9]{64}$/u },
    payloadHash: { type: String, select: false, match: /^[a-f0-9]{64}$/u },
  },
  { timestamps: true, versionKey: false, collection: 'payout_requests' },
);
payoutRequestSchema.index(
  { partnerId: 1, status: 1, createdAt: -1 },
  { name: 'payout_requests_partner_status_created' },
);
payoutRequestSchema.index(
  { partnerId: 1, idempotencyKeyHash: 1 },
  {
    unique: true,
    partialFilterExpression: { idempotencyKeyHash: { $type: 'string' } },
    name: 'payout_requests_partner_idempotency_unique',
  },
);

const payoutBatchSchema = new Schema<PayoutBatch>(
  {
    status: { type: String, enum: payoutBatchStatuses, required: true, default: 'draft' },
    exportedAt: Date,
    paidAt: Date,
    bankReference: { type: String, trim: true, maxlength: 120 },
    totalPaise: { type: Number, required: true, min: 0, validate: safeInteger, default: 0 },
  },
  { timestamps: true, versionKey: false, collection: 'payout_batches' },
);
payoutBatchSchema.index({ status: 1, createdAt: -1 }, { name: 'payout_batches_status_created' });

const payoutItemSchema = new Schema<PayoutItem>(
  {
    batchId: { type: Schema.Types.ObjectId, required: true },
    payoutRequestId: { type: Schema.Types.ObjectId, required: true },
    tdsPaise: { type: Number, required: true, min: 0, validate: safeInteger, default: 0 },
    netPaise: { type: Number, required: true, min: 0, validate: safeInteger },
  },
  { timestamps: true, versionKey: false, collection: 'payout_items' },
);
payoutItemSchema.index(
  { payoutRequestId: 1 },
  { unique: true, name: 'payout_items_request_unique' },
);
payoutItemSchema.index({ batchId: 1, payoutRequestId: 1 }, { name: 'payout_items_batch_request' });

function getModel<T>(connection: Connection, name: string, schema: Schema<T>, collection: string) {
  return (
    (connection.models[name] as Model<T> | undefined) ??
    connection.model<T>(name, schema, collection)
  );
}

export function commissionModelsFor(connection: Connection) {
  return {
    rules: getModel(connection, 'CommissionRule', commissionRuleSchema, 'commission_rules'),
    entries: getModel(connection, 'CommissionEntry', commissionEntrySchema, 'commission_entries'),
    payoutRequests: getModel(connection, 'PayoutRequest', payoutRequestSchema, 'payout_requests'),
    payoutBatches: getModel(connection, 'PayoutBatch', payoutBatchSchema, 'payout_batches'),
    payoutItems: getModel(connection, 'PayoutItem', payoutItemSchema, 'payout_items'),
  } as const;
}

export const {
  rules: CommissionRuleModel,
  entries: CommissionEntryModel,
  payoutRequests: PayoutRequestModel,
  payoutBatches: PayoutBatchModel,
  payoutItems: PayoutItemModel,
} = commissionModelsFor(mongoose.connection);
