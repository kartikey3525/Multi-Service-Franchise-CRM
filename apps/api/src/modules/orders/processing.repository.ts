import { randomUUID } from 'node:crypto';
import mongoose, { Types } from 'mongoose';
import { scopeToActor, type Actor } from '../identity/actor.js';
import { OrderEventModel, OrderModel } from './models.js';
import { CustomerModel } from './models.js';
import { ServiceModel } from '../catalogue/models.js';
import { InvoiceModel } from '../billing/models.js';
import { InvoiceService } from '../billing/invoice.service.js';
import { MongooseInvoiceRepository } from '../billing/invoice.repository.js';
import { calculateInvoiceLines } from '../billing/invoice.service.js';
import { MongooseOrderNotificationRepository } from '../notifications/order-notifications.js';
import { WalletModel } from '../wallet/models.js';
import { MongooseLedgerRepository } from '../wallet/ledger.repository.js';
import { MongooseCommissionEngineRepository } from '../commissions/engine.repository.js';
import {
  MongooseFinanceAssignmentGate,
  type FinanceAssignmentGate,
} from '../wallet/topup-review.service.js';
import {
  closeOrderQuery,
  hasUploadedOutputDocument,
  openOrderQuery,
  type OrderQueryState,
  type SlaOrderState,
} from './queue.logic.js';

export type OrderFileSigner = Readonly<{
  signPut(key: string, contentType: string, size: number): Promise<string>;
  objectExists(key: string): Promise<boolean>;
}>;

export type ProcessingAction =
  | Readonly<{ kind: 'start' }>
  | Readonly<{ kind: 'query'; reason: string; dueAt: Date }>
  | Readonly<{ kind: 'answer'; queryId: string; answer: string; documentIds: string[] }>
  | Readonly<{ kind: 'complete'; documentIds: string[] }>
  | Readonly<{ kind: 'reject'; reason: string }>
  | Readonly<{ kind: 'cancel'; reason: string }>;

export type ProcessingResult = Readonly<{
  kind: 'updated' | 'replay' | 'closed' | 'not_found' | 'conflict' | 'invalid';
  code?: string;
  order?: Readonly<{ id: string; number: string; status: string }>;
}>;

function isObjectId(value: string) {
  return Types.ObjectId.isValid(value);
}

function actionEvent(kind: ProcessingAction['kind']) {
  return `order_${kind === 'answer' ? 'query_answered' : kind === 'query' ? 'query_raised' : kind}`;
}

function safeOrder(order: { _id: unknown; number: string; status: string }) {
  return { id: String(order._id), number: order.number, status: order.status };
}

function isApprovalEnvelope(value: { approvedBy?: unknown; approvedAt?: unknown } | null): boolean {
  return Boolean(
    value?.approvedBy &&
    Types.ObjectId.isValid(String(value.approvedBy)) &&
    value.approvedAt instanceof Date &&
    Number.isFinite(value.approvedAt.getTime()),
  );
}

export class MongooseOrderProcessingRepository {
  constructor(
    private readonly enabled = false,
    private readonly ledger = new MongooseLedgerRepository(),
    private readonly files: OrderFileSigner = {
      signPut: async () => {
        throw new Error('PRIVATE_FILE_SIGNER_NOT_CONFIGURED');
      },
      objectExists: async () => false,
    },
    private readonly failBeforeCommit: () => void = () => undefined,
    private readonly invoices = new InvoiceService(),
    private readonly invoicesEnabled = false,
    private readonly refundsEnabled = false,
    private readonly financeAssignment: FinanceAssignmentGate = new MongooseFinanceAssignmentGate(),
    private readonly notifications = new MongooseOrderNotificationRepository(),
    private readonly commissions = new MongooseCommissionEngineRepository(false),
  ) {}

