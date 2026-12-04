import { Router, type RequestHandler, type Router as ExpressRouter } from 'express';
import { Types } from 'mongoose';
import { z } from 'zod';
import type { AuditRepository } from '../audit/audit.repository.js';
import { runAuditedMutation } from '../audit/audit.service.js';
import type { Actor } from '../identity/actor.js';
import type { PermissionResolver } from '../identity/permissions.js';
import { registerPermissionRoute } from '../identity/permissions.js';
import { MongooseOrderProcessingRepository } from './processing.repository.js';

const id = z.string().regex(/^[a-f\d]{24}$/iu);
const reason = z.string().trim().min(1).max(2_000);
const answerSchema = z
  .object({
    answer: z.string().trim().min(1).max(4_000),
    documentIds: z.array(id).max(10).default([]),
  })
  .strict();
const docIdsSchema = z.object({ documentIds: z.array(id).min(1).max(20) }).strict();
const querySchema = z.object({ reason, dueAt: z.string().datetime({ offset: true }) }).strict();
const cancelSchema = z.object({ reason }).strict();
const uploadSchema = z
  .object({
    purpose: z.enum(['query_answer', 'output']),
    documentType: z.string().trim().min(1).max(100),
    fileName: z
      .string()
      .trim()
      .min(1)
      .max(180)
      .refine(
        (value) =>
          !/[\\/]/u.test(value) &&
          !Array.from(value).some((character) => {
            const code = character.charCodeAt(0);
            return code <= 31 || code === 127;
          }),
      ),
    contentType: z.enum(['application/pdf', 'image/jpeg', 'image/png']),
    size: z
      .number()
      .int()
      .positive()
      .max(10 * 1024 * 1024),
  })
  .strict();

function requireKind(
  actor: Actor | undefined,
  kind: 'admin' | 'partner',
  response: import('express').Response,
) {
  if (actor?.kind !== kind || !Types.ObjectId.isValid(actor.userId)) {
    response
      .status(actor ? 403 : 401)
      .json({ code: actor ? `${kind.toUpperCase()}_REQUIRED` : 'UNAUTHENTICATED' });
    return false;
  }
  return true;
}

function resultResponse(
  response: import('express').Response,
  result: Awaited<ReturnType<MongooseOrderProcessingRepository['transition']>>,
) {
  if (result.kind === 'updated' || result.kind === 'replay') return response.json(result);
  if (result.kind === 'closed') return response.status(423).json({ code: result.code });
  if (result.kind === 'not_found') return response.status(404).json({ code: result.code });
  if (result.kind === 'conflict') return response.status(409).json({ code: result.code });
  return response.status(422).json({ code: result.code });
}

