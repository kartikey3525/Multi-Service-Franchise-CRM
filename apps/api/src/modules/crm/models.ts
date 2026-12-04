import mongoose, { Schema, type Connection, type Model } from 'mongoose';

export const leadStages = ['new', 'contacted', 'qualified', 'won', 'lost'] as const;
export type LeadStage = (typeof leadStages)[number];

export type Lead = Readonly<{
  partnerId: mongoose.Types.ObjectId;
  source: string;
  name: string;
  mobile: string;
  email?: string;
  serviceId?: mongoose.Types.ObjectId;
  stage: LeadStage;
  ownerUserId?: mongoose.Types.ObjectId;
  nextFollowupAt?: Date;
  notes?: string;
  customerId?: mongoose.Types.ObjectId;
}>;

export type LeadActivity = Readonly<{
  partnerId: mongoose.Types.ObjectId;
  leadId: mongoose.Types.ObjectId;
  type: string;
  note: string;
  at: Date;
  byUserId: mongoose.Types.ObjectId;
}>;

export type Reminder = Readonly<{
  partnerId: mongoose.Types.ObjectId;
  customerId: mongoose.Types.ObjectId;
  kind: string;
  dueOn: Date;
  message: string;
  doneAt?: Date;
  notifiedAt?: Date;
  sourceOrderId?: mongoose.Types.ObjectId;
}>;

export type ReminderNotification = Readonly<{
  userId: mongoose.Types.ObjectId;
  partnerId: mongoose.Types.ObjectId;
  reminderId: mongoose.Types.ObjectId;
  readAt?: Date;
  createdAt?: Date;
}>;

export type CustomerImport = Readonly<{
  partnerId: mongoose.Types.ObjectId;
  csvHash: string;
  importedCount: number;
  issueCount: number;
}>;

export type RecurrenceSettings = Readonly<{
  serviceId: mongoose.Types.ObjectId;
  recurring: boolean;
  cadence?: Readonly<{ unit: 'days' | 'weeks' | 'months' | 'years'; interval: number }>;
  anchorRule: 'from_completion_date';
  handoffMode: 'reminder' | 'draft_order';
  leadTimeDays: number;
  approved: boolean;
  approvedBy?: mongoose.Types.ObjectId;
  approvedAt?: Date;
  updatedBy: mongoose.Types.ObjectId;
}>;

export type RecurrenceHandoff = Readonly<{
  sourceOrderId: mongoose.Types.ObjectId;
  partnerId: mongoose.Types.ObjectId;
  serviceId: mongoose.Types.ObjectId;
  customerId: mongoose.Types.ObjectId;
  state: 'pending' | 'completed' | 'dead';
  attempts: number;
  nextAttemptAt: Date;
  lastErrorCode?: string;
  resultId?: mongoose.Types.ObjectId;
}>;

const leadSchema = new Schema<Lead>(
  {
    partnerId: { type: Schema.Types.ObjectId, required: true },
    source: { type: String, required: true, trim: true, maxlength: 80 },
    name: { type: String, required: true, trim: true, maxlength: 160 },
    mobile: { type: String, required: true, trim: true, maxlength: 32 },
    email: { type: String, lowercase: true, trim: true, maxlength: 320 },
    serviceId: Schema.Types.ObjectId,
    stage: { type: String, enum: leadStages, required: true, default: 'new' },
    ownerUserId: Schema.Types.ObjectId,
    nextFollowupAt: Date,
    notes: { type: String, trim: true, maxlength: 4_000 },
    customerId: Schema.Types.ObjectId,
  },
  { timestamps: true, versionKey: false, collection: 'leads' },
);
leadSchema.index({ partnerId: 1, createdAt: -1, _id: -1 }, { name: 'leads_partner_created' });
leadSchema.index({ partnerId: 1, stage: 1, createdAt: -1 }, { name: 'leads_partner_stage' });
leadSchema.index({ partnerId: 1, ownerUserId: 1, stage: 1 }, { name: 'leads_partner_owner_stage' });
leadSchema.index({ partnerId: 1, nextFollowupAt: 1 }, { name: 'leads_partner_followup' });

const leadActivitySchema = new Schema<LeadActivity>(
  {
    partnerId: { type: Schema.Types.ObjectId, required: true },
    leadId: { type: Schema.Types.ObjectId, required: true },
    type: { type: String, required: true, trim: true, maxlength: 40 },
    note: { type: String, required: true, trim: true, maxlength: 4_000 },
    at: { type: Date, required: true },
    byUserId: { type: Schema.Types.ObjectId, required: true },
  },
  { timestamps: true, versionKey: false, collection: 'lead_activities' },
);
leadActivitySchema.index(
  { partnerId: 1, leadId: 1, at: -1, _id: -1 },
  { name: 'lead_activities_partner_lead_timeline' },
);

const reminderSchema = new Schema<Reminder>(
  {
    partnerId: { type: Schema.Types.ObjectId, required: true },
    customerId: { type: Schema.Types.ObjectId, required: true },
    kind: { type: String, required: true, trim: true, maxlength: 80 },
    dueOn: { type: Date, required: true },
    message: { type: String, required: true, trim: true, maxlength: 1_000 },
    doneAt: Date,
    notifiedAt: Date,
    sourceOrderId: Schema.Types.ObjectId,
  },
  { timestamps: true, versionKey: false, collection: 'reminders' },
);
reminderSchema.index(
  { partnerId: 1, customerId: 1, kind: 1, dueOn: 1, sourceOrderId: 1 },
  { unique: true, name: 'reminders_customer_kind_due_unique' },
);
reminderSchema.index({ dueOn: 1, _id: 1 }, { name: 'reminders_due_pending' });
reminderSchema.index({ partnerId: 1, dueOn: 1, doneAt: 1 }, { name: 'reminders_partner_due' });