  private async operationGateOpen(
    serviceId: string,
    termsVersion: string | undefined,
    session?: mongoose.ClientSession,
  ) {
    if (!this.enabled) return false;
    const db = mongoose.connection.db;
    if (!db) return false;
    const options = session ? { session } : {};
    const operations = await db
      .collection('settings')
      .findOne({ key: 'oa08_order_operations', approved: true }, options);
    const serviceTerms = await db
      .collection('settings')
      .findOne({ key: 'oa03_service_terms', approved: true }, options);
    const assignment = await db
      .collection('settings')
      .findOne({ key: 'oa06_order_assignments', approved: true }, options);
    const approvedEnvelope = (value: typeof operations) =>
      Boolean(
        value?.approvedBy &&
        Types.ObjectId.isValid(String(value.approvedBy)) &&
        value.approvedAt instanceof Date &&
        Number.isFinite(value.approvedAt.getTime()),
      );
    if (
      !approvedEnvelope(operations) ||
      !approvedEnvelope(serviceTerms) ||
      !approvedEnvelope(assignment)
    )
      return false;
    const terms = (
      serviceTerms?.services as
        Record<string, { eligible?: boolean; termsVersion?: string }> | undefined
    )?.[serviceId];
    return Boolean(terms?.eligible && (!termsVersion || terms.termsVersion === termsVersion));
  }

