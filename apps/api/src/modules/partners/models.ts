import mongoose, { Schema, type Model } from 'mongoose';
import {
  applicationStatuses,
  partnerStatuses,
  permissionKeys,
  type ApplicationStatus,
  type PartnerStatus,
  type PermissionKey,
} from '@crm/shared';

export type PartnerApplication = Readonly<{
  applicantName: string;
  email: string;
  mobile: string;
  businessName: string;
  city: string;
  state: string;
  pin: string;
  planId?: mongoose.Types.ObjectId;
  quotedPricePaise?: number;
  quoteSetBy?: mongoose.Types.ObjectId;
  quoteSetAt?: Date;
  quoteIdempotencyKeyHash?: string;
  partnerSeatId?: mongoose.Types.ObjectId;
  status: ApplicationStatus;
  emailVerifiedAt?: Date;
  reviewerId?: mongoose.Types.ObjectId;
  decisionReason?: string;
  partnerId?: mongoose.Types.ObjectId;
}>;

export type Partner = Readonly<{
  code: string;
  parentId?: mongoose.Types.ObjectId;
  path: string;
  tier: string;
  planId?: mongoose.Types.ObjectId;
  status: PartnerStatus;
  needsReview: boolean;
  seatsReserved: number;
  businessName: string;
  legalType: string;
  panEnc?: string;
  gstin?: string;
  address: string;
  pin: string;
  state: string;
  territoryId?: mongoose.Types.ObjectId;
  bankAccountEnc?: string;
  bankIfsc?: string;
  activatedAt?: Date;
  createdAt?: Date;
  payoutRequestVersion?: number;
}>;

export type PartnerUser = Readonly<{
  partnerId: mongoose.Types.ObjectId;
  userId: mongoose.Types.ObjectId;
  role: 'owner' | 'staff';
  staffPermissions: PermissionKey[];
}>;

export type KycDocument = Readonly<{
  ownerType: string;
  ownerId: mongoose.Types.ObjectId;
  docFileKey: string;
  documentType?: string;
  status: string;
  verifiedBy?: mongoose.Types.ObjectId;
  verifiedAt?: Date;
  expiresAt?: Date;
  expiryReminderQueuedAt?: Date;
}>;

export type Territory = Readonly<{
  name: string;
  state: string;
  pinPrefixes: string[];
  exclusive: boolean;
  enabled: boolean;
  isSynthetic: boolean;
}>;

export type PartnerSeat = Readonly<{
  ownerPartnerId: mongoose.Types.ObjectId;
  assignedPartnerId?: mongoose.Types.ObjectId;
  status: string;
  path: string;
  tier: string;
  inviteEmail?: string;
  inviteTokenHash?: string;
  idempotencyKeyHash?: string;
  quotaSnapshot?: number;
  expiresAt?: Date;
  applicationId?: mongoose.Types.ObjectId;
  activationId?: mongoose.Types.ObjectId;
  quotaSlot?: number;
}>;

const applicationSchema = new Schema<PartnerApplication>(
  {
    applicantName: { type: String, required: true, trim: true, maxlength: 160 },
    email: { type: String, required: true, lowercase: true, trim: true, maxlength: 320 },
    mobile: { type: String, required: true, trim: true, maxlength: 32 },
    businessName: { type: String, required: true, trim: true, maxlength: 200 },
    city: { type: String, required: true, trim: true, maxlength: 120 },
    state: { type: String, required: true, trim: true, maxlength: 80 },
    pin: { type: String, required: true, trim: true, maxlength: 16 },
    planId: { type: Schema.Types.ObjectId },
    quotedPricePaise: { type: Number, min: 0, validate: Number.isSafeInteger },
    quoteSetBy: { type: Schema.Types.ObjectId },
    quoteSetAt: { type: Date },
    quoteIdempotencyKeyHash: { type: String, select: false, maxlength: 64 },
    status: { type: String, enum: applicationStatuses, default: 'submitted', required: true },
    emailVerifiedAt: { type: Date },
    reviewerId: { type: Schema.Types.ObjectId },
    decisionReason: { type: String, trim: true, maxlength: 2_000 },
    partnerId: { type: Schema.Types.ObjectId },
    partnerSeatId: { type: Schema.Types.ObjectId },
  },
  { timestamps: true, versionKey: false, collection: 'applications' },
);
applicationSchema.index(
  { email: 1, status: 1, createdAt: -1 },
  { name: 'applications_email_status_created' },
);
applicationSchema.index({ status: 1, createdAt: -1 }, { name: 'applications_status_created' });
applicationSchema.index(
  { partnerSeatId: 1 },
  {
    unique: true,
    partialFilterExpression: { partnerSeatId: { $type: 'objectId' } },
    name: 'applications_partner_seat_unique',
  },
);

