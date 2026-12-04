import { isDeepStrictEqual } from 'node:util';
import mongoose, { Types } from 'mongoose';
import { PlanModel } from '../billing/models.js';
import {
  CatalogueReleaseModel,
  ServiceCategoryModel,
  ServiceDocumentModel,
  ServiceFormModel,
  ServiceModel,
} from './models.js';
import type { CatalogueImport } from './import.schema.js';
import type { CatalogueImportDiff, CatalogueReleaseApplyResult } from './import.service.js';

type Release = Readonly<{
  contentHash: string;
  parentHash: string;
  serviceKeys: string[];
  categoryKeys: string[];
  createdAt: Date;
}>;

function changed(
  existing: Record<string, unknown>,
  incoming: Record<string, unknown>,
  targetCategoryId: string | undefined,
) {
  return (
    String(existing.categoryId) !== targetCategoryId ||
    ['name', 'description', 'pricePaise', 'gstRateBp', 'tatHours'].some(
      (key) => existing[key] !== incoming[key],
    ) ||
    !isDeepStrictEqual(existing.deliverables ?? [], incoming.deliverables)
  );
}

export class MongooseCatalogueImportRepository {
  constructor(private readonly afterCategoryWrite?: (index: number) => Promise<void> | void) {}

  async previewRelease(documents: readonly CatalogueImport[]): Promise<CatalogueImportDiff> {
    const incomingKeys = documents.flatMap((document) => document.services.map(({ key }) => key));
    const prior = (await CatalogueReleaseModel.findOne({})
      .sort({ createdAt: -1, _id: -1 })
      .lean()
      .exec()) as Release | null;
    const incomingCategories = documents.map(({ category }) => category);
    const currentCategories = await ServiceCategoryModel.find({
      key: { $in: incomingCategories.map(({ key }) => key) },
    })
      .select('key name sortOrder')
      .lean()
      .exec();
    const currentCategoriesByKey = new Map(
      currentCategories.map((category) => [category.key, category]),
    );
    const existing = await ServiceModel.find({ key: { $in: incomingKeys } })
      .select(
        'categoryId key name description pricePaise gstRateBp tatHours deliverables allowedPlanIds',
      )
      .lean()
      .exec();
    const existingByKey = new Map(existing.map((row) => [row.key, row]));
    const planKeys = [
      ...new Set(
        documents.flatMap((document) =>
          document.services.flatMap((service) => service.allowedPlanKeys),
        ),
      ),
    ];
    const incomingPlans = await PlanModel.find({ key: { $in: planKeys } })
      .select('key')
      .lean()
      .exec();
    if (incomingPlans.length !== planKeys.length)
      throw new Error('CATALOGUE_PLAN_VISIBILITY_INVALID');
    const plans = await PlanModel.find({
      $or: [
        { key: { $in: planKeys } },
        { _id: { $in: existing.flatMap((service) => service.allowedPlanIds ?? []) } },
      ],
    })
      .select('key')
      .lean()
      .exec();
    const planKeysById = new Map(plans.map((plan) => [String(plan._id), plan.key]));
    const added: string[] = [];
    const changedKeys: string[] = [];
    for (const category of incomingCategories) {
      const current = currentCategoriesByKey.get(category.key);
      const diffKey = `category:${category.key}`;
      if (!current) added.push(diffKey);
      else if (current.name !== category.name || current.sortOrder !== category.sortOrder)
        changedKeys.push(diffKey);
    }
    for (const document of documents) {
      for (const incoming of document.services) {
        const current = existingByKey.get(incoming.key);
        if (!current) {
          added.push(incoming.key);
          continue;
        }
        const currentForm = await ServiceFormModel.findOne({ serviceId: current._id })
          .sort({ version: -1 })
          .lean()
          .exec();
        const currentDocuments = await ServiceDocumentModel.find({
          serviceId: current._id,
          archivedAt: { $exists: false },
        })
          .select('docType required helpText')
          .lean()
          .exec();
        const docsMismatch = !isDeepStrictEqual(
          currentDocuments
            .map(({ docType, required, helpText }) => ({ docType, required, helpText }))
            .sort((a, b) => a.docType.localeCompare(b.docType)),
          incoming.documents
            .map(({ docType, required, helpText }) => ({ docType, required, helpText }))
            .sort((a, b) => a.docType.localeCompare(b.docType)),
        );
        const currentPlanKeys = (current.allowedPlanIds ?? [])
          .map((id) => planKeysById.get(String(id)))
          .filter((key): key is string => Boolean(key))
          .sort();
        const incomingPlanKeys = [...incoming.allowedPlanKeys].sort();
        const targetCategory = currentCategoriesByKey.get(document.category.key);
        if (
          changed(
            current as unknown as Record<string, unknown>,
            incoming,
            targetCategory?._id ? String(targetCategory._id) : undefined,
          ) ||
          !isDeepStrictEqual(currentForm?.schema, incoming.form) ||
          docsMismatch ||
          !isDeepStrictEqual(currentPlanKeys, incomingPlanKeys)
        )
          changedKeys.push(incoming.key);
      }
    }
    const currentKeys = new Set(incomingKeys);
    const removedServices = (prior?.serviceKeys ?? []).filter((key) => !currentKeys.has(key));
    const currentCategoryKeys = new Set(incomingCategories.map(({ key }) => key));
    const removedCategories = (prior?.categoryKeys ?? [])
      .filter((key) => !currentCategoryKeys.has(key))
      .map((key) => `category:${key}`);
    return {
      baseHash: prior?.contentHash ?? null,
      added: added.sort(),
      changed: changedKeys.sort(),
      removed: [...removedServices, ...removedCategories].sort(),
    };
  }

