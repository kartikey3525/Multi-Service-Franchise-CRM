import mongoose, { Schema, type Connection, type Model } from 'mongoose';

export const ledgerEntryTypes = [
  'topup',
  'hold',
  'hold_release',
  'order_debit',
  'commission',
  'commission_reversal',
  'refund',
  'adjustment',
  'payout',
] as const;

export type LedgerEntryType = (typeof ledgerEntryTypes)[number];

export type Wallet = Readonly<{
  partnerId: mongoose.Types.ObjectId;
  currency: 'INR';
  balancePaise: number;
  heldPaise: number;
  lastLedgerSequence: number;
  lowBalanceThresholdPaise?: number | null;
}>;

export type LedgerEntry = Readonly<{
  _id?: mongoose.Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
  walletId: mongoose.Types.ObjectId;
  partnerId: mongoose.Types.ObjectId;
  sequence: number;
  type: LedgerEntryType;
  currency: 'INR';
  amountPaise: number;
  heldDeltaPaise: number;
  balanceAfterPaise: number;
  referenceType: string;
  referenceId: string;
  idempotencyKeyHash: string;
  payloadHash: string;
  memo: string;
  createdBy: mongoose.Types.ObjectId;
}>;

export type TopupRequest = Readonly<{
  partnerId: mongoose.Types.ObjectId;
  amountPaise: number;
  paidOn: Date;
  reference: string;
  proofFileKey: string;
  proofContentType: 'application/pdf' | 'image/jpeg' | 'image/png';
  proofSize: number;
  proofStatus: 'pending_upload' | 'uploaded';
  status: 'pending' | 'approved' | 'rejected';
  reviewedBy?: mongoose.Types.ObjectId;
  reason?: string;
  ledgerEntryId?: mongoose.Types.ObjectId;
}>;

export type WalletReconciliationAlert = Readonly<{
  walletId: mongoose.Types.ObjectId;
  partnerId: mongoose.Types.ObjectId;
  status: 'open' | 'resolved';
  cachedBalancePaise: number;
  ledgerBalancePaise: number;
  cachedHeldPaise: number;
  ledgerHeldPaise: number;
  cachedSequence: number;
  ledgerEntryCount: number;
  detectedAt: Date;
  resolvedAt?: Date;
}>;

export const walletSchema = new Schema<Wallet>(
  {
    partnerId: { type: Schema.Types.ObjectId, required: true },
    currency: { type: String, enum: ['INR'], default: 'INR', required: true },
    balancePaise: { type: Number, min: 0, validate: Number.isSafeInteger, default: 0 },
    heldPaise: { type: Number, min: 0, validate: Number.isSafeInteger, default: 0 },
    lastLedgerSequence: { type: Number, min: 0, validate: Number.isSafeInteger, default: 0 },
    lowBalanceThresholdPaise: {
      type: Number,
      min: 0,
      validate: Number.isSafeInteger,
      default: undefined,
    },
  },
  { timestamps: true, versionKey: false, collection: 'wallets' },
);
walletSchema.index({ partnerId: 1 }, { unique: true, name: 'wallets_partner_unique' });

export const ledgerEntrySchema = new Schema<LedgerEntry>(
  {
    walletId: { type: Schema.Types.ObjectId, required: true },
    partnerId: { type: Schema.Types.ObjectId, required: true },
    sequence: { type: Number, required: true, min: 1, validate: Number.isSafeInteger },
    type: { type: String, enum: ledgerEntryTypes, required: true },
    currency: { type: String, enum: ['INR'], required: true, default: 'INR' },
    amountPaise: { type: Number, required: true, validate: Number.isSafeInteger },
    heldDeltaPaise: { type: Number, required: true, validate: Number.isSafeInteger, default: 0 },
    balanceAfterPaise: { type: Number, required: true, min: 0, validate: Number.isSafeInteger },
    referenceType: { type: String, required: true, trim: true, maxlength: 80 },
    referenceId: { type: String, required: true, trim: true, maxlength: 160 },
    idempotencyKeyHash: { type: String, required: true, match: /^[a-f0-9]{64}$/u },
    payloadHash: { type: String, required: true, match: /^[a-f0-9]{64}$/u },
    memo: { type: String, required: true, trim: true, maxlength: 500 },
    createdBy: { type: Schema.Types.ObjectId, required: true },
  },
  { timestamps: true, versionKey: false, collection: 'ledger_entries' },
);
ledgerEntrySchema.index(
  { walletId: 1, sequence: 1 },
  { unique: true, name: 'ledger_wallet_sequence_unique' },
);