  async transition(
    actor: Actor,
    orderId: string,
    action: ProcessingAction,
  ): Promise<ProcessingResult> {
    if (!isObjectId(orderId) || !isObjectId(actor.userId))
      return { kind: 'invalid', code: 'INVALID_ORDER_ACTION' };
    if (
      (['start', 'query', 'complete', 'reject'].includes(action.kind) && actor.kind !== 'admin') ||
      (['answer', 'cancel'].includes(action.kind) && actor.kind !== 'partner')
    )
      return { kind: 'invalid', code: 'ACTOR_NOT_ELIGIBLE' };

    const session = await mongoose.startSession();
    let result: ProcessingResult = { kind: 'not_found', code: 'ORDER_NOT_FOUND' };
    try {
      await session.withTransaction(async () => {
        const order = await OrderModel.findOne(
          scopeToActor({ _id: new Types.ObjectId(orderId) }, actor),
        )
          .select('+documents.fileKey')
          .session(session)
          .lean()
          .exec();
        if (!order) return;
        if (!(await this.operationGateOpen(String(order.serviceId), order.termsVersion, session))) {
          result = { kind: 'closed', code: 'ORDER_PROCESSING_CLOSED' };
          return;
        }
        const current = order.status;
        if (
          (action.kind === 'complete' && current === 'completed') ||
          (action.kind === 'reject' && current === 'rejected') ||
          (action.kind === 'cancel' && current === 'cancelled')
        ) {
          result = { kind: 'replay', order: safeOrder(order) };
          return;
        }
        const orderIdValue = new Types.ObjectId(orderId);
        const partnerId = order.partnerId;
        const at = new Date();
        let next = current;
        const set: Record<string, unknown> = {};
        let details: Record<string, unknown> = {};
        let orderStateWritten = false;
        let ledgerInput:
          | {
              type: 'hold_release' | 'order_debit';
              amountPaise: number;
              heldDeltaPaise: number;
              memo: string;
            }
          | undefined;

        if (action.kind === 'start') {
          if (current !== 'assigned' || String(order.assignedTo) !== actor.userId) {
            result = { kind: 'conflict', code: 'ORDER_NOT_ASSIGNABLE_TO_ACTOR' };
            return;
          }
          next = 'in_process';
        } else if (action.kind === 'query') {
          if (
            !['assigned', 'in_process'].includes(current) ||
            String(order.assignedTo) !== actor.userId ||
            !action.reason.trim() ||
            action.reason.trim().length > 2_000 ||
            !Number.isFinite(action.dueAt.getTime()) ||
            action.dueAt <= at
          ) {
            result = { kind: 'invalid', code: 'INVALID_ORDER_QUERY' };
            return;
          }
          const updated = openOrderQuery(order, at, action.reason, actor.userId, action.dueAt);
          next = 'query';
          set.queries = updated.queries;
          details = { queryCount: updated.queries.length };
        } else if (action.kind === 'answer') {
          if (current !== 'query' || !isObjectId(action.queryId) || !action.answer.trim()) {
            result = { kind: 'conflict', code: 'ORDER_QUERY_NOT_OPEN' };
            return;
          }
          const qIndex = (order.queries ?? []).findIndex(
            (query) => String(query._id) === action.queryId && !query.answeredAt,
          );
          if (qIndex < 0) {
            result = { kind: 'conflict', code: 'ORDER_QUERY_NOT_OPEN' };
            return;
          }
          if (
            action.documentIds.some((id) => !isObjectId(id)) ||
            action.documentIds.some(
              (id) =>
                !order.documents.some(
                  (document) =>
                    String(document._id) === id &&
                    document.purpose === 'query_answer' &&
                    document.status === 'uploaded',
                ),
            )
          ) {
            result = { kind: 'invalid', code: 'QUERY_DOCUMENT_NOT_AVAILABLE' };
            return;
          }
          const updated = closeOrderQuery(
            { ...order, queries: [...(order.queries ?? [])] } as unknown as SlaOrderState & {
              queries: OrderQueryState[];
            },
            at,
            action.answer,
          );
          next = 'in_process';
          set.queries = updated.queries.map((query, index) =>
            index === qIndex
              ? { ...query, documentIds: action.documentIds.map((id) => new Types.ObjectId(id)) }
              : query,
          );
          set.slaDueAt = updated.slaDueAt;
          set.slaPausedTotalSubmittedSec = updated.slaPausedTotalSubmittedSec;
          details = { queryId: action.queryId, documentCount: action.documentIds.length };
        } else if (action.kind === 'complete') {
          if (current !== 'in_process' || String(order.assignedTo) !== actor.userId) {
            result = { kind: 'conflict', code: 'ORDER_NOT_COMPLETABLE' };
            return;
          }
          if (
            !hasUploadedOutputDocument(order.documents) ||
            action.documentIds.length < 1 ||
            action.documentIds.some((id) => !isObjectId(id)) ||
            action.documentIds.some(
              (id) =>
                !order.documents.some(
                  (document) =>
                    String(document._id) === id &&
                    document.purpose === 'output' &&
                    document.status === 'uploaded',
                ),
            )
          ) {
            result = { kind: 'invalid', code: 'ORDER_OUTPUT_DOCUMENT_REQUIRED' };
            return;
          }
          if (!this.invoicesEnabled) {
            throw new Error('ORDER_INVOICING_CLOSED');
          }
          const issuedInvoiceSettings = await this.invoices.getInvoiceCompanySettings(session);
          if (!issuedInvoiceSettings) {
            throw new Error('ORDER_INVOICING_CLOSED');
          }
          const approvedSettings = await mongoose.connection.db
            ?.collection('settings')
            .findOne({ key: 'oa03_service_terms', approved: true }, { session });
          const deliverables = (
            approvedSettings?.services as
              Record<string, { deliverables?: readonly string[] }> | undefined
          )?.[String(order.serviceId)]?.deliverables;
          const uploadedOutputTypes = new Set(
            action.documentIds
              .map((id) => order.documents.find((document) => String(document._id) === id))
              .filter(
                (document) => document?.purpose === 'output' && document.status === 'uploaded',
              )
              .map((document) => document!.documentType),
          );
          if (
            !deliverables?.length ||
            deliverables.some((deliverable) => !uploadedOutputTypes.has(deliverable))
          ) {
            result = { kind: 'invalid', code: 'ORDER_OUTPUT_DOCUMENT_REQUIRED' };
            return;
          }
          const locked = await OrderModel.findOneAndUpdate(
            scopeToActor({ _id: orderIdValue, status: current }, actor),
            { $set: { status: 'completed', completedAt: at } },
            { session, returnDocument: 'after', runValidators: true },
          )
            .lean()
            .exec();
          if (!locked) throw new Error('ORDER_WRITE_CONFLICT');
          orderStateWritten = true;
          const invoiceResult = await this.issueOrderInvoice(order, session, at);
          if (!invoiceResult) throw new Error('ORDER_INVOICE_DATA_REQUIRED');
          next = 'completed';
          set.completedAt = at;
          details = { outputDocumentCount: action.documentIds.length };
          const totalPaise = order.pricePaise + order.gstPaise + order.customerFeePaise;
          ledgerInput = {
            type: 'order_debit',
            amountPaise: -totalPaise,
            heldDeltaPaise: -totalPaise,
            memo: 'Completed order debit',
          };
        } else if (action.kind === 'reject') {
          if (
            !['submitted', 'assigned', 'in_process'].includes(current) ||
            !action.reason.trim() ||
            action.reason.trim().length > 2_000
          ) {
            result = { kind: 'conflict', code: 'ORDER_NOT_REJECTABLE' };
            return;
          }
          next = 'rejected';
          details = { reason: action.reason.trim() };
          const totalPaise = order.pricePaise + order.gstPaise + order.customerFeePaise;
          ledgerInput = {
            type: 'hold_release',
            amountPaise: 0,
            heldDeltaPaise: -totalPaise,
            memo: 'Rejected order hold release',
          };
        } else if (action.kind === 'cancel') {
          if (!['draft', 'submitted'].includes(current) || !action.reason.trim()) {
            result = { kind: 'conflict', code: 'ORDER_NOT_CANCELLABLE' };
            return;
          }
          next = 'cancelled';
          details = { reason: action.reason.trim() };
          if (current === 'submitted') {
            const totalPaise = order.pricePaise + order.gstPaise + order.customerFeePaise;
            ledgerInput = {
              type: 'hold_release',
              amountPaise: 0,
              heldDeltaPaise: -totalPaise,
              memo: 'Cancelled order hold release',
            };
          }
        }

        if (ledgerInput) {
          const wallet = await WalletModel.findOne(
            scopeToActor({ partnerId: order.partnerId }, actor),
          )
            .session(session)
            .lean()
            .exec();
          if (!wallet || !order.holdEntryId) {
            if (action.kind === 'complete') throw new Error('ORDER_HOLD_NOT_FOUND');
            result = { kind: 'conflict', code: 'ORDER_HOLD_NOT_FOUND' };
            return;
          }
          await this.ledger.post(
            actor,
            {
              walletId: String(wallet._id),
              ...ledgerInput,
              referenceType: 'order',
              referenceId: String(order._id),
              idempotencyKey: `order-${action.kind}:${order._id}`,
            },
            session,
          );
          if (action.kind === 'complete') {
            await this.commissions.creditForCompletedOrder(
              actor,
              order as typeof order & { _id: Types.ObjectId },
              session,
              at,
            );
          }
        }

        const updated = orderStateWritten
          ? await OrderModel.findOne(scopeToActor({ _id: orderIdValue }, actor))
              .session(session)
              .lean()
              .exec()
          : await OrderModel.findOneAndUpdate(
              scopeToActor({ _id: orderIdValue, status: current }, actor),
              { $set: { status: next, ...set } },
              { session, returnDocument: 'after', runValidators: true },
            )
              .lean()
              .exec();
        if (!updated) throw new Error('ORDER_WRITE_CONFLICT');
        const [orderEvent] = await OrderEventModel.create(
          [
            {
              orderId: orderIdValue,
              partnerId,
              actorId: new Types.ObjectId(actor.userId),
              actorKind: actor.kind,
              eventType: actionEvent(action.kind),
              fromStatus: current,
              toStatus: next,
              details,
            },
          ],
          { session },
        );
        await this.notifications.record(orderEvent!._id, session);
        this.failBeforeCommit();
        result = { kind: 'updated', order: safeOrder(updated) };
      });
      return result;
    } catch (error) {
      if ((error as { message?: string }).message === 'ORDER_WRITE_CONFLICT')
        return { kind: 'conflict', code: 'ORDER_STATE_CHANGED' };
      if ((error as { message?: string }).message === 'ORDER_INVOICING_CLOSED')
        return { kind: 'closed', code: 'ORDER_INVOICING_CLOSED' };
      if ((error as { message?: string }).message === 'COMMISSION_RULES_CLOSED')
        return { kind: 'closed', code: 'COMMISSION_RULES_CLOSED' };
      if ((error as { message?: string }).message === 'ORDER_INVOICE_DATA_REQUIRED')
        return { kind: 'invalid', code: 'ORDER_INVOICE_DATA_REQUIRED' };
      if ((error as { message?: string }).message === 'ORDER_HOLD_NOT_FOUND')
        return { kind: 'conflict', code: 'ORDER_HOLD_NOT_FOUND' };
      if ((error as { message?: string }).message === 'INSUFFICIENT_AVAILABLE_BALANCE')
        return { kind: 'conflict', code: 'ORDER_HOLD_INCONSISTENT' };
      throw error;
    } finally {
      await session.endSession();
    }
  }

