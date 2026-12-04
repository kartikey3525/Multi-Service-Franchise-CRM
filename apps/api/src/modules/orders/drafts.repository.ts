import { randomUUID } from 'node:crypto';
import { Types } from 'mongoose';
import { CustomerModel, OrderModel } from './models.js';
import { PartnerModel } from '../partners/models.js';
import { PlanModel } from '../billing/models.js';
import {
  ServiceCategoryModel,
  ServiceDocumentModel,
  ServiceFormModel,
  ServiceModel,
} from '../catalogue/models.js';
import { scopeToActor, type Actor } from '../identity/actor.js';

export type PrivateDraftFiles = Readonly<{
  signPut(key: string, contentType: string, size: number): Promise<string>;
  objectExists(key: string): Promise<boolean>;
}>;

function requirePartner(actor: Actor | undefined): asserts actor is Actor & { partnerId: string } {
  if (
    !actor?.userId ||
    actor.kind !== 'partner' ||
    !actor.partnerId ||
    !Types.ObjectId.isValid(actor.partnerId)
  )
    throw new Error('PARTNER_ACTOR_REQUIRED');
}

function taxPaise(pricePaise: number, gstRateBp: number) {
  return Number((BigInt(pricePaise) * BigInt(gstRateBp) + 5_000n) / 10_000n);
}
function scoped(filter: Record<string, unknown>, actor: Actor | undefined) {
  return scopeToActor(filter, actor) as never;
}

export class MongooseOrderDraftRepository {
  constructor(private readonly files: PrivateDraftFiles) {}

  private async eligiblePartner(actor: Actor | undefined) {
    requirePartner(actor);
    // partnerId is the root partner's own _id, not a denormalized partnerId field.
    const partner = await PartnerModel.findOne({ _id: new Types.ObjectId(actor.partnerId) })
      .select('planId status needsReview')
      .lean()
      .exec();
    if (!partner || partner.status !== 'active' || partner.needsReview || !partner.planId)
      return null;
    const plan = await PlanModel.findOne({
      _id: partner.planId,
      active: true,
      needsReview: false,
      archivedAt: { $exists: false },
    })
      .select('_id')
      .lean()
      .exec();
    return plan ? { partnerId: actor.partnerId, planId: String(partner.planId) } : null;
  }

  async options(actor: Actor | undefined) {
    const partner = await this.eligiblePartner(actor);
    if (!partner) return { services: [], customers: [] };
    const [services, customers] = await Promise.all([
      ServiceModel.find({
        active: true,
        needsReview: false,
        archivedAt: { $exists: false },
        allowedPlanIds: new Types.ObjectId(partner.planId),
      })
        .lean()
        .exec(),
      CustomerModel.find(scoped({ status: 'active' }, actor))
        .select('_id name businessName')
        .sort({ name: 1, _id: 1 })
        .lean()
        .exec(),
    ]);
    const eligible = [];
    for (const service of services) {
      const category = await ServiceCategoryModel.findOne({ _id: service.categoryId, active: true })
        .select('_id')
        .lean()
        .exec();
      const form = await ServiceFormModel.findOne({ serviceId: service._id, published: true })
        .sort({ version: -1 })
        .lean()
        .exec();
      if (!category || !form) continue;
      const documents = await ServiceDocumentModel.find({
        serviceId: service._id,
        archivedAt: { $exists: false },
      })
        .sort({ docType: 1 })
        .lean()
        .exec();
      const gstPaise = taxPaise(service.pricePaise, service.gstRateBp);
      eligible.push({
        id: String(service._id),
        key: service.key,
        name: service.name,
        description: service.description,
        pricePaise: service.pricePaise,
        gstRateBp: service.gstRateBp,
        gstPaise,
        totalPaise: service.pricePaise + gstPaise,
        tatHours: service.tatHours,
        form: { version: form.version, schema: form.schema },
        documents: documents.map(({ _id, docType, required, helpText }) => ({
          id: String(_id),
          docType,
          required,
          helpText,
        })),
      });
    }
    return {
      services: eligible,
      customers: customers.map((customer) => ({
        id: String(customer._id),
        name: customer.name,
        businessName: customer.businessName ?? null,
      })),
    };
  }

  private async selected(actor: Actor | undefined, serviceId: string, customerId: string) {
    const partner = await this.eligiblePartner(actor);
    if (!partner || !Types.ObjectId.isValid(serviceId) || !Types.ObjectId.isValid(customerId))
      return null;
    const options = await this.options(actor);
    const service = options.services.find((entry) => entry.id === serviceId);
    const customer = await CustomerModel.findOne(
      scoped(
        {
          _id: new Types.ObjectId(customerId),
          status: 'active',
        },
        actor,
      ),
    )
      .lean()
      .exec();
    if (!service || !customer) return null;
    return { partner, service, customer };
  }