export function createOrderProcessingRouter(
  permissions: PermissionResolver,
  audit: AuditRepository,
  repository = new MongooseOrderProcessingRepository(),
): ExpressRouter {
  const router = Router();

  const adminAction =
    (
      action: (request: import('express').Request) => Parameters<typeof repository.transition>[2],
    ): RequestHandler =>
    async (request, response, next) => {
      try {
        const actor = response.locals.actor as Actor | undefined;
        if (!requireKind(actor, 'admin', response)) return;
        const orderId = id.safeParse(request.params.id);
        if (!orderId.success) return response.status(400).json({ code: 'INVALID_ORDER_ID' });
        let parsedAction: Parameters<typeof repository.transition>[2];
        try {
          parsedAction = action(request);
        } catch (error) {
          return response
            .status(400)
            .json({ code: error instanceof Error ? error.message : 'INVALID_ORDER_ACTION' });
        }
        const mutation = await runAuditedMutation(
          audit,
          {
            actor: actor!,
            action: `order.${request.path.split('/').at(-1)}`,
            entity: 'order',
            entityId: orderId.data,
            ...(request.ip ? { ip: request.ip } : {}),
          },
          async () => {
            const result = await repository.transition(actor!, orderId.data, parsedAction);
            return { result, ...(result.order ? { after: { status: result.order.status } } : {}) };
          },
        );
        return resultResponse(response, mutation);
      } catch (error) {
        return next(error);
      }
    };

  const partnerAction =
    (
      action: (request: import('express').Request) => Parameters<typeof repository.transition>[2],
    ): RequestHandler =>
    async (request, response, next) => {
      try {
        const actor = response.locals.actor as Actor | undefined;
        if (!requireKind(actor, 'partner', response)) return;
        const orderId = id.safeParse(request.params.id);
        if (!orderId.success) return response.status(400).json({ code: 'INVALID_ORDER_ID' });
        let parsedAction: Parameters<typeof repository.transition>[2];
        try {
          parsedAction = action(request);
        } catch (error) {
          return response
            .status(400)
            .json({ code: error instanceof Error ? error.message : 'INVALID_ORDER_ACTION' });
        }
        const mutation = await runAuditedMutation(
          audit,
          {
            actor: actor!,
            action: `order.${request.path.split('/').at(-1)}`,
            entity: 'order',
            entityId: orderId.data,
            ...(request.ip ? { ip: request.ip } : {}),
          },
          async () => {
            const result = await repository.transition(actor!, orderId.data, parsedAction);
            return { result, ...(result.order ? { after: { status: result.order.status } } : {}) };
          },
        );
        return resultResponse(response, mutation);
      } catch (error) {
        return next(error);
      }
    };

  registerPermissionRoute(
    router,
    'post',
    '/admin/orders/:id/start',
    'orders.process',
    permissions,
    adminAction(() => ({ kind: 'start' })),
  );
  registerPermissionRoute(
    router,
    'post',
    '/admin/orders/:id/queries',
    'orders.process',
    permissions,
    adminAction((request) => {
      const parsed = querySchema.safeParse(request.body);
      if (!parsed.success) throw new Error('INVALID_ORDER_QUERY');
      return { kind: 'query', reason: parsed.data.reason, dueAt: new Date(parsed.data.dueAt) };
    }),
  );
  registerPermissionRoute(
    router,
    'post',
    '/admin/orders/:id/complete',
    'orders.process',
    permissions,
    adminAction((request) => {
      const parsed = docIdsSchema.safeParse(request.body);
      if (!parsed.success) throw new Error('ORDER_OUTPUT_DOCUMENT_REQUIRED');
      return { kind: 'complete', documentIds: parsed.data.documentIds };
    }),
  );
  registerPermissionRoute(
    router,
    'post',
    '/admin/orders/:id/reject',
    'orders.process',
    permissions,
    adminAction((request) => {
      const parsed = cancelSchema.safeParse(request.body);
      if (!parsed.success) throw new Error('INVALID_ORDER_REJECTION');
      return { kind: 'reject', reason: parsed.data.reason };
    }),
  );
  registerPermissionRoute(
    router,
    'post',
    '/admin/orders/:id/refund',
    'orders.refund',
    permissions,
    async (request, response, next) => {
      try {
        const actor = response.locals.actor as Actor | undefined;
        if (!requireKind(actor, 'admin', response)) return;
        const orderId = id.safeParse(request.params.id);
        if (!orderId.success) return response.status(400).json({ code: 'INVALID_ORDER_ID' });
        const result = await runAuditedMutation(
          audit,
          {
            actor: actor!,
            action: 'order.refunded',
            entity: 'order',
            entityId: orderId.data,
            ...(request.ip ? { ip: request.ip } : {}),
          },
          async () => {
            const mutation = await repository.refund(actor!, orderId.data);
            return {
              result: mutation,
              ...(mutation.order ? { after: { status: mutation.order.status } } : {}),
            };
          },
        );
        return resultResponse(response, result);
      } catch (error) {
        return next(error);
      }
    },
  );
  registerPermissionRoute(
    router,
    'post',
    '/orders/:id/queries/:queryId/answer',
    'orders.create',
    permissions,
    partnerAction((request) => {
      const parsed = answerSchema.safeParse(request.body);
      const queryId = id.safeParse(request.params.queryId);
      if (!parsed.success || !queryId.success) throw new Error('INVALID_QUERY_ANSWER');
      return {
        kind: 'answer',
        queryId: queryId.data,
        answer: parsed.data.answer,
        documentIds: parsed.data.documentIds,
      };
    }),
  );
  registerPermissionRoute(
    router,
    'post',
    '/orders/:id/cancel',
    'orders.create',
    permissions,
    partnerAction((request) => {
      const parsed = cancelSchema.safeParse(request.body);
      if (!parsed.success) throw new Error('INVALID_ORDER_CANCELLATION');
      return { kind: 'cancel', reason: parsed.data.reason };
    }),
  );

  const createUpload =
    (requiredKind: 'admin' | 'partner'): RequestHandler =>
    async (request, response, next) => {
      try {
        const actor = response.locals.actor as Actor | undefined;
        if (!requireKind(actor, requiredKind, response)) return;
        const orderId = id.safeParse(request.params.id);
        const parsed = uploadSchema.safeParse(request.body);
        if (!orderId.success || !parsed.success)
          return response.status(400).json({ code: 'INVALID_ORDER_DOCUMENT' });
        if ((parsed.data.purpose === 'output') !== (requiredKind === 'admin'))
          return response.status(422).json({ code: 'DOCUMENT_PURPOSE_NOT_ALLOWED' });
        const uploaded = await runAuditedMutation(
          audit,
          {
            actor: actor!,
            action: 'order.document.upload_requested',
            entity: 'order',
            entityId: orderId.data,
            ...(request.ip ? { ip: request.ip } : {}),
          },
          async () => {
            const result = await repository.createDocumentUpload(actor!, orderId.data, parsed.data);
            return {
              result,
              ...(result ? { after: { documentId: result.id, purpose: parsed.data.purpose } } : {}),
            };
          },
        );
        if (!uploaded) return response.status(423).json({ code: 'ORDER_DOCUMENT_UPLOAD_CLOSED' });
        return response.status(201).json(uploaded);
      } catch (error) {
        return next(error);
      }
    };
  registerPermissionRoute(
    router,
    'post',
    '/admin/orders/:id/documents',
    'orders.process',
    permissions,
    createUpload('admin'),
  );
  registerPermissionRoute(
    router,
    'post',
    '/orders/:id/documents',
    'orders.create',
    permissions,
    createUpload('partner'),
  );

  const completeUpload =
    (requiredKind: 'admin' | 'partner'): RequestHandler =>
    async (request, response, next) => {
      try {
        const actor = response.locals.actor as Actor | undefined;
        if (!requireKind(actor, requiredKind, response)) return;
        const orderId = id.safeParse(request.params.id);
        const documentId = id.safeParse(request.params.documentId);
        if (!orderId.success || !documentId.success)
          return response.status(400).json({ code: 'INVALID_ORDER_DOCUMENT' });
        const completed = await runAuditedMutation(
          audit,
          {
            actor: actor!,
            action: 'order.document.upload_completed',
            entity: 'order',
            entityId: orderId.data,
            ...(request.ip ? { ip: request.ip } : {}),
          },
          async () => ({
            result: await repository.completeDocumentUpload(actor!, orderId.data, documentId.data),
            after: { documentId: documentId.data },
          }),
        );
        return completed
          ? response.json({ completed: true })
          : response.status(404).json({ code: 'ORDER_DOCUMENT_NOT_FOUND' });
      } catch (error) {
        return next(error);
      }
    };
  registerPermissionRoute(
    router,
    'post',
    '/admin/orders/:id/documents/:documentId/complete',
    'orders.process',
    permissions,
    completeUpload('admin'),
  );
  registerPermissionRoute(
    router,
    'post',
    '/orders/:id/documents/:documentId/complete',
    'orders.create',
    permissions,
    completeUpload('partner'),
  );

  return router;
}