  async refund(actor: Actor, orderId: string): Promise<ProcessingResult> {
    if (
      !this.refundsEnabled ||
      actor.kind !== 'admin' ||
      !isObjectId(orderId) ||
      !isObjectId(actor.userId)
    )
      return { kind: 'closed', code: 'ORDER_REFUNDS_CLOSED' };
    if (!(await this.financeAssignment.enabledFor(actor)))
      return { kind: 'closed', code: 'ORDER_REFUNDS_CLOSED' };
    const session = await mongoose.startSession();
    let result: ProcessingResult = { kind: 'not_found', code: 'ORDER_NOT_FOUND' };
    try {
      await session.withTransaction(async () => {
        const order = await OrderModel.findById(orderId).session(session).lean().exec();
        if (!order) return;
        if (order.status === 'refunded') {
          result = { kind: 'replay', order: safeOrder(order) };
          return;
        }
        if (order.status !== 'completed') {
          result = { kind: 'conflict', code: 'ORDER_NOT_REFUNDABLE' };
          return;
        }
        const termsEnvelope = await mongoose.connection.db
          ?.collection('settings')
          .findOne({ key: 'oa03_service_terms', approved: true }, { session });
        const settings = termsEnvelope as unknown as {
          approvedBy?: unknown;
          approvedAt?: unknown;
          services?: Record<string, { termsVersion?: string; completedOrderRefund?: string }>;
        } | null;
        const terms = settings?.services?.[String(order.serviceId)];
        if (
          !(await this.operationGateOpen(String(order.serviceId), order.termsVersion, session)) ||
          !isApprovalEnvelope(settings) ||
          terms?.completedOrderRefund !== 'full_order' ||
          terms.termsVersion !== order.termsVersion
        ) {
          result = { kind: 'closed', code: 'ORDER_REFUNDS_CLOSED' };
          return;
        }
        if (!(await this.invoices.getInvoiceCompanySettings(session))) {
          result = { kind: 'closed', code: 'ORDER_REFUNDS_CLOSED' };
          return;
        }
        const original = await InvoiceModel.findOne({
          kind: 'order',
          orderId: order._id,
          status: { $in: ['issued', 'paid'] },
          invoiceNumber: { $exists: true },
        })
          .session(session)
          .lean()
          .exec();
        if (!original) {
          result = { kind: 'conflict', code: 'ORDER_INVOICE_NOT_ISSUED' };
          return;
        }
        const totalPaise = order.pricePaise + order.gstPaise + order.customerFeePaise;
        if (original.totalPaise !== totalPaise || !order.holdEntryId) {
          result = { kind: 'conflict', code: 'ORDER_REFUND_TOTAL_MISMATCH' };
          return;
        }
        const partnerWallet = await WalletModel.findOne(
          scopeToActor({ partnerId: order.partnerId }, actor),
        )
          .session(session)
          .lean()
          .exec();
        if (!partnerWallet) {
          result = { kind: 'conflict', code: 'ORDER_WALLET_NOT_FOUND' };
          return;
        }
        const locked = await OrderModel.findOneAndUpdate(
          { _id: order._id, partnerId: order.partnerId, status: 'completed' },
          { $set: { status: 'refunded' } },
          { session, returnDocument: 'after', runValidators: true },
        )
          .lean()
          .exec();
        if (!locked) throw new Error('ORDER_WRITE_CONFLICT');
        const creditNoteDraft = await this.invoices.createCreditNoteDraft(
          String(original._id),
          session,
        );
        const creditNote = await this.invoices.issueDraft(
          String((creditNoteDraft as { _id: unknown })._id),
          new Date(),
          session,
        );
        await this.ledger.post(
          actor,
          {
            walletId: String(partnerWallet._id),
            type: 'refund',
            amountPaise: totalPaise,
            referenceType: 'order',
            referenceId: String(order._id),
            idempotencyKey: `order-refund:${order._id}`,
            memo: 'Completed order refund reversal',
          },
          session,
        );
        await this.commissions.reverseForRefund(actor, order._id, session);
        const [orderEvent] = await OrderEventModel.create(
          [
            {
              orderId: order._id,
              partnerId: order.partnerId,
              actorId: new Types.ObjectId(actor.userId),
              actorKind: 'admin',
              eventType: 'order_refunded',
              fromStatus: 'completed',
              toStatus: 'refunded',
              details: {
                creditNoteId: String(
                  (creditNote.invoice as typeof creditNote.invoice & { _id: Types.ObjectId })._id,
                ),
              },
            },
          ],
          { session },
        );
        await this.notifications.record(orderEvent!._id, session);
        this.failBeforeCommit();
        result = { kind: 'updated', order: safeOrder(locked) };
      });
      return result;
    } catch (error) {
      if ((error as { message?: string }).message === 'ORDER_WRITE_CONFLICT')
        return { kind: 'conflict', code: 'ORDER_STATE_CHANGED' };
      if ((error as { message?: string }).message === 'CREDIT_NOTE_ALREADY_EXISTS')
        return { kind: 'conflict', code: 'ORDER_CREDIT_NOTE_EXISTS' };
      if ((error as { message?: string }).message === 'INSUFFICIENT_AVAILABLE_BALANCE')
        return { kind: 'conflict', code: 'ORDER_REFUND_LEDGER_CONFLICT' };
      throw error;
    } finally {
      await session.endSession();
    }
  }