  async applyRelease(input: {
    documents: readonly CatalogueImport[];
    releaseHash: string;
    diff: CatalogueImportDiff;
  }): Promise<CatalogueReleaseApplyResult> {
    const existingRelease = await CatalogueReleaseModel.findOne({ contentHash: input.releaseHash })
      .lean()
      .exec();
    if (existingRelease) return { id: String(existingRelease._id), applied: true, noOp: true };

    const session = await mongoose.startSession();
    let createdId: Types.ObjectId | undefined;
    let replayed = false;
    try {
      await session.withTransaction(async () => {
        const racedRelease = await CatalogueReleaseModel.findOne({ contentHash: input.releaseHash })
          .session(session)
          .lean()
          .exec();
        if (racedRelease) {
          createdId = racedRelease._id;
          replayed = true;
          return;
        }
        const latestRelease = (await CatalogueReleaseModel.findOne({})
          .sort({ createdAt: -1, _id: -1 })
          .session(session)
          .lean()
          .exec()) as Release | null;
        if ((latestRelease?.contentHash ?? null) !== input.diff.baseHash)
          throw new Error('CATALOGUE_RELEASE_CONFLICT');
        for (const [index, document] of input.documents.entries()) {
          await this.importCategory(document, session);
          await this.afterCategoryWrite?.(index);
        }
        const removedServices = input.diff.removed.filter((key) => !key.startsWith('category:'));
        const removedCategories = input.diff.removed
          .filter((key) => key.startsWith('category:'))
          .map((key) => key.slice('category:'.length));
        if (removedServices.length) {
          await ServiceModel.updateMany(
            { key: { $in: removedServices } },
            {
              $set: {
                active: false,
                needsReview: true,
                allowedPlanIds: [],
                archivedAt: new Date(),
              },
            },
            { session },
          ).exec();
        }
        for (const categoryKey of removedCategories) {
          const category = await ServiceCategoryModel.findOne({ key: categoryKey })
            .session(session)
            .lean()
            .exec();
          if (!category) continue;
          const remainingServices = await ServiceModel.countDocuments({
            categoryId: category._id,
            archivedAt: { $exists: false },
          })
            .session(session)
            .exec();
          if (remainingServices === 0)
            await ServiceCategoryModel.updateOne(
              { _id: category._id },
              { $set: { active: false } },
              { session },
            ).exec();
        }
        const [release] = await CatalogueReleaseModel.create(
          [
            {
              contentHash: input.releaseHash,
              parentHash: input.diff.baseHash ?? 'ROOT',
              categoryKeys: input.documents.map(({ category }) => category.key),
              serviceKeys: input.documents.flatMap((document) =>
                document.services.map(({ key }) => key),
              ),
              addedKeys: input.diff.added,
              changedKeys: input.diff.changed,
              removedKeys: input.diff.removed,
            },
          ],
          { session },
        );
        if (!release) throw new Error('CATALOGUE_RELEASE_RECORD_FAILED');
        createdId = release._id;
      });
      if (!createdId) throw new Error('CATALOGUE_RELEASE_APPLY_FAILED');
      const priorToApply = await CatalogueReleaseModel.findOne({ _id: createdId }).lean().exec();
      return {
        id: String(createdId),
        applied: true,
        noOp:
          replayed ||
          (priorToApply?.contentHash === input.releaseHash &&
            !input.diff.added.length &&
            !input.diff.changed.length &&
            !input.diff.removed.length),
      };
    } catch (error) {
      if (typeof error === 'object' && error !== null && 'code' in error && error.code === 11000) {
        const raced = await CatalogueReleaseModel.findOne({ contentHash: input.releaseHash })
          .lean()
          .exec();
        if (raced) return { id: String(raced._id), applied: true, noOp: true };
        throw new Error('CATALOGUE_RELEASE_CONFLICT');
      }
      throw error;
    } finally {
      await session.endSession();
    }
  }

