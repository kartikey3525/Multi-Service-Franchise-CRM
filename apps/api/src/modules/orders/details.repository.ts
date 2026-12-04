import mongoose, { Types } from 'mongoose';
import { scopeToActor, type Actor } from '../identity/actor.js';
import { OrderEventModel, OrderModel } from './models.js';
import type { OrderFileSigner } from './processing.repository.js';

type OwnerEnvelope = Readonly<{ approvedBy?: unknown; approvedAt?: unknown }>;

function approved(envelope: OwnerEnvelope | null) {
  return Boolean(
    envelope?.approvedBy &&
    Types.ObjectId.isValid(String(envelope.approvedBy)) &&
    envelope.approvedAt instanceof Date &&
    Number.isFinite(envelope.approvedAt.getTime()),
  );
}

export type OrderDetailResult =
  | Readonly<{
      kind: 'found';
      order: Record<string, unknown>;
      timeline: readonly Record<string, unknown>[];
    }>
  | Readonly<{ kind: 'not_found' }>;

export type PartnerOrderListResult = Readonly<{
  items: readonly Readonly<{
    id: string;
    number: string;
    status: string;
    submittedAt: string | null;
  }>[];
}>;

export type OrderDocumentUrlResult =
  Readonly<{ kind: 'ready'; url: string }> | Readonly<{ kind: 'closed' | 'not_found' }>;

export class MongooseOrderDetailsRepository {
  constructor(
    private readonly files: OrderFileSigner & { signGet(key: string): Promise<string> },
    private readonly privateFilesEnabled = false,
  ) {}

  async partnerList(actor: Actor): Promise<PartnerOrderListResult> {
    if (actor.kind !== 'partner') throw new TypeError('PARTNER_ACTOR_REQUIRED');
    const items = await OrderModel.find(scopeToActor({}, actor))
      .select('number status submittedAt')
      .sort({ createdAt: -1, _id: -1 })
      .limit(100)
      .lean()
      .exec();
    return {
      items: items.map((item) => ({
        id: String(item._id),
        number: item.number,
        status: item.status,
        submittedAt: item.submittedAt?.toISOString() ?? null,
      })),
    };
  }

  async detail(actor: Actor, orderId: string): Promise<OrderDetailResult> {
    if (!Types.ObjectId.isValid(orderId)) return { kind: 'not_found' };
    const order = await OrderModel.findOne(
      scopeToActor({ _id: new Types.ObjectId(orderId) }, actor),
    )
      .select(
        'number partnerId customerId serviceId termsVersion status pricePaise gstPaise customerFeePaise submittedAt completedAt assignedTo slaDueAt slaPausedTotalSubmittedSec recurrenceSourceOrderId documents._id documents.purpose documents.documentType documents.contentType documents.size documents.status queries',
      )
      .lean()
      .exec();
    if (!order) return { kind: 'not_found' };
    const uploadsApproved = await this.processingGateOpen(
      String(order.serviceId),
      order.termsVersion,
    );
    const openQuery = order.queries?.some((query) => !query.answeredAt) ?? false;
    const uploadPurpose =
      uploadsApproved && actor.kind === 'partner' && order.status === 'query' && openQuery
        ? 'query_answer'
        : uploadsApproved &&
            actor.kind === 'admin' &&
            order.status === 'in_process' &&
            String(order.assignedTo ?? '') === actor.userId
          ? 'output'
          : null;

    const events = await OrderEventModel.find(
      scopeToActor({ orderId: order._id, partnerId: order.partnerId }, actor),
    )
      .select('actorKind eventType fromStatus toStatus createdAt')
      .sort({ createdAt: 1, _id: 1 })
      .lean()
      .exec();
    const recurrenceSource = order.recurrenceSourceOrderId
      ? await OrderModel.findOne(
          scopeToActor({ _id: order.recurrenceSourceOrderId, partnerId: order.partnerId }, actor),
        )
          .select('_id number status')
          .lean()
          .exec()
      : null;

    return {
      kind: 'found',
      order: {
        id: String(order._id),
        number: order.number,
        status: order.status,
        recurrenceSourceOrder: recurrenceSource
          ? { id: String(recurrenceSource._id), number: recurrenceSource.number }
          : null,
        uploadPurpose,
        partnerRef: String(order.partnerId).slice(-8),
        customerRef: String(order.customerId).slice(-8),
        serviceRef: String(order.serviceId).slice(-8),
        pricePaise: order.pricePaise,
        gstPaise: order.gstPaise,
        customerFeePaise: order.customerFeePaise,
        submittedAt: order.submittedAt?.toISOString() ?? null,
        completedAt: order.completedAt?.toISOString() ?? null,
        ...(actor.kind === 'admin' && order.assignedTo
          ? { assignedTo: String(order.assignedTo) }
          : {}),
        slaDueAt: order.slaDueAt?.toISOString() ?? null,
        slaPausedTotalSubmittedSec: order.slaPausedTotalSubmittedSec,
        documents: (order.documents ?? []).map((document) => ({
          id: String(document._id),
          purpose: document.purpose ?? 'input',
          documentType: document.documentType,
          contentType: document.contentType,
          size: document.size,
          status: document.status,
        })),
        queries: (order.queries ?? []).map((query) => ({
          id: String(query._id),
          reason: query.reason,
          dueAt: query.dueAt.toISOString(),
          openedAt: query.openedAt.toISOString(),
          answeredAt: query.answeredAt?.toISOString() ?? null,
          answer: query.answer ?? null,
          documentIds: (query.documentIds ?? []).map(String),
        })),
      },
      timeline: events.map((event) => ({
        id: String(event._id),
        actorKind: event.actorKind,
        eventType: event.eventType,
        fromStatus: event.fromStatus ?? null,
        toStatus: event.toStatus ?? null,
        occurredAt: (event as typeof event & { createdAt: Date }).createdAt.toISOString(),
      })),
    };
  }