const partnerSchema = new Schema<Partner>(
  {
    code: { type: String, required: true, trim: true, uppercase: true, maxlength: 32 },
    parentId: { type: Schema.Types.ObjectId },
    path: { type: String, required: true, trim: true, maxlength: 2_048 },
    tier: { type: String, required: true, trim: true, maxlength: 80 },
    planId: { type: Schema.Types.ObjectId },
    status: { type: String, enum: partnerStatuses, default: 'pending_payment', required: true },
    needsReview: { type: Boolean, default: true, required: true },
    seatsReserved: { type: Number, min: 0, default: 0, required: true },
    businessName: { type: String, required: true, trim: true, maxlength: 200 },
    legalType: { type: String, required: true, trim: true, maxlength: 80 },
    panEnc: { type: String, select: false },
    gstin: { type: String, trim: true, uppercase: true, maxlength: 32 },
    address: { type: String, required: true, trim: true, maxlength: 1_000 },
    pin: { type: String, required: true, trim: true, maxlength: 16 },
    state: { type: String, required: true, trim: true, maxlength: 80 },
    territoryId: { type: Schema.Types.ObjectId },
    bankAccountEnc: { type: String, select: false },
    bankIfsc: { type: String, trim: true, uppercase: true, maxlength: 32 },
    activatedAt: { type: Date },
    payoutRequestVersion: { type: Number, min: 0, default: 0, validate: Number.isSafeInteger },
  },
  { timestamps: true, versionKey: false, collection: 'partners' },
);
partnerSchema.index({ code: 1 }, { unique: true, name: 'partners_code_unique' });
partnerSchema.index({ parentId: 1, status: 1 }, { name: 'partners_parent_status' });
partnerSchema.index({ path: 1 }, { name: 'partners_path' });
partnerSchema.index({ territoryId: 1, status: 1 }, { name: 'partners_territory_status' });

const partnerUserSchema = new Schema<PartnerUser>(
  {
    partnerId: { type: Schema.Types.ObjectId, required: true },
    userId: { type: Schema.Types.ObjectId, required: true },
    role: { type: String, enum: ['owner', 'staff'], required: true },
    staffPermissions: [{ type: String, enum: permissionKeys }],
  },
  { timestamps: true, versionKey: false, collection: 'partner_users' },
);
partnerUserSchema.index(
  { partnerId: 1, userId: 1 },
  { unique: true, name: 'partner_users_pair_unique' },
);
partnerUserSchema.index({ userId: 1 }, { name: 'partner_users_user' });

const kycDocumentSchema = new Schema<KycDocument>(
  {
    ownerType: { type: String, required: true, trim: true, maxlength: 40 },
    ownerId: { type: Schema.Types.ObjectId, required: true },
    docFileKey: { type: String, required: true, trim: true, maxlength: 512 },
    documentType: { type: String, trim: true, maxlength: 80 },
    status: { type: String, required: true, trim: true, maxlength: 40 },
    verifiedBy: { type: Schema.Types.ObjectId },
    verifiedAt: { type: Date },
    expiresAt: { type: Date },
    expiryReminderQueuedAt: { type: Date },
  },
  { timestamps: true, versionKey: false, collection: 'kyc_documents' },
);
kycDocumentSchema.index({ ownerType: 1, ownerId: 1, createdAt: -1 }, { name: 'kyc_owner_created' });
kycDocumentSchema.index({ status: 1, expiresAt: 1 }, { name: 'kyc_status_expiry' });

