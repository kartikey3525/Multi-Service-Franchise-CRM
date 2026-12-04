import mongoose, { Types } from 'mongoose';
import { PlanModel } from '../billing/models.js';
import { approvedServiceTerms, type ApprovedOrderTerms } from '../orders/submission-gate.js';
import {
  ServiceCategoryModel,
  ServiceDocumentModel,
  ServiceFormModel,
  ServiceModel,
} from './models.js';

export type CategoryDraft = Readonly<{ key: string; name: string; sortOrder: number }>;
export type CategoryPatch = Partial<CategoryDraft> & Readonly<{ active?: boolean }>;
export type ServiceDraft = Readonly<{
  categoryId: string;
  key: string;
  name: string;
  description: string;
  pricePaise: number;
  gstRateBp: number;
  tatHours: number;
  deliverables?: string[];
  allowedPlanIds: string[];
}>;
export type ServicePatch = Partial<ServiceDraft>;

function categoryDto(value: {
  _id: unknown;
  key: string;
  name: string;
  sortOrder: number;
  active: boolean;
  archivedAt?: Date;
}) {
  return {
    id: String(value._id),
    key: value.key,
    name: value.name,
    sortOrder: value.sortOrder,
    active: value.active,
    archivedAt: value.archivedAt ?? null,
  };
}

function serviceDto(value: {
  _id: unknown;
  categoryId: unknown;
  key: string;
  name: string;
  description: string;
  pricePaise: number;
  gstRateBp: number;
  tatHours: number;
  deliverables?: string[];
  allowedPlanIds: unknown[];
  active: boolean;
  needsReview: boolean;
  archivedAt?: Date;
}) {
  return {
    id: String(value._id),
    categoryId: String(value.categoryId),
    key: value.key,
    name: value.name,
    description: value.description,
    pricePaise: value.pricePaise,
    gstRateBp: value.gstRateBp,
    tatHours: value.tatHours,
    deliverables: value.deliverables ?? [],
    allowedPlanIds: value.allowedPlanIds.map(String),
    active: value.active,
    needsReview: value.needsReview,
    archivedAt: value.archivedAt ?? null,
  };
}

export class MongooseAdminCatalogueRepository {
  async listReviewReport() {
    const database = mongoose.connection.db;
    if (!database) throw new Error('DATABASE_UNAVAILABLE');
    const [services, approvalCandidate] = await Promise.all([
      ServiceModel.find({ archivedAt: { $exists: false } })
        .sort({ name: 1, key: 1 })
        .lean()
        .exec(),
      database.collection('settings').findOne({
        key: 'oa03_service_terms',
        approved: true,
      }) as Promise<ApprovedOrderTerms | null>,
    ]);
    const approval =
      approvalCandidate?.approved === true &&
      approvalCandidate.approvedAt instanceof Date &&
      Number.isFinite(approvalCandidate.approvedAt.getTime()) &&
      Types.ObjectId.isValid(String(approvalCandidate.approvedBy ?? ''))
        ? approvalCandidate
        : null;
    const serviceIds = services.map(({ _id }) => _id);
    const documents = await ServiceDocumentModel.find({
      serviceId: { $in: serviceIds },
      archivedAt: { $exists: false },
    })
      .select('serviceId docType required')
      .lean()
      .exec();
    const documentsByService = new Map<string, typeof documents>();
    for (const document of documents) {
      const key = String(document.serviceId);
      documentsByService.set(key, [...(documentsByService.get(key) ?? []), document]);
    }
    return services
      .map((service) => {
        const terms = approval ? approvedServiceTerms(approval, String(service._id)) : null;
        const serviceDocuments = documentsByService.get(String(service._id)) ?? [];
        const requiredDocuments = serviceDocuments
          .filter((document) => document.required)
          .map(({ docType }) => docType)
          .sort();
        const documentTerms = terms ? [...terms.requiredDocuments].sort() : [];
        const pricePlaceholder = !terms || terms.pricePaise !== service.pricePaise;
        const turnaroundPlaceholder = !terms || terms.turnaroundHours !== service.tatHours;
        const documentListPlaceholder = !terms || !isDeepEqual(requiredDocuments, documentTerms);
        const deliverablesPlaceholder =
          !terms ||
          !isDeepEqual([...(service.deliverables ?? [])].sort(), [...terms.deliverables].sort());
        const needsReview =
          service.needsReview ||
          !service.active ||
          pricePlaceholder ||
          turnaroundPlaceholder ||
          documentListPlaceholder;
        const reviewRequired = needsReview || deliverablesPlaceholder;
        return {
          id: String(service._id),
          key: service.key,
          name: service.name,
          status: reviewRequired ? 'review-required' : 'active',
          needsReview: reviewRequired,
          orderable: service.active && !reviewRequired,
          placeholders: {
            price: pricePlaceholder,
            turnaround: turnaroundPlaceholder,
            documentList: documentListPlaceholder,
            deliverables: deliverablesPlaceholder,
          },
        };
      })
      .filter(
        ({ needsReview, placeholders }) =>
          needsReview ||
          placeholders.price ||
          placeholders.turnaround ||
          placeholders.documentList ||
          placeholders.deliverables,
      );
  }

