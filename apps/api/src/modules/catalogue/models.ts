import mongoose, { Schema, type Connection, type Model } from 'mongoose';

export type ServiceCategory = Readonly<{
  key: string;
  name: string;
  sortOrder: number;
  active: boolean;
}>;

export type Service = Readonly<{
  categoryId: mongoose.Types.ObjectId;
  key: string;
  name: string;
  description: string;
  pricePaise: number;
  gstRateBp: number;
  tatHours: number;
  deliverables: string[];
  active: boolean;
  needsReview: boolean;
  archivedAt?: Date;
  allowedPlanIds: mongoose.Types.ObjectId[];
  formId?: mongoose.Types.ObjectId;
}>;

export type ServiceForm = Readonly<{
  serviceId: mongoose.Types.ObjectId;
  version: number;
  schema: Record<string, unknown>;
  published: boolean;
  publishedAt?: Date;
}>;

export type ServiceDocument = Readonly<{
  serviceId: mongoose.Types.ObjectId;
  docType: string;
  required: boolean;
  helpText: string;
  archivedAt?: Date;
}>;

export type CatalogueRelease = Readonly<{
  contentHash: string;
  parentHash: string;
  categoryKeys: string[];
  serviceKeys: string[];
  addedKeys: string[];
  changedKeys: string[];
  removedKeys: string[];
  createdAt: Date;
}>;

const serviceCategorySchema = new Schema<ServiceCategory>(
  {
    key: { type: String, required: true, lowercase: true, trim: true, maxlength: 80 },
    name: { type: String, required: true, trim: true, maxlength: 160 },
    sortOrder: { type: Number, required: true, min: 0, validate: Number.isSafeInteger },
    active: { type: Boolean, required: true, default: true },
  },
  { timestamps: true, versionKey: false, collection: 'service_categories' },
);
serviceCategorySchema.index({ key: 1 }, { unique: true, name: 'service_categories_key_unique' });
serviceCategorySchema.index(
  { active: 1, sortOrder: 1 },
  { name: 'service_categories_active_order' },
);

const serviceSchema = new Schema<Service>(
  {
    categoryId: { type: Schema.Types.ObjectId, required: true },
    key: { type: String, required: true, lowercase: true, trim: true, maxlength: 80 },
    name: { type: String, required: true, trim: true, maxlength: 160 },
    description: { type: String, required: true, trim: true, maxlength: 4_000 },
    pricePaise: { type: Number, required: true, min: 0, validate: Number.isSafeInteger },
    gstRateBp: {
      type: Number,
      required: true,
      min: 0,
      max: 100_000,
      validate: Number.isSafeInteger,
    },
    tatHours: { type: Number, required: true, min: 1, validate: Number.isSafeInteger },
    deliverables: {
      type: [{ type: String, trim: true, minlength: 1, maxlength: 500 }],
      required: true,
      default: [],
      validate: (items: string[]) => items.length <= 50 && new Set(items).size === items.length,
    },
    active: { type: Boolean, required: true, default: false },
    needsReview: { type: Boolean, required: true, default: true },
    archivedAt: Date,
    allowedPlanIds: [{ type: Schema.Types.ObjectId }],
    formId: Schema.Types.ObjectId,
  },
  { timestamps: true, versionKey: false, collection: 'services' },
);
serviceSchema.index({ key: 1 }, { unique: true, name: 'services_key_unique' });
serviceSchema.index({ categoryId: 1, active: 1 }, { name: 'services_category_active' });
serviceSchema.index({ allowedPlanIds: 1, active: 1 }, { name: 'services_plan_active' });

const serviceFormSchema = new Schema<ServiceForm>(
  {
    serviceId: { type: Schema.Types.ObjectId, required: true },
    version: { type: Number, required: true, min: 1, validate: Number.isSafeInteger },
    schema: { type: Schema.Types.Mixed, required: true },
    published: { type: Boolean, required: true, default: false },
    publishedAt: Date,
  },
  { timestamps: true, versionKey: false, collection: 'service_forms' },
);
serviceFormSchema.index(
  { serviceId: 1, version: 1 },
  { unique: true, name: 'service_forms_service_version_unique' },
);
serviceFormSchema.index(
  { serviceId: 1, published: 1, version: -1 },
  { name: 'service_forms_published_version' },
);

const serviceDocumentSchema = new Schema<ServiceDocument>(
  {
    serviceId: { type: Schema.Types.ObjectId, required: true },
    docType: { type: String, required: true, trim: true, maxlength: 100 },
    required: { type: Boolean, required: true, default: false },
    helpText: { type: String, required: true, trim: true, maxlength: 1_000 },
    archivedAt: Date,
  },
  { timestamps: true, versionKey: false, collection: 'service_documents' },
);
serviceDocumentSchema.index(
  { serviceId: 1, docType: 1 },
  { unique: true, name: 'service_documents_type_unique' },
);

const catalogueReleaseSchema = new Schema<CatalogueRelease>(
  {
    contentHash: { type: String, required: true, match: /^[a-f0-9]{64}$/u },
    parentHash: { type: String, required: true, maxlength: 64 },
    categoryKeys: { type: [String], required: true },
    serviceKeys: { type: [String], required: true },
    addedKeys: { type: [String], required: true },
    changedKeys: { type: [String], required: true },
    removedKeys: { type: [String], required: true },
    createdAt: { type: Date, required: true, default: Date.now },
  },
  { versionKey: false, collection: 'catalogue_releases' },
);
catalogueReleaseSchema.index(
  { contentHash: 1 },
  { unique: true, name: 'catalogue_releases_content_hash_unique' },
);
catalogueReleaseSchema.index(
  { parentHash: 1 },
  { unique: true, name: 'catalogue_releases_parent_hash_unique' },
);
catalogueReleaseSchema.index({ createdAt: -1 }, { name: 'catalogue_releases_created' });

function getModel<T>(connection: Connection, name: string, schema: Schema<T>, collection: string) {
  return (
    (connection.models[name] as Model<T> | undefined) ??
    connection.model<T>(name, schema, collection)
  );
}

export function catalogueModelsFor(connection: Connection) {
  return {
    categories: getModel(
      connection,
      'ServiceCategory',
      serviceCategorySchema,
      'service_categories',
    ),
    services: getModel(connection, 'Service', serviceSchema, 'services'),
    forms: getModel(connection, 'ServiceForm', serviceFormSchema, 'service_forms'),
    documents: getModel(connection, 'ServiceDocument', serviceDocumentSchema, 'service_documents'),
    releases: getModel(
      connection,
      'CatalogueRelease',
      catalogueReleaseSchema,
      'catalogue_releases',
    ),
  } as const;
}

export const {
  categories: ServiceCategoryModel,
  services: ServiceModel,
  forms: ServiceFormModel,
  documents: ServiceDocumentModel,
  releases: CatalogueReleaseModel,
} = catalogueModelsFor(mongoose.connection);