const reminderNotificationSchema = new Schema<ReminderNotification>(
  {
    userId: { type: Schema.Types.ObjectId, required: true },
    partnerId: { type: Schema.Types.ObjectId, required: true },
    reminderId: { type: Schema.Types.ObjectId, required: true },
    readAt: Date,
  },
  { timestamps: true, versionKey: false, collection: 'crm_reminder_notifications' },
);
reminderNotificationSchema.index(
  { userId: 1, reminderId: 1 },
  { unique: true, name: 'crm_reminder_notifications_user_reminder_unique' },
);
reminderNotificationSchema.index(
  { userId: 1, readAt: 1, createdAt: -1 },
  { name: 'crm_reminder_notifications_inbox' },
);

const customerImportSchema = new Schema<CustomerImport>(
  {
    partnerId: { type: Schema.Types.ObjectId, required: true },
    csvHash: { type: String, required: true, match: /^[a-f0-9]{64}$/u },
    importedCount: { type: Number, required: true, min: 0, validate: Number.isSafeInteger },
    issueCount: { type: Number, required: true, min: 0, validate: Number.isSafeInteger },
  },
  { timestamps: true, versionKey: false, collection: 'customer_imports' },
);
customerImportSchema.index(
  { partnerId: 1, csvHash: 1 },
  { unique: true, name: 'customer_import_partner_hash_unique' },
);

const recurrenceSettingsSchema = new Schema<RecurrenceSettings>(
  {
    serviceId: { type: Schema.Types.ObjectId, required: true, unique: true },
    recurring: { type: Boolean, required: true, default: false },
    cadence: {
      unit: { type: String, enum: ['days', 'weeks', 'months', 'years'] },
      interval: { type: Number, min: 1, validate: Number.isSafeInteger },
    },
    anchorRule: {
      type: String,
      enum: ['from_completion_date'],
      required: true,
      default: 'from_completion_date',
    },
    handoffMode: {
      type: String,
      enum: ['reminder', 'draft_order'],
      required: true,
      default: 'reminder',
    },
    leadTimeDays: {
      type: Number,
      required: true,
      min: 0,
      validate: Number.isSafeInteger,
      default: 0,
    },
    approved: { type: Boolean, required: true, default: false },
    approvedBy: Schema.Types.ObjectId,
    approvedAt: Date,
    updatedBy: { type: Schema.Types.ObjectId, required: true },
  },
  { timestamps: true, versionKey: false, collection: 'crm_recurrence_settings' },
);
recurrenceSettingsSchema.index(
  { serviceId: 1 },
  { unique: true, name: 'crm_recurrence_service_unique' },
);

const recurrenceHandoffSchema = new Schema<RecurrenceHandoff>(
  {
    sourceOrderId: { type: Schema.Types.ObjectId, required: true, unique: true },
    partnerId: { type: Schema.Types.ObjectId, required: true },
    serviceId: { type: Schema.Types.ObjectId, required: true },
    customerId: { type: Schema.Types.ObjectId, required: true },
    state: {
      type: String,
      enum: ['pending', 'completed', 'dead'],
      required: true,
      default: 'pending',
    },
    attempts: { type: Number, min: 0, validate: Number.isSafeInteger, required: true, default: 0 },
    nextAttemptAt: { type: Date, required: true },
    lastErrorCode: { type: String, maxlength: 80 },
    resultId: Schema.Types.ObjectId,
  },
  { timestamps: true, versionKey: false, collection: 'crm_recurrence_handoffs' },
);
recurrenceHandoffSchema.index(
  { state: 1, nextAttemptAt: 1, _id: 1 },
  { name: 'crm_recurrence_pending' },
);

function getModel<T>(connection: Connection, name: string, schema: Schema<T>, collection: string) {
  return (
    (connection.models[name] as Model<T> | undefined) ??
    connection.model<T>(name, schema, collection)
  );
}

export function crmModelsFor(connection: Connection) {
  return {
    leads: getModel(connection, 'Lead', leadSchema, 'leads'),
    leadActivities: getModel(connection, 'LeadActivity', leadActivitySchema, 'lead_activities'),
    reminders: getModel(connection, 'Reminder', reminderSchema, 'reminders'),
    reminderNotifications: getModel(
      connection,
      'ReminderNotification',
      reminderNotificationSchema,
      'crm_reminder_notifications',
    ),
    customerImports: getModel(
      connection,
      'CustomerImport',
      customerImportSchema,
      'customer_imports',
    ),
    recurrenceSettings: getModel(
      connection,
      'RecurrenceSettings',
      recurrenceSettingsSchema,
      'crm_recurrence_settings',
    ),
    recurrenceHandoffs: getModel(
      connection,
      'RecurrenceHandoff',
      recurrenceHandoffSchema,
      'crm_recurrence_handoffs',
    ),
  } as const;
}

export const {
  leads: LeadModel,
  leadActivities: LeadActivityModel,
  reminders: ReminderModel,
  reminderNotifications: ReminderNotificationModel,
  customerImports: CustomerImportModel,
  recurrenceSettings: RecurrenceSettingsModel,
  recurrenceHandoffs: RecurrenceHandoffModel,
} = crmModelsFor(mongoose.connection);
