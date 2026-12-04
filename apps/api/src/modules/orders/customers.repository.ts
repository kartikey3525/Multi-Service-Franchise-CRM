import { Types } from 'mongoose';
import { CustomerImportModel } from '../crm/models.js';
import { scopeToActor, type Actor } from '../identity/actor.js';
import { encryptField } from '../identity/field-encryption.js';
import { CustomerModel, OrderModel } from './models.js';
import { ServiceModel } from '../catalogue/models.js';
import type { Customer } from './models.js';

export type CustomerDraft = Readonly<{
  name: string;
  mobile: string;
  email?: string;
  businessName?: string;
  billingAddress?: string;
  billingState?: string;
  gstin?: string;
  businesses?: readonly Readonly<{
    name: string;
    gstin?: string;
    billingAddress?: string;
    billingState?: string;
  }>[];
  pan?: string;
  notes?: string;
  status?: 'active' | 'inactive';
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
function normalizedMobile(value: string) {
  return value.replace(/[\s().-]/gu, '');
}
function normalizedGstin(value?: string) {
  return value?.trim().toUpperCase() || undefined;
}

function dto(row: {
  _id: unknown;
  name: string;
  mobile: string;
  email?: string;
  businessName?: string;
  billingAddress?: string;
  billingState?: string;
  gstin?: string;
  businesses?: readonly Readonly<{
    name: string;
    gstin?: string;
    billingAddress?: string;
    billingState?: string;
  }>[];
  panEnc?: string;
  notes?: string;
  status: string;
  createdAt?: Date;
  updatedAt?: Date;
}) {
  return {
    id: String(row._id),
    name: row.name,
    mobile: row.mobile,
    email: row.email ?? null,
    businessName: row.businessName ?? null,
    billingAddress: row.billingAddress ?? null,
    billingState: row.billingState ?? null,
    gstin: row.gstin ?? null,
    businesses: row.businesses?.length
      ? row.businesses.map(({ name, gstin, billingAddress, billingState }) => ({
          name,
          ...(gstin ? { gstin } : {}),
          ...(billingAddress ? { billingAddress } : {}),
          ...(billingState ? { billingState } : {}),
        }))
      : row.businessName
        ? [
            {
              name: row.businessName,
              ...(row.gstin ? { gstin: row.gstin } : {}),
              ...(row.billingAddress ? { billingAddress: row.billingAddress } : {}),
              ...(row.billingState ? { billingState: row.billingState } : {}),
            },
          ]
        : [],
    panPresent: Boolean(row.panEnc),
    notes: row.notes ?? null,
    status: row.status,
    createdAt: row.createdAt ?? null,
    updatedAt: row.updatedAt ?? null,
  };
}

export class MongooseCustomersRepository {
  constructor(private readonly encryptionKey: string) {}

  async list(actor: Actor | undefined) {
    requirePartner(actor);
    const rows = await CustomerModel.find(scopeToActor({}, actor))
      .select('+panEnc')
      .sort({ createdAt: -1, _id: -1 })
      .lean()
      .exec();
    return rows.map(dto);
  }

  async find(actor: Actor | undefined, id: string) {
    requirePartner(actor);
    const row = await CustomerModel.findOne(scopeToActor({ _id: new Types.ObjectId(id) }, actor))
      .select('+panEnc')
      .lean()
      .exec();
    return row ? dto(row) : null;
  }

  async detail(actor: Actor | undefined, id: string) {
    requirePartner(actor);
    const customer = await this.find(actor, id);
    if (!customer) return null;
    const orders = await OrderModel.find(
      scopeToActor({ customerId: new Types.ObjectId(id) }, actor),
    )
      .select('_id number serviceId status createdAt completedAt')
      .sort({ createdAt: -1, _id: -1 })
      .limit(100)
      .lean()
      .exec();
    const serviceIds = [...new Set(orders.map((order) => String(order.serviceId)))].map(
      (serviceId) => new Types.ObjectId(serviceId),
    );
    const services = serviceIds.length
      ? await ServiceModel.find({ _id: { $in: serviceIds } })
          .select('_id name')
          .lean()
          .exec()
      : [];
    const serviceNames = new Map(services.map((service) => [String(service._id), service.name]));
    return {
      ...customer,
      serviceHistory: orders.map((order) => ({
        orderRef: order.number,
        serviceName: serviceNames.get(String(order.serviceId)) ?? 'Archived service',
        status: order.status,
        createdAt: order.createdAt,
        completedAt: order.completedAt ?? null,
      })),
    };
  }

  async possibleDuplicates(
    actor: Actor | undefined,
    input: { mobile: string; gstin?: string | undefined },
    excludingId?: string,
  ) {
    requirePartner(actor);
    const mobile = normalizedMobile(input.mobile);
    const gstin = normalizedGstin(input.gstin);
    const clauses: Record<string, unknown>[] = [{ mobile }];
    if (gstin) clauses.push({ gstin });
    const row = await CustomerModel.findOne(
      scopeToActor(
        { $or: clauses, ...(excludingId ? { _id: { $ne: new Types.ObjectId(excludingId) } } : {}) },
        actor,
      ),
    )
      .select('_id mobile gstin')
      .lean()
      .exec();
    if (!row) return [];
    const matches: string[] = [];
    if (row.mobile === mobile) matches.push('mobile');
    if (gstin && row.gstin === gstin) matches.push('gstin');
    return matches;
  }

  async existingDuplicateKeys(
    actor: Actor | undefined,
    inputs: readonly Pick<CustomerDraft, 'mobile' | 'gstin'>[],
  ) {
    requirePartner(actor);
    const mobiles = [...new Set(inputs.map(({ mobile }) => normalizedMobile(mobile)))];
    const gstins = [...new Set(inputs.map(({ gstin }) => normalizedGstin(gstin)).filter(Boolean))];
    const rows = await CustomerModel.find(
      scopeToActor(
        {
          $or: [
            ...(mobiles.length ? [{ mobile: { $in: mobiles } }] : []),
            ...(gstins.length ? [{ gstin: { $in: gstins } }] : []),
          ],
        },
        actor,
      ),
    )
      .select('mobile gstin')
      .lean()
      .exec();
    return {
      mobiles: new Set(rows.map((row) => row.mobile)),
      gstins: new Set(rows.map((row) => row.gstin).filter(Boolean)),
    };
  }

  async createMany(actor: Actor | undefined, inputs: readonly CustomerDraft[]) {
    requirePartner(actor);
    if (!inputs.length) return 0;
    const rows: Customer[] = inputs.map((input) => {
      const gstin = normalizedGstin(input.gstin);
      return {
        partnerId: new Types.ObjectId(actor.partnerId),
        name: input.name.trim(),
        mobile: normalizedMobile(input.mobile),
        ...(input.email ? { email: input.email.trim().toLowerCase() } : {}),
        ...(input.businessName ? { businessName: input.businessName.trim() } : {}),
        ...(input.billingAddress ? { billingAddress: input.billingAddress.trim() } : {}),
        ...(input.billingState ? { billingState: input.billingState.trim() } : {}),
        ...(gstin ? { gstin } : {}),
        ...(input.businesses ? { businesses: input.businesses.map(normalizeBusiness) } : {}),
        ...(input.notes ? { notes: input.notes.trim() } : {}),
        status: 'active',
      };
    });
    const inserted = await CustomerModel.insertMany(rows, { ordered: true });
    return inserted.length;
  }

  async importBatch(
    actor: Actor | undefined,
    csvHash: string,
    inputs: readonly CustomerDraft[],
    issueCount: number,
  ) {
    requirePartner(actor);
    const partnerId = new Types.ObjectId(actor.partnerId);
    const session = await CustomerModel.db.startSession();
    let result: { importedCount: number; replayed: boolean } | undefined;
    try {
      await session.withTransaction(async () => {
        const existing = await CustomerImportModel.findOne({ partnerId, csvHash })
          .session(session)
          .lean()
          .exec();
        if (existing) {
          result = { importedCount: existing.importedCount, replayed: true };
          return;
        }
        const importedCount = await this.createManyInSession(actor, inputs, session);
        await CustomerImportModel.create([{ partnerId, csvHash, importedCount, issueCount }], {
          session,
        });
        result = { importedCount, replayed: false };
      });
    } catch (error) {
      if (!(error && typeof error === 'object' && 'code' in error && error.code === 11000))
        throw error;
      const existing = await CustomerImportModel.findOne({ partnerId, csvHash }).lean().exec();
      if (!existing) throw error;
      result = { importedCount: existing.importedCount, replayed: true };
    } finally {
      await session.endSession();
    }
    if (!result) throw new Error('CUSTOMER_IMPORT_RESULT_MISSING');
    return result;
  }

  private async createManyInSession(
    actor: Actor,
    inputs: readonly CustomerDraft[],
    session: import('mongoose').ClientSession,
  ) {
    if (!inputs.length) return 0;
    const rows: Customer[] = inputs.map((input) => {
      const gstin = normalizedGstin(input.gstin);
      return {
        partnerId: new Types.ObjectId(actor.partnerId),
        name: input.name.trim(),
        mobile: normalizedMobile(input.mobile),
        ...(input.email ? { email: input.email.trim().toLowerCase() } : {}),
        ...(input.businessName ? { businessName: input.businessName.trim() } : {}),
        ...(input.billingAddress ? { billingAddress: input.billingAddress.trim() } : {}),
        ...(input.billingState ? { billingState: input.billingState.trim() } : {}),
        ...(gstin ? { gstin } : {}),
        ...(input.businesses ? { businesses: input.businesses.map(normalizeBusiness) } : {}),
        ...(input.notes ? { notes: input.notes.trim() } : {}),
        status: 'active',
      };
    });
    return (await CustomerModel.insertMany(rows, { ordered: true, session })).length;
  }

  async create(actor: Actor | undefined, input: CustomerDraft, id = new Types.ObjectId()) {
    requirePartner(actor);
    const normalizedGstinValue = normalizedGstin(input.gstin);
    const rowData: Customer & { _id: Types.ObjectId } = {
      _id: id,
      partnerId: new Types.ObjectId(actor.partnerId),
      name: input.name.trim(),
      mobile: normalizedMobile(input.mobile),
      ...(input.email ? { email: input.email.trim().toLowerCase() } : {}),
      ...(input.businessName ? { businessName: input.businessName.trim() } : {}),
      ...(input.billingAddress ? { billingAddress: input.billingAddress.trim() } : {}),
      ...(input.billingState ? { billingState: input.billingState.trim() } : {}),
      ...(normalizedGstinValue ? { gstin: normalizedGstinValue } : {}),
      ...(input.businesses ? { businesses: input.businesses.map(normalizeBusiness) } : {}),
      ...(input.pan
        ? { panEnc: encryptField(input.pan.trim().toUpperCase(), this.encryptionKey) }
        : {}),
      ...(input.notes ? { notes: input.notes.trim() } : {}),
      status: input.status ?? 'active',
    };
    const [row] = await CustomerModel.create([rowData]);
    return dto(row!.toObject());
  }

  async update(actor: Actor | undefined, id: string, input: Partial<CustomerDraft>) {
    requirePartner(actor);
    const update: Record<string, unknown> = {};
    if (input.name !== undefined) update.name = input.name.trim();
    if (input.mobile !== undefined) update.mobile = normalizedMobile(input.mobile);
    if (input.email !== undefined) update.email = input.email.trim().toLowerCase();
    if (input.businessName !== undefined) update.businessName = input.businessName.trim();
    if (input.billingAddress !== undefined) update.billingAddress = input.billingAddress.trim();
    if (input.billingState !== undefined) update.billingState = input.billingState.trim();
    if (input.gstin !== undefined) update.gstin = normalizedGstin(input.gstin) ?? null;
    if (input.businesses !== undefined) update.businesses = input.businesses.map(normalizeBusiness);
    if (input.pan !== undefined)
      update.panEnc = input.pan
        ? encryptField(input.pan.trim().toUpperCase(), this.encryptionKey)
        : null;
    if (input.notes !== undefined) update.notes = input.notes.trim();
    if (input.status !== undefined) update.status = input.status;
    const row = await CustomerModel.findOneAndUpdate(
      scopeToActor({ _id: new Types.ObjectId(id) }, actor),
      { $set: update },
      { returnDocument: 'after', runValidators: true },
    )
      .select('+panEnc')
      .lean()
      .exec();
    return row ? dto(row) : null;
  }
}

function normalizeBusiness(business: NonNullable<CustomerDraft['businesses']>[number]) {
  return {
    name: business.name.trim(),
    ...(business.gstin?.trim() ? { gstin: business.gstin.trim().toUpperCase() } : {}),
    ...(business.billingAddress?.trim() ? { billingAddress: business.billingAddress.trim() } : {}),
    ...(business.billingState?.trim() ? { billingState: business.billingState.trim() } : {}),
  };
}