const territorySchema = new Schema<Territory>(
  {
    name: { type: String, required: true, trim: true, maxlength: 120 },
    state: { type: String, required: true, trim: true, maxlength: 80 },
    pinPrefixes: [{ type: String, required: true, trim: true, maxlength: 8 }],
    exclusive: { type: Boolean, default: false, required: true },
    enabled: { type: Boolean, default: false, required: true },
    isSynthetic: { type: Boolean, default: false, required: true },
  },
  { timestamps: true, versionKey: false, collection: 'territories' },
);
territorySchema.index(
  { name: 1, state: 1 },
  { unique: true, name: 'territories_name_state_unique' },
);
territorySchema.index(
  { state: 1, enabled: 1, pinPrefixes: 1 },
  { name: 'territories_state_enabled_pin' },
);

const partnerSeatSchema = new Schema<PartnerSeat>(
  {
    ownerPartnerId: { type: Schema.Types.ObjectId, required: true },
    assignedPartnerId: { type: Schema.Types.ObjectId },
    status: { type: String, required: true, trim: true, maxlength: 40 },
    path: { type: String, required: true, trim: true, maxlength: 2_048 },
    tier: { type: String, required: true, trim: true, maxlength: 80 },
    inviteEmail: { type: String, lowercase: true, trim: true, maxlength: 320 },
    inviteTokenHash: { type: String, select: false },
    idempotencyKeyHash: { type: String, select: false },
    quotaSnapshot: { type: Number, min: 0 },
    expiresAt: Date,
    // The application is the single-use onboarding record associated with this seat.
    applicationId: { type: Schema.Types.ObjectId },
    activationId: { type: Schema.Types.ObjectId },
    quotaSlot: { type: Number, min: 0, validate: Number.isSafeInteger },
  },
  { timestamps: true, versionKey: false, collection: 'partner_seats' },
);
partnerSeatSchema.index({ ownerPartnerId: 1, status: 1 }, { name: 'partner_seats_owner_status' });
partnerSeatSchema.index({ assignedPartnerId: 1 }, { name: 'partner_seats_assigned' });
partnerSeatSchema.index(
  { activationId: 1, quotaSlot: 1 },
  {
    unique: true,
    partialFilterExpression: {
      activationId: { $type: 'objectId' },
      quotaSlot: { $type: 'number' },
    },
    name: 'partner_seats_activation_slot_unique',
  },
);
partnerSeatSchema.index(
  { ownerPartnerId: 1, idempotencyKeyHash: 1 },
  {
    unique: true,
    partialFilterExpression: { idempotencyKeyHash: { $type: 'string' } },
    name: 'partner_seats_idempotency_unique',
  },
);
partnerSeatSchema.index(
  { inviteTokenHash: 1 },
  {
    unique: true,
    partialFilterExpression: { inviteTokenHash: { $type: 'string' } },
    name: 'partner_seats_invite_token_unique',
  },
);

export const PartnerApplicationModel: Model<PartnerApplication> = mongoose.models.PartnerApplication
  ? (mongoose.models.PartnerApplication as Model<PartnerApplication>)
  : mongoose.model<PartnerApplication>('PartnerApplication', applicationSchema);
export const PartnerModel: Model<Partner> = mongoose.models.Partner
  ? (mongoose.models.Partner as Model<Partner>)
  : mongoose.model<Partner>('Partner', partnerSchema);
export const PartnerUserModel: Model<PartnerUser> = mongoose.models.PartnerUser
  ? (mongoose.models.PartnerUser as Model<PartnerUser>)
  : mongoose.model<PartnerUser>('PartnerUser', partnerUserSchema);
export const KycDocumentModel: Model<KycDocument> = mongoose.models.KycDocument
  ? (mongoose.models.KycDocument as Model<KycDocument>)
  : mongoose.model<KycDocument>('KycDocument', kycDocumentSchema);
export const TerritoryModel: Model<Territory> = mongoose.models.Territory
  ? (mongoose.models.Territory as Model<Territory>)
  : mongoose.model<Territory>('Territory', territorySchema);
export const PartnerSeatModel: Model<PartnerSeat> = mongoose.models.PartnerSeat
  ? (mongoose.models.PartnerSeat as Model<PartnerSeat>)
  : mongoose.model<PartnerSeat>('PartnerSeat', partnerSeatSchema);
