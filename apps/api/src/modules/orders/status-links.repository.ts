import mongoose, { Types } from 'mongoose';
import { scopeToActor, type Actor } from '../identity/actor.js';
import { OrderEventModel, OrderModel } from './models.js';
import { CustomerStatusLinkModel } from './status-links.models.js';
import {
  createCustomerStatusToken,
  hashCustomerStatusToken,
  safePublicEvent,
} from './status-links.logic.js';
import type { OrderFileSigner } from './processing.repository.js';

type Approval = Readonly<{ approvedBy?: unknown; approvedAt?: unknown }>;
type StatusOrder = Readonly<{
  _id: Types.ObjectId;
  partnerId: Types.ObjectId;
  serviceId: Types.ObjectId;
  termsVersion?: string;
}>;

function approvalIsValid(value: Approval | null): boolean {
  return Boolean(
    value?.approvedBy &&
    Types.ObjectId.isValid(String(value.approvedBy)) &&
    value.approvedAt instanceof Date &&
    Number.isFinite(value.approvedAt.getTime()),
  );
}

function unavailable() {
  return { kind: 'unavailable' as const };
}

export type StatusLinkMutationResult =
  | Readonly<{
      kind: 'generated';
      token: string;
      expiresAt: Date;
      generation: number;
      sharedOutputCount: number;
    }>
  | Readonly<{ kind: 'closed' | 'not_found' | 'invalid_documents' }>;

export type CustomerStatusResult =
  | Readonly<{
      kind: 'available';
      order: Readonly<{ reference: string; status: string }>;
      timeline: readonly Readonly<{ event: string; occurredAt: string }>[];
      outputs: readonly Readonly<{
        id: string;
        type: string;
        contentType: string;
        size: number;
      }>[];
    }>
  | Readonly<{ kind: 'unavailable' }>;

export type StatusDocumentResult =
  Readonly<{ kind: 'ready'; url: string }> | CustomerStatusUnavailable;
type CustomerStatusUnavailable = Readonly<{ kind: 'unavailable' }>;

export class MongooseCustomerStatusLinksRepository {
  constructor(
    private readonly enabled = false,
    private readonly ttlSeconds = 86_400,
    private readonly files: OrderFileSigner & { signGet(key: string): Promise<string> } = {
      signPut: async () => {
        throw new Error('PRIVATE_FILE_SIGNER_NOT_CONFIGURED');
      },
      objectExists: async () => false,
      signGet: async () => {
        throw new Error('PRIVATE_FILE_SIGNER_NOT_CONFIGURED');
      },
    },
  ) {}

  async management(actor: Actor, orderId: string, now = new Date()) {
    const order = await this.partnerOrder(actor, orderId);
    if (!order) return { kind: 'not_found' as const };
    if (!(await this.gateOpen(order))) return { kind: 'closed' as const };
    const link = await CustomerStatusLinkModel.findOne({
      orderId: order._id,
      partnerId: order.partnerId,
    })
      .select('expiresAt revokedAt generation sharedOutputDocumentIds')
      .lean()
      .exec();
    if (!link || link.revokedAt || link.expiresAt <= now) {
      return { kind: 'available' as const, link: null };
    }
    return {
      kind: 'available' as const,
      link: {
        expiresAt: link.expiresAt.toISOString(),
        generation: link.generation,
        sharedOutputDocumentIds: link.sharedOutputDocumentIds.map(String),
      },
    };
  }

