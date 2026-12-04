import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import type { Actor } from '../identity/actor.js';
import { registerApiRoute } from '../identity/permissions.js';
import { PartnerKycService } from './kyc.repository.js';

const uploadSchema = z
  .object({
    documentType: z
      .string()
      .trim()
      .regex(/^[a-z][a-z0-9_-]{1,79}$/u),
    contentType: z.enum(['application/pdf', 'image/jpeg', 'image/png']),
    size: z
      .number()
      .int()
      .positive()
      .max(10 * 1024 * 1024),
    expiresAt: z.string().datetime().optional(),
  })
  .strict();

export function createPartnerKycRouter(service: PartnerKycService): Router {
  const router = Router();
  const list: RequestHandler = async (_request, response, next) => {
    try {
      const actor = response.locals.actor as Actor | undefined;
      if (!actor || actor.kind !== 'partner' || !actor.partnerId)
        return response.status(actor ? 403 : 401).json({
          code: actor ? 'FORBIDDEN' : 'UNAUTHENTICATED',
          message: 'Partner session required',
        });
      return response.json(await service.list(actor.partnerId));
    } catch (error) {
      return next(error);
    }
  };
  registerApiRoute(router, 'get', '/partners/me/kyc-documents', { kind: 'session' }, list);

  const create: RequestHandler = async (request, response, next) => {
    try {
      const actor = response.locals.actor as Actor | undefined;
      if (!actor || actor.kind !== 'partner' || !actor.partnerId)
        return response.status(actor ? 403 : 401).json({
          code: actor ? 'FORBIDDEN' : 'UNAUTHENTICATED',
          message: 'Partner session required',
        });
      const parsed = uploadSchema.safeParse(request.body);
      if (!parsed.success)
        return response
          .status(400)
          .json({ code: 'INVALID_DOCUMENT', message: 'Document metadata is invalid.' });
      const expiresAt = parsed.data.expiresAt ? new Date(parsed.data.expiresAt) : undefined;
      if (expiresAt && expiresAt <= new Date())
        return response
          .status(400)
          .json({ code: 'INVALID_EXPIRY', message: 'Expiry must be in the future.' });
      return response.status(201).json(
        await service.createUpload(actor.partnerId, {
          documentType: parsed.data.documentType,
          contentType: parsed.data.contentType,
          size: parsed.data.size,
          ...(expiresAt ? { expiresAt } : {}),
        }),
      );
    } catch (error) {
      return next(error);
    }
  };
  registerApiRoute(router, 'post', '/partners/me/kyc-documents', { kind: 'session' }, create);

  const complete: RequestHandler = async (request, response, next) => {
    try {
      const actor = response.locals.actor as Actor | undefined;
      if (!actor || actor.kind !== 'partner' || !actor.partnerId)
        return response.status(actor ? 403 : 401).json({
          code: actor ? 'FORBIDDEN' : 'UNAUTHENTICATED',
          message: 'Partner session required',
        });
      const id = typeof request.params.id === 'string' ? request.params.id : '';
      const completed = await service.completeUpload(actor.partnerId, id);
      return completed
        ? response.status(204).end()
        : response
            .status(404)
            .json({ code: 'DOCUMENT_NOT_FOUND', message: 'Uploaded document was not found.' });
    } catch (error) {
      return next(error);
    }
  };
  registerApiRoute(
    router,
    'post',
    '/partners/me/kyc-documents/:id/complete',
    { kind: 'session' },
    complete,
  );

  const download: RequestHandler = async (request, response, next) => {
    try {
      const actor = response.locals.actor as Actor | undefined;
      if (!actor || actor.kind !== 'partner' || !actor.partnerId)
        return response.status(actor ? 403 : 401).json({
          code: actor ? 'FORBIDDEN' : 'UNAUTHENTICATED',
          message: 'Partner session required',
        });
      const id = typeof request.params.id === 'string' ? request.params.id : '';
      const url = await service.downloadUrl(actor.partnerId, id);
      return url
        ? response.json({ url, expiresInSeconds: 120 })
        : response
            .status(404)
            .json({ code: 'DOCUMENT_NOT_FOUND', message: 'Uploaded document was not found.' });
    } catch (error) {
      return next(error);
    }
  };
  registerApiRoute(
    router,
    'get',
    '/partners/me/kyc-documents/:id/url',
    { kind: 'session' },
    download,
  );
  return router;
}
