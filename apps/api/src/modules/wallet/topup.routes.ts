import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import type { Actor } from '../identity/actor.js';
import type { PermissionResolver } from '../identity/permissions.js';
import { registerPermissionRoute } from '../identity/permissions.js';
import { PartnerTopupService } from './topup.service.js';

const startSchema = z
  .object({
    amountPaise: z.number().int().safe().positive(),
    paidOn: z.string().datetime(),
    reference: z.string().trim().min(1).max(160),
    contentType: z.enum(['application/pdf', 'image/jpeg', 'image/png']),
    size: z
      .number()
      .int()
      .positive()
      .max(10 * 1024 * 1024),
  })
  .strict();

export function createPartnerTopupRouter(
  service: PartnerTopupService,
  permissions: PermissionResolver,
): Router {
  const router = Router();
  const list: RequestHandler = async (_request, response, next) => {
    try {
      const actor = response.locals.actor as Actor | undefined;
      if (!actor || actor.kind !== 'partner')
        return response.status(actor ? 403 : 401).json({
          code: actor ? 'FORBIDDEN' : 'UNAUTHENTICATED',
          message: 'Partner session required.',
        });
      response.json({ items: await service.list(actor) });
    } catch (error) {
      return next(error);
    }
  };
  registerPermissionRoute(
    router,
    'get',
    '/wallet/topup-requests',
    'wallet.view',
    permissions,
    list,
  );

  const start: RequestHandler = async (request, response, next) => {
    try {
      const actor = response.locals.actor as Actor | undefined;
      if (!actor || actor.kind !== 'partner')
        return response.status(actor ? 403 : 401).json({
          code: actor ? 'FORBIDDEN' : 'UNAUTHENTICATED',
          message: 'Partner session required.',
        });
      const parsed = startSchema.safeParse(request.body);
      if (!parsed.success)
        return response
          .status(400)
          .json({ code: 'INVALID_TOPUP_REQUEST', message: 'Top-up request details are invalid.' });
      response
        .status(201)
        .json(await service.start(actor, { ...parsed.data, paidOn: new Date(parsed.data.paidOn) }));
    } catch (error) {
      if (
        error instanceof Error &&
        (error.message.includes('duplicate key') || (error as { code?: number }).code === 11000)
      )
        return response.status(409).json({
          code: 'TOPUP_REFERENCE_EXISTS',
          message: 'That payment reference has already been submitted.',
        });
      return next(error);
    }
  };
  registerPermissionRoute(
    router,
    'post',
    '/wallet/topup-requests',
    'wallet.topup',
    permissions,
    start,
  );

  const complete: RequestHandler = async (request, response, next) => {
    try {
      const actor = response.locals.actor as Actor | undefined;
      if (!actor || actor.kind !== 'partner')
        return response.status(actor ? 403 : 401).json({
          code: actor ? 'FORBIDDEN' : 'UNAUTHENTICATED',
          message: 'Partner session required.',
        });
      await service.complete(actor, typeof request.params.id === 'string' ? request.params.id : '');
      response.status(204).end();
    } catch (error) {
      if (error instanceof Error && error.message === 'TOPUP_REQUEST_NOT_FOUND')
        return response
          .status(404)
          .json({ code: 'TOPUP_REQUEST_NOT_FOUND', message: 'Top-up request was not found.' });
      return next(error);
    }
  };
  registerPermissionRoute(
    router,
    'post',
    '/wallet/topup-requests/:id/complete',
    'wallet.topup',
    permissions,
    complete,
  );
  return router;
}
