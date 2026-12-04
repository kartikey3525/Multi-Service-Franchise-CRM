import mongoose, { Schema, type Model } from 'mongoose';

export type EmailTemplate = Readonly<{
  key: string;
  subject: string;
  body: string;
  inAppTitle?: string;
  inAppBody?: string;
  enabled: boolean;
}>;

export type EmailOutboxItem = Readonly<{
  to: string;
  templateKey: string;
  dedupeKey?: string;
  data: Record<string, string>;
  status: 'pending' | 'sending' | 'sent' | 'failed' | 'suppressed';
  attempts: number;
  nextAttemptAt: Date;
  lockedAt?: Date;
  sentAt?: Date;
  lastError?: string;
}>;

const templateSchema = new Schema<EmailTemplate>(
  {
    key: { type: String, required: true, unique: true, trim: true },
    subject: { type: String, required: true },
    body: { type: String, required: true },
    inAppTitle: { type: String, maxlength: 160 },
    inAppBody: { type: String, maxlength: 500 },
    enabled: { type: Boolean, default: true },
  },
  { timestamps: true, versionKey: false, collection: 'email_templates' },
);
const outboxSchema = new Schema<EmailOutboxItem>(
  {
    to: { type: String, required: true },
    templateKey: { type: String, required: true },
    dedupeKey: { type: String, maxlength: 160 },
    data: { type: Schema.Types.Mixed, required: true },
    status: {
      type: String,
      enum: ['pending', 'sending', 'sent', 'failed', 'suppressed'],
      default: 'pending',
    },
    attempts: { type: Number, min: 0, default: 0 },
    nextAttemptAt: { type: Date, default: Date.now },
    lockedAt: Date,
    sentAt: Date,
    lastError: { type: String, maxlength: 300 },
  },
  { timestamps: true, versionKey: false, collection: 'email_outbox' },
);
outboxSchema.index({ status: 1, nextAttemptAt: 1, createdAt: 1 }, { name: 'email_outbox_due' });
outboxSchema.index({ status: 1, lockedAt: 1 }, { name: 'email_outbox_stale_lock' });
outboxSchema.index(
  { dedupeKey: 1 },
  {
    unique: true,
    partialFilterExpression: { dedupeKey: { $type: 'string' } },
    name: 'email_outbox_dedupe_unique',
  },
);

export type PasswordResetToken = Readonly<{
  userId: mongoose.Types.ObjectId;
  tokenHash: string;
  expiresAt: Date;
  usedAt?: Date;
}>;
export type ApplicationEmailToken = Readonly<{
  applicationId: mongoose.Types.ObjectId;
  tokenHash: string;
  expiresAt: Date;
  usedAt?: Date;
}>;
const resetSchema = new Schema<PasswordResetToken>(
  {
    userId: { type: Schema.Types.ObjectId, required: true, index: true },
    tokenHash: { type: String, required: true, unique: true },
    expiresAt: { type: Date, required: true },
    usedAt: Date,
  },
  { timestamps: true, versionKey: false, collection: 'password_reset_tokens' },
);
resetSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0, name: 'password_reset_expiry' });

export const EmailTemplateModel: Model<EmailTemplate> = mongoose.models.EmailTemplate
  ? (mongoose.models.EmailTemplate as Model<EmailTemplate>)
  : mongoose.model<EmailTemplate>('EmailTemplate', templateSchema);
export const EmailOutboxModel: Model<EmailOutboxItem> = mongoose.models.EmailOutbox
  ? (mongoose.models.EmailOutbox as Model<EmailOutboxItem>)
  : mongoose.model<EmailOutboxItem>('EmailOutbox', outboxSchema);
export const PasswordResetTokenModel: Model<PasswordResetToken> = mongoose.models.PasswordResetToken
  ? (mongoose.models.PasswordResetToken as Model<PasswordResetToken>)
  : mongoose.model<PasswordResetToken>('PasswordResetToken', resetSchema);
const applicationEmailTokenSchema = new Schema<ApplicationEmailToken>(
  {
    applicationId: { type: Schema.Types.ObjectId, required: true },
    tokenHash: { type: String, required: true },
    expiresAt: { type: Date, required: true },
    usedAt: Date,
  },
  { timestamps: true, versionKey: false, collection: 'application_email_tokens' },
);
applicationEmailTokenSchema.index(
  { tokenHash: 1 },
  { unique: true, name: 'application_email_token_unique' },
);
applicationEmailTokenSchema.index(
  { applicationId: 1 },
  { name: 'application_email_token_application' },
);
applicationEmailTokenSchema.index(
  { expiresAt: 1 },
  { expireAfterSeconds: 0, name: 'application_email_token_expiry' },
);
export const ApplicationEmailTokenModel: Model<ApplicationEmailToken> = mongoose.models
  .ApplicationEmailToken
  ? (mongoose.models.ApplicationEmailToken as Model<ApplicationEmailToken>)
  : mongoose.model<ApplicationEmailToken>('ApplicationEmailToken', applicationEmailTokenSchema);