  async listCategories() {
    const rows = await ServiceCategoryModel.find({}).sort({ sortOrder: 1, key: 1 }).lean().exec();
    return rows.map(categoryDto);
  }

  async createCategory(input: CategoryDraft) {
    const row = await ServiceCategoryModel.create({ ...input, active: true });
    return categoryDto(row.toObject());
  }

  async findCategory(id: string) {
    if (!Types.ObjectId.isValid(id)) return null;
    const row = await ServiceCategoryModel.findById(id).lean().exec();
    return row ? categoryDto(row) : null;
  }

  async updateCategory(id: string, input: CategoryPatch) {
    const row = await ServiceCategoryModel.findByIdAndUpdate(
      id,
      { $set: input },
      { returnDocument: 'after', runValidators: true },
    )
      .lean()
      .exec();
    return row ? categoryDto(row) : null;
  }

  async categoryHasServices(id: string) {
    return ServiceModel.exists({
      categoryId: new Types.ObjectId(id),
      archivedAt: { $exists: false },
    });
  }

  async listServices() {
    const rows = await ServiceModel.find({}).sort({ updatedAt: -1, key: 1 }).lean().exec();
    return rows.map(serviceDto);
  }

  async listPlanVisibility() {
    const plans = await PlanModel.find({ archivedAt: { $exists: false } })
      .select('_id key name active needsReview')
      .sort({ key: 1 })
      .lean()
      .exec();
    return plans.map((plan) => ({
      id: String(plan._id),
      key: plan.key,
      name: plan.name,
      active: plan.active,
      needsReview: plan.needsReview,
    }));
  }

  async findService(id: string) {
    if (!Types.ObjectId.isValid(id)) return null;
    const row = await ServiceModel.findById(id).lean().exec();
    return row ? serviceDto(row) : null;
  }

  async validatePlanVisibility(planIds: string[]) {
    const ids = planIds.map((id) => new Types.ObjectId(id));
    const count = await PlanModel.countDocuments({
      _id: { $in: ids },
      archivedAt: { $exists: false },
    }).exec();
    return count === new Set(planIds).size;
  }

  async createService(input: ServiceDraft) {
    const category = await ServiceCategoryModel.findOne({ _id: input.categoryId, active: true })
      .lean()
      .exec();
    if (!category) throw new Error('CATEGORY_NOT_FOUND');
    if (!(await this.validatePlanVisibility(input.allowedPlanIds)))
      throw new Error('PLAN_NOT_FOUND');
    const row = await ServiceModel.create({
      ...input,
      categoryId: new Types.ObjectId(input.categoryId),
      allowedPlanIds: input.allowedPlanIds.map((id) => new Types.ObjectId(id)),
      active: false,
      needsReview: true,
    });
    return serviceDto(row.toObject());
  }

  async updateService(id: string, input: ServicePatch) {
    const before = await ServiceModel.findOne({ _id: id, archivedAt: { $exists: false } })
      .lean()
      .exec();
    if (!before) return null;
    if (input.categoryId) {
      const category = await ServiceCategoryModel.findOne({ _id: input.categoryId, active: true })
        .lean()
        .exec();
      if (!category) throw new Error('CATEGORY_NOT_FOUND');
    }
    if (input.allowedPlanIds && !(await this.validatePlanVisibility(input.allowedPlanIds)))
      throw new Error('PLAN_NOT_FOUND');
    const update = {
      ...input,
      ...(input.categoryId ? { categoryId: new Types.ObjectId(input.categoryId) } : {}),
      ...(input.allowedPlanIds
        ? { allowedPlanIds: input.allowedPlanIds.map((planId) => new Types.ObjectId(planId)) }
        : {}),
      active: false,
      needsReview: true,
    };
    const row = await ServiceModel.findOneAndUpdate(
      { _id: id, archivedAt: { $exists: false } },
      { $set: update },
      { returnDocument: 'after', runValidators: true },
    )
      .lean()
      .exec();
    return row ? serviceDto(row) : null;
  }

