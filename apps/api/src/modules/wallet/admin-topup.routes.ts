import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import type { Actor } from '../identity/actor.js';
import type { PermissionResolver } from '../identity/permissions.js';
import { registerPermissionRoute } from '../identity/permissions.js';
import { AdminTopupReviewService } from './topup-review.service.js';

const rejectSchema = z.object({ reason: z.string().trim().min(1).max(500) }).strict();

export function createAdminTopupRouter(
  service: AdminTopupReviewService,
  permissions: PermissionResolver,
): Router {
  const router = Router();
  const list: RequestHandler = async (_request, response, next) => {
    try {
      const actor = response.locals.actor as Actor | undefined;
      if (!actor || actor.kind !== 'admin')
        return response.status(actor ? 403 : 401).json({
          code: actor ? 'FORBIDDEN' : 'UNAUTHENTICATED',
          message: 'Admin session required.',
        });
      response.json({ items: await service.list(actor) });
    } catch (error) {
      return handleError(error, response, next);
    }
  };
  registerPermissionRoute(
    router,
    'get',
    '/admin/topup-requests',
    'wallet.approve',
    permissions,
    list,
  );

  const approve: RequestHandler = async (request, response, next) => {
    try {
      const actor = response.locals.actor as Actor | undefined;
      if (!actor || actor.kind !== 'admin')
        return response.status(actor ? 403 : 401).json({
          code: actor ? 'FORBIDDEN' : 'UNAUTHENTICATED',
          message: 'Admin session required.',
        });
      response.json(
        await service.review(
          actor,
          typeof request.params.id === 'string' ? request.params.id : '',
          'approve',
        ),
      );
    } catch (error) {
      return handleError(error, response, next);
    }
  };
  registerPermissionRoute(
    router,
    'post',
    '/admin/topup-requests/:id/approve',
    'wallet.approve',
    permissions,
    approve,
  );

  const reject: RequestHandler = async (request, response, next) => {
    try {
      const actor = response.locals.actor as Actor | undefined;
      if (!actor || actor.kind !== 'admin')
        return response.status(actor ? 403 : 401).json({
          code: actor ? 'FORBIDDEN' : 'UNAUTHENTICATED',
          message: 'Admin session required.',
        });
      const parsed = rejectSchema.safeParse(request.body);
      if (!parsed.success)
        return response
          .status(400)
          .json({ code: 'REJECTION_REASON_REQUIRED', message: 'A rejection reason is required.' });
      response.json(
        await service.review(
          actor,
          typeof request.params.id === 'string' ? request.params.id : '',
          'reject',
          parsed.data.reason,
        ),
      );
    } catch (error) {
      return handleError(error, response, next);
    }
  };
  registerPermissionRoute(
    router,
    'post',
    '/admin/topup-requests/:id/reject',
    'wallet.approve',
    permissions,
    reject,
  );
  return router;
}

function handleError(
  error: unknown,
  response: Parameters<RequestHandler>[1],
  next: Parameters<RequestHandler>[2],
) {
  if (error instanceof Error) {
    const clientErrors: Record<string, [number, string]> = {
      TOPUP_REVIEW_DISABLED: [409, 'Finance review is not enabled.'],
      TOPUP_REQUEST_NOT_FOUND: [404, 'Top-up request was not found.'],
      TOPUP_REQUEST_NOT_REVIEWABLE: [409, 'Top-up request is not reviewable.'],
      TOPUP_PROOF_NOT_FOUND: [409, 'Private proof is no longer available.'],
      TOPUP_PARTNER_NOT_ACTIVE: [409, 'Partner cannot receive a top-up.'],
      REJECTION_REASON_REQUIRED: [400, 'A rejection reason is required.'],
      TOPUP_REVIEW_CONFLICT: [409, 'Top-up request changed during review.'],
    };
    const mapped = clientErrors[error.message];
    if (mapped) return response.status(mapped[0]).json({ code: error.message, message: mapped[1] });
  }
  return next(error);
}