  async generate(
    actor: Actor,
    orderId: string,
    sharedOutputDocumentIds: readonly string[],
    now = new Date(),
  ): Promise<StatusLinkMutationResult> {
    if (!this.enabled) return { kind: 'closed' };
    if (actor.kind !== 'partner' || !Types.ObjectId.isValid(actor.userId))
      throw new TypeError('PARTNER_ACTOR_REQUIRED');
    if (!Types.ObjectId.isValid(orderId)) return { kind: 'not_found' };
    if (
      sharedOutputDocumentIds.some((id) => !Types.ObjectId.isValid(id)) ||
      new Set(sharedOutputDocumentIds).size !== sharedOutputDocumentIds.length
    )
      return { kind: 'invalid_documents' };

    const token = createCustomerStatusToken();
    const tokenHash = hashCustomerStatusToken(token);
    const session = await mongoose.startSession();
    let result: StatusLinkMutationResult = { kind: 'not_found' };
    try {
      await session.withTransaction(async () => {
        const order = await this.partnerOrder(actor, orderId, session, true);
        if (!order) {
          result = { kind: 'not_found' };
          return;
        }
        if (!(await this.gateOpen(order, session))) {
          result = { kind: 'closed' };
          return;
        }
        const outputs =
          (
            order as typeof order & {
              documents?: Array<{
                _id: Types.ObjectId;
                purpose?: string;
                status: string;
              }>;
            }
          ).documents ?? [];
        const allowed = new Set(
          outputs
            .filter((document) => document.purpose === 'output' && document.status === 'uploaded')
            .map((document) => String(document._id)),
        );
        if (sharedOutputDocumentIds.some((id) => !allowed.has(id))) {
          result = { kind: 'invalid_documents' };
          return;
        }
        const link = await CustomerStatusLinkModel.findOneAndUpdate(
          { orderId: order._id },
          {
            $set: {
              orderId: order._id,
              partnerId: order.partnerId,
              tokenHash,
              sharedOutputDocumentIds: sharedOutputDocumentIds.map((id) => new Types.ObjectId(id)),
              createdBy: new Types.ObjectId(actor.userId),
              expiresAt: new Date(now.getTime() + this.ttlSeconds * 1000),
            },
            $unset: { revokedAt: 1 },
            $inc: { generation: 1 },
          },
          { upsert: true, new: true, session, setDefaultsOnInsert: true },
        )
          .select('generation expiresAt')
          .lean()
          .exec();
        if (!link) throw new Error('STATUS_LINK_WRITE_FAILED');
        result = {
          kind: 'generated',
          token,
          expiresAt: link.expiresAt,
          generation: link.generation,
          sharedOutputCount: sharedOutputDocumentIds.length,
        };
      });
      return result;
    } finally {
      await session.endSession();
    }
  }

  async revoke(actor: Actor, orderId: string, now = new Date()) {
    if (!this.enabled) return { kind: 'closed' as const };
    if (actor.kind !== 'partner' || !Types.ObjectId.isValid(actor.userId))
      throw new TypeError('PARTNER_ACTOR_REQUIRED');
    if (!Types.ObjectId.isValid(orderId)) return { kind: 'not_found' as const };
    const order = await this.partnerOrder(actor, orderId);
    if (!order) return { kind: 'not_found' as const };
    if (!(await this.gateOpen(order))) return { kind: 'closed' as const };
    const updated = await CustomerStatusLinkModel.updateOne(
      { orderId: order._id, partnerId: order.partnerId, revokedAt: { $exists: false } },
      { $set: { revokedAt: now } },
    ).exec();
    return updated.modifiedCount ? { kind: 'revoked' as const } : { kind: 'not_found' as const };
  }

  async view(token: string, now = new Date()): Promise<CustomerStatusResult> {
    if (!this.enabled) return unavailable();
    const link = await this.activeLink(token, now);
    if (!link) return unavailable();
    const order = await OrderModel.findOne({
      _id: link.orderId,
      partnerId: link.partnerId,
      status: { $ne: 'draft' },
    })
      .select(
        'number status partnerId serviceId termsVersion documents._id documents.purpose documents.documentType documents.contentType documents.size documents.status +documents.fileKey',
      )
      .lean()
      .exec();
    if (!order || !(await this.gateOpen(order))) return unavailable();
    const allowlist = new Set(link.sharedOutputDocumentIds.map(String));
    const outputs = (order.documents ?? []).filter(
      (document) =>
        allowlist.has(String(document._id)) &&
        document.purpose === 'output' &&
        document.status === 'uploaded',
    );
    const events = await OrderEventModel.find({ orderId: order._id, partnerId: order.partnerId })
      .select('eventType toStatus createdAt')
      .sort({ createdAt: 1, _id: 1 })
      .lean()
      .exec();
    return {
      kind: 'available',
      order: { reference: order.number, status: order.status },
      timeline: events.map((event) => ({
        event: safePublicEvent(event.eventType, event.toStatus),
        occurredAt: (event as typeof event & { createdAt: Date }).createdAt.toISOString(),
      })),
      outputs: outputs.map((document) => ({
        id: String(document._id),
        type: document.documentType,
        contentType: document.contentType,
        size: document.size,
      })),
    };
  }