  async save(
    actor: Actor | undefined,
    input: {
      draftKey: string;
      serviceId: string;
      customerId: string;
      formData: Record<string, unknown>;
    },
  ) {
    const selection = await this.selected(actor, input.serviceId, input.customerId);
    if (!selection) return null;
    requirePartner(actor);
    const partnerId = new Types.ObjectId(actor.partnerId);
    const number = `DRAFT-${randomUUID()}`;
    try {
      const row = await OrderModel.findOneAndUpdate(
        scoped({ clientDraftKey: input.draftKey, status: 'draft' }, actor),
        {
          $setOnInsert: {
            number,
            partnerId,
            clientDraftKey: input.draftKey,
            status: 'draft',
            slaPausedTotalSubmittedSec: 0,
            documents: [],
          },
          $set: {
            customerId: new Types.ObjectId(input.customerId),
            serviceId: new Types.ObjectId(input.serviceId),
            formVersion: selection.service.form.version,
            formData: input.formData,
            pricePaise: selection.service.pricePaise,
            gstPaise: selection.service.gstPaise,
            customerFeePaise: 0,
          },
        },
        { upsert: true, returnDocument: 'after', runValidators: true, setDefaultsOnInsert: true },
      )
        .lean()
        .exec();
      return row ? this.dto(row) : null;
    } catch (error) {
      if ((error as { code?: number }).code !== 11000) throw error;
      const existing = await OrderModel.findOne(
        scoped({ partnerId, clientDraftKey: input.draftKey, status: 'draft' }, actor),
      )
        .lean()
        .exec();
      if (!existing) throw error;
      return this.dto(existing);
    }
  }

  async find(actor: Actor | undefined, draftKey: string) {
    requirePartner(actor);
    const row = await OrderModel.findOne(
      scoped({ clientDraftKey: draftKey, status: 'draft' }, actor),
    )
      .lean()
      .exec();
    return row ? this.dto(row) : null;
  }

  async createDocumentUpload(
    actor: Actor | undefined,
    draftKey: string,
    input: {
      documentType: string;
      fileName: string;
      contentType: string;
      size: number;
    },
  ) {
    requirePartner(actor);
    const draft = await OrderModel.findOne(
      scoped({ clientDraftKey: draftKey, status: 'draft' }, actor),
    )
      .select('+documents.fileKey')
      .lean()
      .exec();
    if (!draft) return null;
    const options = await this.options(actor);
    const service = options.services.find((entry) => String(entry.id) === String(draft.serviceId));
    const requirement = service?.documents.find(
      (document) => document.docType === input.documentType,
    );
    if (!requirement) return null;
    const fileKey = `order-drafts/${actor.partnerId}/${draftKey}/${randomUUID()}`;
    const url = await this.files.signPut(fileKey, input.contentType, input.size);
    const row = await OrderModel.findOneAndUpdate(
      scoped({ _id: draft._id, status: 'draft' }, actor),
      {
        $push: {
          documents: {
            documentType: input.documentType,
            fileKey,
            fileName: input.fileName,
            contentType: input.contentType,
            size: input.size,
            status: 'pending_upload',
          },
        },
      },
      { returnDocument: 'after', runValidators: true },
    )
      .lean()
      .exec();
    return row ? { id: String(row.documents.at(-1)?._id), url } : null;
  }

  async completeDocumentUpload(actor: Actor | undefined, draftKey: string, documentId: string) {
    requirePartner(actor);
    const draft = await OrderModel.findOne(
      scoped({ clientDraftKey: draftKey, status: 'draft' }, actor),
    )
      .select('+documents.fileKey')
      .lean()
      .exec();
    if (!draft) return false;
    const document = draft.documents.find((item) => String(item._id) === documentId);
    if (
      !document ||
      document.status !== 'pending_upload' ||
      !(await this.files.objectExists(document.fileKey))
    )
      return false;
    const result = await OrderModel.updateOne(
      scoped(
        {
          _id: draft._id,
          'documents._id': new Types.ObjectId(documentId),
          'documents.status': 'pending_upload',
        },
        actor,
      ),
      { $set: { 'documents.$.status': 'uploaded' } },
    ).exec();
    return result.modifiedCount === 1;
  }

  private dto(row: {
    _id: unknown;
    clientDraftKey?: string;
    customerId: unknown;
    serviceId: unknown;
    formVersion: number;
    formData: Record<string, unknown>;
    pricePaise: number;
    gstPaise: number;
    documents?: readonly {
      _id?: unknown;
      documentType: string;
      fileName: string;
      contentType: string;
      size: number;
      status: string;
    }[];
    updatedAt?: Date;
  }) {
    return {
      id: String(row._id),
      draftKey: row.clientDraftKey,
      customerId: String(row.customerId),
      serviceId: String(row.serviceId),
      formVersion: row.formVersion,
      formData: row.formData,
      pricePaise: row.pricePaise,
      gstPaise: row.gstPaise,
      totalPaise: row.pricePaise + row.gstPaise,
      documents: (row.documents ?? []).map((document) => ({
        id: String(document._id ?? ''),
        documentType: document.documentType,
        fileName: document.fileName,
        contentType: document.contentType,
        size: document.size,
        status: document.status,
      })),
      updatedAt: row.updatedAt ?? null,
    };
  }
}