export const topupRequestSchema = new Schema<TopupRequest>(
  {
    partnerId: { type: Schema.Types.ObjectId, required: true },
    amountPaise: { type: Number, required: true, min: 1, validate: Number.isSafeInteger },
    paidOn: { type: Date, required: true },
    reference: { type: String, required: true, trim: true, maxlength: 160 },
    proofFileKey: { type: String, required: true, trim: true, maxlength: 512 },
    proofContentType: {
      type: String,
      enum: ['application/pdf', 'image/jpeg', 'image/png'],
      required: true,
    },
    proofSize: {
      type: Number,
      required: true,
      min: 1,
      max: 10 * 1024 * 1024,
      validate: Number.isSafeInteger,
    },
    proofStatus: {
      type: String,
      enum: ['pending_upload', 'uploaded'],
      default: 'pending_upload',
      required: true,
    },
    status: {
      type: String,
      enum: ['pending', 'approved', 'rejected'],
      default: 'pending',
      required: true,
    },
    reviewedBy: { type: Schema.Types.ObjectId },
    reason: { type: String, trim: true, maxlength: 500 },
    ledgerEntryId: { type: Schema.Types.ObjectId },
  },
  { timestamps: true, versionKey: false, collection: 'topup_requests' },
);
topupRequestSchema.index({ reference: 1 }, { unique: true, name: 'topup_reference_unique' });
topupRequestSchema.index({ partnerId: 1, createdAt: -1 }, { name: 'topup_partner_created' });
topupRequestSchema.index(
  { status: 1, proofStatus: 1, createdAt: 1 },
  { name: 'topup_review_queue' },
);
ledgerEntrySchema.index(
  { walletId: 1, idempotencyKeyHash: 1 },
  { unique: true, name: 'ledger_wallet_idempotency_unique' },
);
ledgerEntrySchema.index(
  { partnerId: 1, walletId: 1, sequence: -1 },
  { name: 'ledger_partner_wallet' },
);

export const walletReconciliationAlertSchema = new Schema<WalletReconciliationAlert>(
  {
    walletId: { type: Schema.Types.ObjectId, required: true },
    partnerId: { type: Schema.Types.ObjectId, required: true },
    status: { type: String, enum: ['open', 'resolved'], required: true, default: 'open' },
    cachedBalancePaise: { type: Number, required: true, validate: Number.isSafeInteger },
    ledgerBalancePaise: { type: Number, required: true, validate: Number.isSafeInteger },
    cachedHeldPaise: { type: Number, required: true, validate: Number.isSafeInteger },
    ledgerHeldPaise: { type: Number, required: true, validate: Number.isSafeInteger },
    cachedSequence: { type: Number, required: true, validate: Number.isSafeInteger },
    ledgerEntryCount: { type: Number, required: true, validate: Number.isSafeInteger },
    detectedAt: { type: Date, required: true },
    resolvedAt: Date,
  },
  { timestamps: true, versionKey: false, collection: 'wallet_reconciliation_alerts' },
);
walletReconciliationAlertSchema.index(
  { walletId: 1 },
  { unique: true, name: 'wallet_reconciliation_wallet_unique' },
);
walletReconciliationAlertSchema.index(
  { status: 1, detectedAt: -1 },
  { name: 'wallet_reconciliation_open_queue' },
);

function getModel<T>(connection: Connection, name: string, schema: Schema<T>, collection: string) {
  return (
    (connection.models[name] as Model<T> | undefined) ??
    connection.model<T>(name, schema, collection)
  );
}

export function walletModelsFor(connection: Connection) {
  return {
    wallets: getModel(connection, 'Wallet', walletSchema, 'wallets'),
    ledgerEntries: getModel(connection, 'LedgerEntry', ledgerEntrySchema, 'ledger_entries'),
    topupRequests: getModel(connection, 'TopupRequest', topupRequestSchema, 'topup_requests'),
    reconciliationAlerts: getModel(
      connection,
      'WalletReconciliationAlert',
      walletReconciliationAlertSchema,
      'wallet_reconciliation_alerts',
    ),
  } as const;
}

export const {
  wallets: WalletModel,
  ledgerEntries: LedgerEntryModel,
  topupRequests: TopupRequestModel,
  reconciliationAlerts: WalletReconciliationAlertModel,
} = walletModelsFor(mongoose.connection);
