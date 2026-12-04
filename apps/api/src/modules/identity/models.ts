import mongoose, { Schema, type Connection, type Model } from 'mongoose';
import { permissionKeys } from '@crm/shared';

export type UserKind = 'admin' | 'partner';
export type UserStatus = 'active' | 'suspended' | 'disabled';
export type RoleKind = UserKind;

export type User = Readonly<{
  email: string;
  passwordHash: string;
  name: string;
  mobile?: string;
  notificationEmail?: Partial<Record<'orders' | 'support' | 'kyc' | 'payouts', boolean>>;
  kind: UserKind;
  status: UserStatus;
  totpSecretEnc?: string;
  totpEnabled: boolean;
  recoveryCodeHashes?: string[];
  authVersion: number;
  failedLogins: number;
  lockedUntil?: Date;
  lastLoginAt?: Date;
}>;

export type Role = Readonly<{
  key: string;
  name: string;
  kind: RoleKind;
  permissions: (typeof permissionKeys)[number][];
}>;

export type UserRole = Readonly<{
  userId: mongoose.Types.ObjectId;
  roleId: mongoose.Types.ObjectId;
}>;

export type AuditLogEntry = Readonly<{
  actorUserId?: mongoose.Types.ObjectId;
  action: string;
  entity: string;
  entityId: string;
  before?: Record<string, unknown>;
  after?: Record<string, unknown>;
  ip?: string;
  userAgent?: string;
}>;

const userSchema = new Schema<User>(
  {
    email: { type: String, required: true, lowercase: true, trim: true },
    passwordHash: { type: String, required: true, select: false },
    name: { type: String, required: true, trim: true, maxlength: 160 },
    mobile: { type: String, trim: true, maxlength: 32 },
    notificationEmail: { orders: Boolean, support: Boolean, kyc: Boolean, payouts: Boolean },
    kind: { type: String, enum: ['admin', 'partner'], required: true },
    status: { type: String, enum: ['active', 'suspended', 'disabled'], default: 'active' },
    totpSecretEnc: { type: String, select: false },
    totpEnabled: { type: Boolean, default: false },
    recoveryCodeHashes: { type: [String], default: [], select: false },
    authVersion: { type: Number, min: 0, default: 0, required: true },
    failedLogins: { type: Number, min: 0, default: 0 },
    lockedUntil: { type: Date, default: null },
    lastLoginAt: { type: Date, default: null },
  },
  { timestamps: true, versionKey: false },
);
userSchema.index({ email: 1 }, { unique: true, name: 'users_email_unique' });
userSchema.index({ kind: 1, status: 1 }, { name: 'users_kind_status' });

const roleSchema = new Schema<Role>(
  {
    key: { type: String, required: true, lowercase: true, trim: true },
    name: { type: String, required: true, trim: true, maxlength: 120 },
    kind: { type: String, enum: ['admin', 'partner'], required: true },
    permissions: [{ type: String, enum: permissionKeys }],
  },
  { timestamps: true, versionKey: false },
);
roleSchema.index({ key: 1 }, { unique: true, name: 'roles_key_unique' });
roleSchema.index({ kind: 1 }, { name: 'roles_kind' });

const userRoleSchema = new Schema<UserRole>(
  {
    userId: { type: Schema.Types.ObjectId, required: true },
    roleId: { type: Schema.Types.ObjectId, required: true },
  },
  { timestamps: true, versionKey: false, collection: 'user_roles' },
);
userRoleSchema.index({ userId: 1, roleId: 1 }, { unique: true, name: 'user_roles_pair_unique' });
userRoleSchema.index({ roleId: 1 }, { name: 'user_roles_role' });

const auditLogSchema = new Schema<AuditLogEntry>(
  {
    actorUserId: { type: Schema.Types.ObjectId },
    action: { type: String, required: true, trim: true, maxlength: 120 },
    entity: { type: String, required: true, trim: true, maxlength: 120 },
    entityId: { type: String, required: true, trim: true, maxlength: 160 },
    before: { type: Schema.Types.Mixed },
    after: { type: Schema.Types.Mixed },
    ip: { type: String, maxlength: 64 },
    userAgent: { type: String, maxlength: 512 },
  },
  { timestamps: true, versionKey: false, collection: 'audit_log', autoIndex: false },
);
auditLogSchema.index({ actorUserId: 1, createdAt: -1 }, { name: 'audit_actor_created' });
auditLogSchema.index({ entity: 1, entityId: 1, createdAt: -1 }, { name: 'audit_entity_created' });

export const UserModel: Model<User> =
  mongoose.models.User ?? mongoose.model<User>('User', userSchema, 'users');
export const RoleModel: Model<Role> =
  mongoose.models.Role ?? mongoose.model<Role>('Role', roleSchema, 'roles');
export const UserRoleModel: Model<UserRole> =
  mongoose.models.UserRole ?? mongoose.model<UserRole>('UserRole', userRoleSchema, 'user_roles');

export function createAuditLogModel(connection: Connection): Model<AuditLogEntry> {
  return connection.models.AuditLogEntry
    ? (connection.models.AuditLogEntry as Model<AuditLogEntry>)
    : connection.model<AuditLogEntry>('AuditLogEntry', auditLogSchema, 'audit_log');
}