  async documentUrl(
    token: string,
    documentId: string,
    now = new Date(),
  ): Promise<StatusDocumentResult> {
    if (!this.enabled || !Types.ObjectId.isValid(documentId)) return unavailable();
    const link = await this.activeLink(token, now);
    if (!link || !link.sharedOutputDocumentIds.some((id) => String(id) === documentId))
      return unavailable();
    const order = await OrderModel.findOne({
      _id: link.orderId,
      partnerId: link.partnerId,
      status: { $ne: 'draft' },
      documents: {
        $elemMatch: {
          _id: new Types.ObjectId(documentId),
          purpose: 'output',
          status: 'uploaded',
        },
      },
    })
      .select('serviceId termsVersion documents._id documents.fileKey')
      .lean()
      .exec();
    if (!order || !(await this.gateOpen(order))) return unavailable();
    const document = order.documents?.find((item) => String(item._id) === documentId);
    if (
      !document?.fileKey ||
      !document.fileKey.startsWith(`order-records/${String(link.orderId)}/`) ||
      !(await this.files.objectExists(document.fileKey))
    )
      return unavailable();
    return { kind: 'ready', url: await this.files.signGet(document.fileKey) };
  }

  private async activeLink(token: string, now: Date) {
    if (!/^[A-Za-z0-9_-]{43}$/u.test(token)) return null;
    return CustomerStatusLinkModel.findOne({
      tokenHash: hashCustomerStatusToken(token),
      revokedAt: { $exists: false },
      expiresAt: { $gt: now },
    })
      .select('orderId partnerId sharedOutputDocumentIds expiresAt')
      .lean()
      .exec();
  }

  private async partnerOrder(
    actor: Actor,
    orderId: string,
    session?: mongoose.ClientSession,
    includeOutputs = false,
  ) {
    if (actor.kind !== 'partner' || !Types.ObjectId.isValid(actor.userId))
      throw new TypeError('PARTNER_ACTOR_REQUIRED');
    if (!Types.ObjectId.isValid(orderId)) return null;
    const filter = scopeToActor(
      { _id: new Types.ObjectId(orderId), status: { $ne: 'draft' } } as Record<string, unknown>,
      actor,
    );
    let query = OrderModel.findOne(filter as never).select('partnerId serviceId termsVersion');
    if (includeOutputs) query = query.select('documents._id documents.purpose documents.status');
    if (session) query = query.session(session);
    return (await query.lean().exec()) as (StatusOrder & Record<string, unknown>) | null;
  }

  private async gateOpen(
    order: Pick<StatusOrder, 'serviceId' | 'termsVersion'>,
    session?: mongoose.ClientSession,
  ) {
    if (!this.enabled || !mongoose.connection.db || !order.termsVersion) return false;
    const options = session ? { session } : {};
    const db = mongoose.connection.db;
    const [terms, assignments, operations] = await Promise.all([
      db.collection('settings').findOne({ key: 'oa03_service_terms', approved: true }, options),
      db.collection('settings').findOne({ key: 'oa06_order_assignments', approved: true }, options),
      db.collection('settings').findOne({ key: 'oa08_order_operations', approved: true }, options),
    ]);
    if (
      !approvalIsValid(terms as Approval | null) ||
      !approvalIsValid(assignments as Approval | null) ||
      !approvalIsValid(operations as Approval | null)
    )
      return false;
    const service = (
      terms?.services as Record<string, { eligible?: boolean; termsVersion?: string }> | undefined
    )?.[String(order.serviceId)];
    return service?.eligible === true && service.termsVersion === order.termsVersion;
  }
}