  private async issueOrderInvoice(
    order: {
      _id: Types.ObjectId;
      partnerId: Types.ObjectId;
      customerId: Types.ObjectId;
      serviceId: Types.ObjectId;
      pricePaise: number;
      gstPaise: number;
      customerFeePaise: number;
      termsVersion?: string;
    },
    session: mongoose.ClientSession,
    issuedAt: Date,
  ) {
    const existing = await new MongooseInvoiceRepository().findOrderInvoice(
      String(order._id),
      session,
    );
    if (existing) {
      if (existing.totalPaise !== order.pricePaise + order.gstPaise + order.customerFeePaise)
        return null;
      if (existing.status === 'draft') {
        const issued = await this.invoices.issueDraft(
          String((existing as typeof existing & { _id: Types.ObjectId })._id),
          issuedAt,
          session,
        );
        return issued.invoice;
      }
      return ['issued', 'paid'].includes(existing.status) ? existing : null;
    }
    if (order.customerFeePaise !== 0) return null;
    const [customer, service, envelope] = await Promise.all([
      CustomerModel.findOne({ _id: order.customerId, partnerId: order.partnerId, status: 'active' })
        .session(session)
        .lean()
        .exec(),
      ServiceModel.findById(order.serviceId).session(session).lean().exec(),
      mongoose.connection.db
        ?.collection('settings')
        .findOne({ key: 'oa03_service_terms', approved: true }, { session }),
    ]);
    if (
      !customer?.billingAddress?.trim() ||
      !customer.billingState?.trim() ||
      !service?.name?.trim() ||
      !envelope
    )
      return null;
    const terms = (
      envelope.services as Record<string, { gstRateBp?: number; termsVersion?: string }> | undefined
    )?.[String(order.serviceId)];
    const gstRateBp = terms?.gstRateBp;
    if (
      !terms ||
      terms.termsVersion !== order.termsVersion ||
      typeof gstRateBp !== 'number' ||
      !Number.isSafeInteger(gstRateBp)
    )
      return null;
    const calculated = calculateInvoiceLines(
      [{ quantity: 1, unitPaise: order.pricePaise, gstRateBp }],
      true,
    );
    if (
      calculated.taxPaise !== order.gstPaise ||
      calculated.totalPaise !== order.pricePaise + order.gstPaise
    )
      return null;
    const buyerName = customer.businessName?.trim() || customer.name;
    const draft = await this.invoices.createDraft(
      {
        kind: 'order',
        partnerId: String(order.partnerId),
        orderId: String(order._id),
        buyer: {
          name: buyerName,
          address: customer.billingAddress,
          state: customer.billingState,
          ...(customer.gstin ? { gstin: customer.gstin } : {}),
        },
        lines: [{ description: service.name, quantity: 1, unitPaise: order.pricePaise, gstRateBp }],
      },
      session,
    );
    const issued = await this.invoices.issueDraft(String(draft.invoice._id), issuedAt, session);
    return issued.invoice;
  }

