import { Router, type RequestHandler, type Router as ExpressRouter } from 'express';
import { z } from 'zod';
import type { Actor } from '../identity/actor.js';
import type { PermissionResolver } from '../identity/permissions.js';
import { registerPermissionRoute } from '../identity/permissions.js';
import type { AuditRepository } from '../audit/audit.repository.js';
import { runAuditedMutation } from '../audit/audit.service.js';
import { MongooseOrderDraftRepository } from './drafts.repository.js';
import { MongooseOrderSubmissionRepository } from './submission.repository.js';

const draftKey = z.string().uuid();
const formData = z
  .record(z.string(), z.unknown())
  .refine((value) => Object.keys(value).length <= 250);
const saveSchema = z
  .object({
    draftKey,
    serviceId: z.string().regex(/^[a-f\d]{24}$/iu),
    customerId: z.string().regex(/^[a-f\d]{24}$/iu),
    formData,
  })
  .strict();
const documentSchema = z
  .object({
    documentType: z.string().regex(/^[a-z][a-z0-9_-]{1,79}$/u),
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

function partnerActor(actor: Actor | undefined, response: import('express').Response) {
  if (actor?.kind !== 'partner' || !actor.partnerId) {
    response
      .status(actor ? 403 : 401)
      .json({ code: actor ? 'PARTNER_REQUIRED' : 'UNAUTHENTICATED' });
    return false;
  }
  return true;
}

export function createPartnerOrderDraftsRouter(
  permissions: PermissionResolver,
  audit: AuditRepository,
  repository = new MongooseOrderDraftRepository({
    signPut: async () => {
      throw new Error('PRIVATE_FILE_SIGNER_NOT_CONFIGURED');
    },
    objectExists: async () => false,
  }),
  submission = new MongooseOrderSubmissionRepository(false),
): ExpressRouter {
  const router = Router();
  const options: RequestHandler = async (_request, response, next) => {
    try {
      const actor = response.locals.actor as Actor | undefined;
      if (!partnerActor(actor, response)) return;
      response.setHeader('Cache-Control', 'private, no-store');
      return response.json(await repository.options(actor));
    } catch (error) {
      return next(error);
    }
  };
  registerPermissionRoute(
    router,
    'get',
    '/orders/drafts/options',
    'orders.create',
    permissions,
    options,
  );

  const save: RequestHandler = async (request, response, next) => {
    try {
      const actor = response.locals.actor as Actor | undefined;
      if (!partnerActor(actor, response)) return;
      const parsed = saveSchema.safeParse(request.body);
      if (!parsed.success) return response.status(400).json({ code: 'INVALID_ORDER_DRAFT' });
      const existed = await repository.find(actor, parsed.data.draftKey);
      const saved = await runAuditedMutation(
        audit,
        {
          actor: actor!,
          action: existed ? 'order.draft.autosaved' : 'order.draft.created',
          entity: 'order_draft',
          entityId: parsed.data.draftKey,
          ...(request.ip ? { ip: request.ip } : {}),
        },
        async () => {
          const result = await repository.save(actor, parsed.data);
          return {
            result,
            ...(result
              ? {
                  after: {
                    status: 'draft',
                    serviceId: result.serviceId,
                    pricePaise: result.pricePaise,
                    gstPaise: result.gstPaise,
                  },
                }
              : {}),
          };
        },
      );
      if (!saved) return response.status(409).json({ code: 'ORDER_DRAFT_NOT_ELIGIBLE' });
      response.setHeader('Cache-Control', 'private, no-store');
      return response.json(saved);
    } catch (error) {
      return next(error);
    }
  };
  registerPermissionRoute(router, 'post', '/orders/drafts', 'orders.create', permissions, save);
  registerPermissionRoute(
    router,
    'put',
    '/orders/drafts/:draftKey',
    'orders.create',
    permissions,
    save,
  );

  const read: RequestHandler = async (request, response, next) => {
    try {
      const actor = response.locals.actor as Actor | undefined;
      if (!partnerActor(actor, response)) return;
      const key = draftKey.safeParse(request.params.draftKey);
      if (!key.success) return response.status(400).json({ code: 'INVALID_DRAFT_KEY' });
      const row = await repository.find(actor, key.data);
      if (!row) return response.status(404).json({ code: 'DRAFT_NOT_FOUND' });
      response.setHeader('Cache-Control', 'private, no-store');
      return response.json(row);
    } catch (error) {
      return next(error);
    }
  };
  registerPermissionRoute(
    router,
    'get',
    '/orders/drafts/:draftKey',
    'orders.create',
    permissions,
    read,
  );

  const upload: RequestHandler = async (request, response, next) => {
    try {
      const actor = response.locals.actor as Actor | undefined;
      if (!partnerActor(actor, response)) return;
      const key = draftKey.safeParse(request.params.draftKey);
      const input = documentSchema.safeParse(request.body);
      if (!key.success || !input.success)
        return response.status(400).json({ code: 'INVALID_ORDER_DOCUMENT' });
      const result = await repository.createDocumentUpload(actor, key.data, input.data);
      if (!result) return response.status(404).json({ code: 'DRAFT_OR_REQUIREMENT_NOT_FOUND' });
      response.setHeader('Cache-Control', 'private, no-store');
      return response.status(201).json({ ...result, expiresInSeconds: 600 });
    } catch (error) {
      return next(error);
    }
  };
  registerPermissionRoute(
    router,
    'post',
    '/orders/drafts/:draftKey/documents',
    'orders.create',
    permissions,
    upload,
  );

  const complete: RequestHandler = async (request, response, next) => {
    try {
      const actor = response.locals.actor as Actor | undefined;
      if (!partnerActor(actor, response)) return;
      const key = draftKey.safeParse(request.params.draftKey);
      const documentId = z
        .string()
        .regex(/^[a-f\d]{24}$/iu)
        .safeParse(request.params.documentId);
      if (!key.success || !documentId.success)
        return response.status(400).json({ code: 'INVALID_ORDER_DOCUMENT' });
      const updated = await repository.completeDocumentUpload(actor, key.data, documentId.data);
      return updated
        ? response.status(204).end()
        : response.status(404).json({ code: 'DOCUMENT_NOT_FOUND' });
    } catch (error) {
      return next(error);
    }
  };
  registerPermissionRoute(
    router,
    'post',
    '/orders/drafts/:draftKey/documents/:documentId/complete',
    'orders.create',
    permissions,
    complete,
  );

  const submit: RequestHandler = async (request, response, next) => {
    try {
      const actor = response.locals.actor as Actor | undefined;
      if (!partnerActor(actor, response)) return;
      const key = request.get('Idempotency-Key') ?? '';
      if (key.length < 16 || key.length > 200)
        return response.status(400).json({ code: 'INVALID_IDEMPOTENCY_KEY' });
      const parsed = draftKey.safeParse(request.params.draftKey);
      if (!parsed.success) return response.status(400).json({ code: 'INVALID_DRAFT_KEY' });
      const result = await submission.submit(actor!, parsed.data, key);
      if (result.kind === 'closed') return response.status(423).json({ code: result.code });
      if (result.kind === 'insufficient') return response.status(409).json({ code: result.code });
      if (result.kind === 'invalid') return response.status(400).json({ code: result.code });
      if (result.kind === 'ineligible') return response.status(404).json({ code: result.code });
      const orderId = String(result.order?._id ?? parsed.data);
      await audit.append({
        actorUserId: new (await import('mongoose')).Types.ObjectId(actor!.userId),
        action: result.kind === 'replay' ? 'order.submit.replayed' : 'order.submitted',
        entity: 'order',
        entityId: orderId,
        after: { status: 'submitted', orderId },
      });
      response.setHeader('Cache-Control', 'private, no-store');
      return response.status(result.kind === 'replay' ? 200 : 201).json(result.order);
    } catch (error) {
      return next(error);
    }
  };
  registerPermissionRoute(
    router,
    'post',
    '/orders/drafts/:draftKey/submit',
    'orders.create',
    permissions,
    submit,
  );
  return router;
}
