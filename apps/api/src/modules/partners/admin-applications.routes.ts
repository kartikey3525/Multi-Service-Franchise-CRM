import { Router, type RequestHandler } from 'express';
import { createHash } from 'node:crypto';
import { z } from 'zod';
import type { Actor } from '../identity/actor.js';
import type { PermissionResolver } from '../identity/permissions.js';
import { registerPermissionRoute } from '../identity/permissions.js';
import { AdminApplicationsService } from './admin-applications.service.js';

const idSchema = z.string().regex(/^[a-f\d]{24}$/iu);
const pageSchema = z
  .object({
    page: z.coerce.number().int().positive().default(1),
    pageSize: z.coerce.number().int().positive().max(100).default(20),
    status: z.enum(['submitted', 'needs_info']).optional(),
  })
  .strict();
const reasonSchema = z.object({ reason: z.string().trim().min(1).max(2_000) }).strict();
const approvalSchema = z
  .object({
    reason: z.string().trim().max(2_000).optional(),
    tier: z.enum(['master_distributor', 'distributor', 'retailer']),
    parentId: z
      .string()
      .regex(/^[a-f\d]{24}$/iu)
      .optional(),
  })
  .strict();
const quoteSchema = z
  .object({
    planId: idSchema,
    pricePaise: z.number().int().safe().min(0),
  })
  .strict();