  async createDocumentUpload(
    actor: Actor,
    orderId: string,
    input: {
      purpose: 'query_answer' | 'output';
      documentType: string;
      fileName: string;
      contentType: string;
      size: number;
    },
  ) {
    if (!this.enabled || !isObjectId(orderId)) return null;
    const order = await OrderModel.findOne(
      scopeToActor({ _id: new Types.ObjectId(orderId) }, actor),
    )
      .select('status assignedTo partnerId serviceId termsVersion')
      .lean()
      .exec();
    if (!order || !(await this.operationGateOpen(String(order.serviceId), order.termsVersion)))
      return null;
    if (input.purpose === 'output') {
      const settings = await mongoose.connection.db
        ?.collection('settings')
        .findOne({ key: 'oa03_service_terms', approved: true });
      const serviceTerms = (
        settings?.services as Record<string, { deliverables?: readonly string[] }> | undefined
      )?.[String(order.serviceId)];
      if (!serviceTerms?.deliverables?.includes(input.documentType)) return null;
    }
    if (input.purpose === 'output') {
      if (
        actor.kind !== 'admin' ||
        order.status !== 'in_process' ||
        String(order.assignedTo) !== actor.userId
      )
        return null;
    } else if (actor.kind !== 'partner' || order.status !== 'query') return null;
    const fileKey = `order-records/${orderId}/${randomUUID()}`;
    const documentId = new Types.ObjectId();
    const url = await this.files.signPut(fileKey, input.contentType, input.size);
    const update = await OrderModel.updateOne(
      scopeToActor({ _id: new Types.ObjectId(orderId), status: order.status }, actor),
      {
        $push: {
          documents: {
            _id: documentId,
            purpose: input.purpose,
            documentType: input.documentType,
            fileKey,
            fileName: input.fileName,
            contentType: input.contentType,
            size: input.size,
            status: 'pending_upload',
          },
        },
      },
      { runValidators: true },
    ).exec();
    return update.modifiedCount === 1 ? { id: String(documentId), url } : null;
  }