  async archiveService(id: string) {
    const row = await ServiceModel.findOneAndUpdate(
      { _id: id, archivedAt: { $exists: false } },
      { $set: { active: false, needsReview: true, archivedAt: new Date() } },
      { returnDocument: 'after' },
    )
      .lean()
      .exec();
    return row ? serviceDto(row) : null;
  }

  async activateApprovedService(id: string) {
    if (!Types.ObjectId.isValid(id)) return null;
    const database = mongoose.connection.db;
    if (!database) throw new Error('DATABASE_UNAVAILABLE');
    const approval = (await database
      .collection('settings')
      .findOne({ key: 'oa03_service_terms', approved: true })) as ApprovedOrderTerms | null;
    if (
      !approval ||
      !(approval.approvedAt instanceof Date) ||
      !Types.ObjectId.isValid(approval.approvedBy ?? '')
    )
      throw new Error('CATALOGUE_ACTIVATION_UNAPPROVED');
    const planTerms = await database.collection('settings').findOne({ key: 'plan_terms' });
    if (
      planTerms?.approved !== true ||
      planTerms.needsReview !== false ||
      !(planTerms.approvedAt instanceof Date) ||
      !Number.isFinite(planTerms.approvedAt.getTime()) ||
      !Types.ObjectId.isValid(String(planTerms.approvedBy ?? ''))
    )
      throw new Error('CATALOGUE_ACTIVATION_UNAPPROVED');

    const service = await ServiceModel.findOne({ _id: id, archivedAt: { $exists: false } })
      .lean()
      .exec();
    if (!service) return null;
    const terms = approvedServiceTerms(approval, id);
    const approvedPlans = await PlanModel.find({
      _id: { $in: service.allowedPlanIds },
      archivedAt: { $exists: false },
      active: true,
      needsReview: false,
    })
      .select('_id key')
      .lean()
      .exec();
    const servicePlanKeys = approvedPlans.map(({ key }) => key).sort();
    const termsPlanKeys = terms?.allowedPlanKeys ? [...terms.allowedPlanKeys].sort() : [];
    if (
      !terms ||
      terms.pricePaise !== service.pricePaise ||
      terms.gstRateBp !== service.gstRateBp ||
      terms.turnaroundHours !== service.tatHours ||
      termsPlanKeys.length === 0 ||
      !isDeepEqual(servicePlanKeys, termsPlanKeys) ||
      service.allowedPlanIds.length === 0 ||
      approvedPlans.length !== new Set(service.allowedPlanIds.map(String)).size
    )
      throw new Error('CATALOGUE_ACTIVATION_TERMS_MISMATCH');

    const [category, publishedForm, documents] = await Promise.all([
      ServiceCategoryModel.findOne({ _id: service.categoryId, active: true }).lean().exec(),
      ServiceFormModel.findOne({ serviceId: service._id, published: true }).lean().exec(),
      ServiceDocumentModel.find({ serviceId: service._id, archivedAt: { $exists: false } })
        .select('docType required')
        .lean()
        .exec(),
    ]);
    if (!category || !publishedForm) throw new Error('CATALOGUE_ACTIVATION_PREREQUISITES_MISSING');
    const actualRequired = documents
      .filter(({ required }) => required)
      .map(({ docType }) => docType)
      .sort();
    const approvedRequired = [...terms.requiredDocuments].sort();
    if (!isDeepEqual(actualRequired, approvedRequired))
      throw new Error('CATALOGUE_ACTIVATION_DOCUMENTS_MISMATCH');
    if (!isDeepEqual([...(service.deliverables ?? [])].sort(), [...terms.deliverables].sort()))
      throw new Error('CATALOGUE_ACTIVATION_DELIVERABLES_MISMATCH');

    const row = await ServiceModel.findOneAndUpdate(
      { _id: service._id, active: false, needsReview: true, archivedAt: { $exists: false } },
      { $set: { active: true, needsReview: false } },
      { returnDocument: 'after', runValidators: true },
    )
      .lean()
      .exec();
    if (!row) throw new Error('CATALOGUE_ACTIVATION_CONFLICT');
    return serviceDto(row);
  }
}

function isDeepEqual(left: readonly string[], right: readonly string[]) {
  return left.length === right.length && left.every((value, index) => value === right[index]);
}