export function createAdminApplicationsRouter(
  service: AdminApplicationsService,
  permissions: PermissionResolver,
): Router {
  const router = Router();
  const list: RequestHandler = async (request, response, next) => {
    try {
      const parsed = pageSchema.safeParse(request.query);
      if (!parsed.success)
        return response
          .status(400)
          .json({ code: 'INVALID_REQUEST', message: 'Application filters are invalid.' });
      return response.json(
        await service.list(parsed.data.status, parsed.data.page, parsed.data.pageSize),
      );
    } catch (error) {
      return next(error);
    }
  };
  registerPermissionRoute(
    router,
    'get',
    '/admin/applications',
    'applications.view',
    permissions,
    list,
  );

  const detail: RequestHandler = async (request, response, next) => {
    try {
      const id = idSchema.safeParse(request.params.id);
      if (!id.success)
        return response
          .status(400)
          .json({ code: 'INVALID_REQUEST', message: 'Application ID is invalid.' });
      const result = await service.detail(id.data);
      return result
        ? response.json(result)
        : response
            .status(404)
            .json({ code: 'NOT_FOUND', message: 'Verified application not found.' });
    } catch (error) {
      return next(error);
    }
  };
  registerPermissionRoute(
    router,
    'get',
    '/admin/applications/:id',
    'applications.view',
    permissions,
    detail,
  );

  const documentUrl: RequestHandler = async (request, response, next) => {
    try {
      const id = idSchema.safeParse(request.params.id);
      const documentId = idSchema.safeParse(request.params.documentId);
      if (!id.success || !documentId.success)
        return response
          .status(400)
          .json({ code: 'INVALID_REQUEST', message: 'Document reference is invalid.' });
      const url = await service.documentUrl(id.data, documentId.data);
      return url
        ? response.json({ url, expiresInSeconds: 120 })
        : response
            .status(404)
            .json({ code: 'NOT_FOUND', message: 'Application document not found.' });
    } catch (error) {
      return next(error);
    }
  };
  registerPermissionRoute(
    router,
    'get',
    '/admin/applications/:id/documents/:documentId/url',
    'applications.view',
    permissions,
    documentUrl,
  );

  const quote: RequestHandler = async (request, response, next) => {
    try {
      const id = idSchema.safeParse(request.params.id);
      const body = quoteSchema.safeParse(request.body);
      const idempotencyKey = z
        .string()
        .trim()
        .min(8)
        .max(200)
        .safeParse(request.header('Idempotency-Key'));
      if (!id.success || !body.success || !idempotencyKey.success)
        return response.status(400).json({
          code: 'INVALID_REQUEST',
          message: 'The applicant quote request is invalid.',
        });
      const actor = response.locals.actor as Actor | undefined;
      if (!actor || actor.kind !== 'admin')
        return response.status(actor ? 403 : 401).json({
          code: actor ? 'FORBIDDEN' : 'UNAUTHENTICATED',
          message: actor ? 'Admin access is required.' : 'A valid session is required.',
        });
      const result = await service.quote(
        actor,
        id.data,
        body.data.planId,
        body.data.pricePaise,
        createHash('sha256').update(idempotencyKey.data).digest('hex'),
      );
      if (result.kind === 'forbidden')
        return response
          .status(403)
          .json({ code: 'FORBIDDEN', message: 'Admin access is required.' });
      if (result.kind === 'plan_not_found')
        return response
          .status(404)
          .json({ code: 'PLAN_NOT_FOUND', message: 'Draft plan not found.' });
      if (result.kind === 'application_not_found' || result.kind === 'not_found')
        return response.status(404).json({
          code: 'APPLICATION_NOT_FOUND',
          message: 'Verified applicant not found.',
        });
      if (result.kind === 'outside_band')
        return response.status(400).json({
          code: 'PRICE_OUTSIDE_PLAN_BAND',
          message: 'The quoted price is outside the selected plan band.',
        });
      if (result.kind === 'already_quoted')
        return response.status(409).json({
          code: 'APPLICATION_ALREADY_QUOTED',
          message: 'This applicant already has a quote.',
        });
      return response.status(result.kind === 'created' ? 201 : 200).json({
        quote: result.quote,
        idempotentReplay: result.kind === 'replay',
        reviewRequired: true,
      });
    } catch (error) {
      return next(error);
    }
  };
  registerPermissionRoute(
    router,
    'post',
    '/admin/applications/:id/quote',
    'applications.review',
    permissions,
    quote,
  );

  const decide =
    (outcome: 'approved' | 'rejected' | 'needs_info'): RequestHandler =>
    async (request, response, next) => {
      try {
        const id = idSchema.safeParse(request.params.id);
        const body =
          outcome === 'approved'
            ? approvalSchema.safeParse(request.body)
            : reasonSchema.safeParse(request.body);
        if (!id.success || !body.success)
          return response
            .status(400)
            .json({ code: 'INVALID_REQUEST', message: 'The review action is invalid.' });
        const actor = response.locals.actor as Actor | undefined;
        if (!actor)
          return response
            .status(401)
            .json({ code: 'UNAUTHENTICATED', message: 'A valid session is required.' });
        try {
          const updated = await service.decide(
            actor,
            id.data,
            outcome,
            body.data.reason,
            'tier' in body.data
              ? {
                  tier: body.data.tier,
                  ...(body.data.parentId ? { parentId: body.data.parentId } : {}),
                }
              : undefined,
          );
          return updated
            ? response.json({ status: outcome })
            : response.status(409).json({
                code: 'APPLICATION_NOT_REVIEWABLE',
                message: 'This verified application is no longer in the review queue.',
              });
        } catch (error) {
          if (error instanceof Error && error.message === 'APPLICATION_NOT_REVIEWABLE')
            return response.status(409).json({
              code: 'APPLICATION_NOT_REVIEWABLE',
              message: 'This verified application is no longer in the review queue.',
            });
          if (error instanceof Error && error.message === 'INVALID_INVITATION')
            return response.status(409).json({
              code: error.message,
              message: 'The linked partner invitation is no longer available.',
            });
          if (
            error instanceof Error &&
            [
              'INVALID_PARTNER_PARENT',
              'INVALID_PARTNER_PARENT_TIER',
              'PARTNER_PARENT_REQUIRED',
            ].includes(error.message)
          )
            return response.status(400).json({
              code: error.message,
              message: 'The selected draft tier or parent is invalid.',
            });
          throw error;
        }
      } catch (error) {
        return next(error);
      }
    };
  registerPermissionRoute(
    router,
    'post',
    '/admin/applications/:id/approve',
    'applications.review',
    permissions,
    decide('approved'),
  );
  registerPermissionRoute(
    router,
    'post',
    '/admin/applications/:id/reject',
    'applications.review',
    permissions,
    decide('rejected'),
  );
  registerPermissionRoute(
    router,
    'post',
    '/admin/applications/:id/request-info',
    'applications.review',
    permissions,
    decide('needs_info'),
  );
  return router;
}