  async completeDocumentUpload(actor: Actor, orderId: string, documentId: string) {
    if (!this.enabled || !isObjectId(orderId) || !isObjectId(documentId)) return false;
    const order = await OrderModel.findOne(
      scopeToActor({ _id: new Types.ObjectId(orderId) }, actor),
    )
      .select(
        'status assignedTo serviceId termsVersion documents._id documents.purpose documents.status +documents.fileKey',
      )
      .lean()
      .exec();
    if (!order || !(await this.operationGateOpen(String(order.serviceId), order.termsVersion)))
      return false;
    const doc = order.documents.find((item) => String(item._id) === documentId);
    if (
      !doc ||
      doc.status !== 'pending_upload' ||
      !doc.fileKey.startsWith(`order-records/${orderId}/`)
    )
      return false;
    const allowed =
      doc.purpose === 'output'
        ? actor.kind === 'admin' &&
          order.status === 'in_process' &&
          String(order.assignedTo) === actor.userId
        : doc.purpose === 'query_answer' && actor.kind === 'partner' && order.status === 'query';
    if (!allowed || !(await this.files.objectExists(doc.fileKey))) return false;
    const result = await OrderModel.updateOne(
      scopeToActor(
        {
          _id: new Types.ObjectId(orderId),
          'documents._id': new Types.ObjectId(documentId),
          'documents.status': 'pending_upload',
        },
        actor,
      ),
      { $set: { 'documents.$.status': 'uploaded' } },
    ).exec();
    return result.modifiedCount === 1;
  }
}