  async documentUrl(
    actor: Actor,
    orderId: string,
    documentId: string,
  ): Promise<OrderDocumentUrlResult> {
    if (!this.privateFilesEnabled) return { kind: 'closed' };
    if (!Types.ObjectId.isValid(orderId) || !Types.ObjectId.isValid(documentId))
      return { kind: 'not_found' };
    const actorScoped = scopeToActor(
      {
        _id: new Types.ObjectId(orderId),
        'documents._id': new Types.ObjectId(documentId),
      },
      actor,
    );
    // Native collection reads do not cast the Actor's string scope the way a Mongoose query does.
    const mongoFilter =
      actor.kind === 'partner'
        ? {
            $and: [
              (actorScoped as { $and: [Record<string, unknown>, { partnerId: string }] }).$and[0],
              { partnerId: new Types.ObjectId(actor.partnerId!) },
            ],
          }
        : actorScoped;
    const order = (await OrderModel.collection.findOne(mongoFilter, {
      projection: {
        serviceId: 1,
        termsVersion: 1,
        'documents.$': 1,
      },
    })) as unknown as {
      serviceId: Types.ObjectId;
      termsVersion?: string;
      documents?: Array<{ _id: Types.ObjectId; status: string; fileKey?: string }>;
    } | null;
    if (!order) return { kind: 'not_found' };
    if (!(await this.processingGateOpen(String(order.serviceId), order.termsVersion)))
      return { kind: 'closed' };
    const document = order.documents?.[0];
    if (
      !document ||
      document.status !== 'uploaded' ||
      !document.fileKey ||
      (!document.fileKey.startsWith('order-drafts/') &&
        !document.fileKey.startsWith(`order-records/${orderId}/`)) ||
      !(await this.files.objectExists(document.fileKey))
    )
      return { kind: 'not_found' };
    return { kind: 'ready', url: await this.files.signGet(document.fileKey) };
  }

  private async processingGateOpen(serviceId: string, termsVersion?: string) {
    if (!this.privateFilesEnabled || !mongoose.connection.db) return false;
    const db = mongoose.connection.db;
    const operations = await db
      .collection('settings')
      .findOne({ key: 'oa08_order_operations', approved: true });
    const assignments = await db
      .collection('settings')
      .findOne({ key: 'oa06_order_assignments', approved: true });
    const terms = await db
      .collection('settings')
      .findOne({ key: 'oa03_service_terms', approved: true });
    if (!operations || !assignments || !terms) return false;
    if (
      !approved(operations as unknown as OwnerEnvelope) ||
      !approved(assignments as unknown as OwnerEnvelope) ||
      !approved(terms as unknown as OwnerEnvelope)
    )
      return false;
    const service = (
      terms.services as Record<string, { eligible?: boolean; termsVersion?: string }> | undefined
    )?.[serviceId];
    return Boolean(service?.eligible && termsVersion && service.termsVersion === termsVersion);
  }
}