  async listReleases(limit = 25) {
    const rows = await CatalogueReleaseModel.find({})
      .sort({ createdAt: -1, _id: -1 })
      .limit(limit)
      .select('contentHash categoryKeys serviceKeys addedKeys changedKeys removedKeys createdAt')
      .lean()
      .exec();
    const allKeys = [...new Set(rows.flatMap((row) => row.serviceKeys))];
    const currentServices = await ServiceModel.find({ key: { $in: allKeys } })
      .select('key active needsReview archivedAt')
      .lean()
      .exec();
    const currentByKey = new Map(currentServices.map((service) => [service.key, service]));
    return rows.map((row) => ({
      id: String(row._id),
      contentHash: row.contentHash,
      categoryCount: row.categoryKeys.length,
      serviceCount: row.serviceKeys.length,
      added: row.addedKeys,
      changed: row.changedKeys,
      removed: row.removedKeys,
      services: row.serviceKeys.map((key) => {
        const service = currentByKey.get(key);
        const status =
          !service || service.archivedAt
            ? 'imported'
            : service.active
              ? 'active'
              : service.needsReview
                ? 'review-required'
                : 'approved';
        return { key, status };
      }),
      createdAt: row.createdAt,
    }));
  }

  private async importCategory(document: CatalogueImport, session: mongoose.ClientSession) {
    const planKeys = [...new Set(document.services.flatMap((service) => service.allowedPlanKeys))];
    const plans = await PlanModel.find({ key: { $in: planKeys } })
      .select('_id key')
      .session(session)
      .lean()
      .exec();
    if (plans.length !== planKeys.length) throw new Error('CATALOGUE_PLAN_VISIBILITY_INVALID');
    const planIdsByKey = new Map(plans.map((plan) => [plan.key, plan._id]));
    const category = await ServiceCategoryModel.findOneAndUpdate(
      { key: document.category.key },
      {
        $set: { name: document.category.name, sortOrder: document.category.sortOrder },
        $setOnInsert: { active: true },
      },
      { upsert: true, returnDocument: 'after', runValidators: true, session },
    )
      .lean()
      .exec();
    if (!category) throw new Error('CATALOGUE_CATEGORY_IMPORT_FAILED');

    for (const imported of document.services) {
      const service = await ServiceModel.findOneAndUpdate(
        { key: imported.key },
        {
          $set: {
            categoryId: category._id,
            name: imported.name,
            description: imported.description,
            pricePaise: imported.pricePaise,
            gstRateBp: imported.gstRateBp,
            tatHours: imported.tatHours,
            deliverables: imported.deliverables,
            active: false,
            needsReview: true,
            allowedPlanIds: imported.allowedPlanKeys.map((key) => {
              const planId = planIdsByKey.get(key);
              if (!planId) throw new Error('CATALOGUE_PLAN_VISIBILITY_INVALID');
              return planId;
            }),
          },
          $unset: { archivedAt: 1 },
          $setOnInsert: { key: imported.key },
        },
        { upsert: true, returnDocument: 'after', runValidators: true, session },
      )
        .lean()
        .exec();
      if (!service) throw new Error('CATALOGUE_SERVICE_IMPORT_FAILED');

      const latestForm = await ServiceFormModel.findOne({ serviceId: service._id })
        .sort({ version: -1 })
        .session(session)
        .lean()
        .exec();
      let formId = latestForm?._id;
      if (!latestForm || !isDeepStrictEqual(latestForm.schema, imported.form)) {
        const version = (latestForm?.version ?? 0) + 1;
        const [form] = await ServiceFormModel.create(
          [{ serviceId: service._id, version, schema: imported.form, published: false }],
          { session },
        );
        if (!form) throw new Error('CATALOGUE_FORM_IMPORT_FAILED');
        formId = form._id;
      }
      await ServiceModel.updateOne({ _id: service._id }, { $set: { formId } }, { session }).exec();

      for (const document of imported.documents) {
        await ServiceDocumentModel.updateOne(
          { serviceId: service._id, docType: document.docType },
          {
            $set: { required: document.required, helpText: document.helpText },
            $unset: { archivedAt: 1 },
          },
          { upsert: true, runValidators: true, session },
        ).exec();
      }
      await ServiceDocumentModel.updateMany(
        {
          serviceId: service._id,
          docType: { $nin: imported.documents.map(({ docType }) => docType) },
          archivedAt: { $exists: false },
        },
        { $set: { archivedAt: new Date() } },
        { session },
      ).exec();
    }
  }
}
