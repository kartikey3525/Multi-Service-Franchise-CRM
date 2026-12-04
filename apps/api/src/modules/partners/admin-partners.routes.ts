import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import { runAuditedMutation } from '../audit/audit.service.js';
import type { AuditRepository } from '../audit/audit.repository.js';
import type { Actor } from '../identity/actor.js';
import type { PermissionResolver } from '../identity/permissions.js';
import { registerPermissionRoute } from '../identity/permissions.js';
import { MongooseAdminPartnersRepository } from './admin-partners.repository.js';

const idSchema = z.string().regex(/^[a-f\d]{24}$/iu);
const statusSchema = z.enum(['active', 'suspended', 'pending_payment']);

function adminOnly(handler: RequestHandler): RequestHandler {
  return (request, response, next) => {
    if ((response.locals.actor as Actor | undefined)?.kind !== 'admin')
      return response.status(403).json({ code: 'FORBIDDEN', message: 'Admin access is required.' });
    return handler(request, response, next);
  };
}

export function createAdminPartnersRouter(
  permissions: PermissionResolver,
  audit: AuditRepository,
  repository = new MongooseAdminPartnersRepository(),
): Router {
  const router = Router();

  registerPermissionRoute(
    router,
    'get',
    '/admin/partners',
    'partners.view',
    permissions,
    adminOnly(async (request, response, next) => {
      try {
        const status = statusSchema.safeParse(request.query.status);
        if (request.query.status !== undefined && !status.success)
          return response
            .status(400)
            .json({ code: 'INVALID_REQUEST', message: 'Partner status filter is invalid.' });
        const page = Math.max(1, Number(request.query.page) || 1);
        const pageSize = Math.min(100, Math.max(1, Number(request.query.pageSize) || 20));
        return response.json(
          await repository.list(status.success ? status.data : undefined, page, pageSize),
        );
      } catch (error) {
        return next(error);
      }
    }),
  );

  registerPermissionRoute(
    router,
    'get',
    '/admin/partners/tree',
    'partners.view',
    permissions,
    adminOnly(async (_request, response, next) => {
      try {
        return response.json({ items: await repository.tree() });
      } catch (error) {
        return next(error);
      }
    }),
  );

  registerPermissionRoute(
    router,
    'get',
    '/admin/partners/:id',
    'partners.view',
    permissions,
    adminOnly(async (request, response, next) => {
      try {
        const id = idSchema.safeParse(request.params.id);
        if (!id.success)
          return response
            .status(400)
            .json({ code: 'INVALID_REQUEST', message: 'Partner ID is invalid.' });
        const partner = await repository.find(id.data);
        return partner
          ? response.json(partner)
          : response.status(404).json({ code: 'NOT_FOUND', message: 'Partner was not found.' });
      } catch (error) {
        return next(error);
      }
    }),
  );

  const statusAction =
    (target: 'active' | 'suspended'): RequestHandler =>
    async (request, response, next) => {
      try {
        const id = idSchema.safeParse(request.params.id);
        if (!id.success)
          return response
            .status(400)
            .json({ code: 'INVALID_REQUEST', message: 'Partner ID is invalid.' });
        const before = await repository.find(id.data);
        if (!before)
          return response
            .status(404)
            .json({ code: 'NOT_FOUND', message: 'Partner was not found.' });
        const actor = response.locals.actor as Actor;
        const updated = await runAuditedMutation(
          audit,
          {
            actor,
            action: `partner.${target === 'active' ? 'reactivated' : 'suspended'}`,
            entity: 'partner',
            entityId: id.data,
            before: { status: before.status },
            ...(request.ip ? { ip: request.ip } : {}),
          },
          async () => {
            const partner = await repository.changeStatus(id.data, target);
            return { result: partner, ...(partner ? { after: { status: partner.status } } : {}) };
          },
        );
        return updated
          ? response.json({ id: id.data, status: updated.status })
          : response.status(409).json({
              code: 'INVALID_STATUS_TRANSITION',
              message: 'Partner status cannot be changed from its current state.',
            });
      } catch (error) {
        return next(error);
      }
    };
  registerPermissionRoute(
    router,
    'post',
    '/admin/partners/:id/suspend',
    'partners.suspend',
    permissions,
    adminOnly(statusAction('suspended')),
  );
  registerPermissionRoute(
    router,
    'post',
    '/admin/partners/:id/reactivate',
    'partners.suspend',
    permissions,
    adminOnly(statusAction('active')),
  );

  const resetTwoFactor: RequestHandler = async (request, response, next) => {
    try {
      const id = idSchema.safeParse(request.params.id);
      if (!id.success)
        return response
          .status(400)
          .json({ code: 'INVALID_REQUEST', message: 'Partner ID is invalid.' });
      const before = await repository.find(id.data);
      if (!before)
        return response.status(404).json({ code: 'NOT_FOUND', message: 'Partner was not found.' });
      const actor = response.locals.actor as Actor;
      const reset = await runAuditedMutation(
        audit,
        {
          actor,
          action: 'partner.two_factor.reset',
          entity: 'partner',
          entityId: id.data,
          before: { twoFactorReset: false },
          ...(request.ip ? { ip: request.ip } : {}),
        },
        async () => {
          const value = await repository.resetOwnerTwoFactor(id.data);
          return { result: value, ...(value ? { after: { twoFactorReset: true } } : {}) };
        },
      );
      return reset
        ? response.json({ partnerId: id.data, reset: true })
        : response
            .status(404)
            .json({ code: 'PARTNER_OWNER_NOT_FOUND', message: 'Partner owner was not found.' });
    } catch (error) {
      return next(error);
    }
  };
  registerPermissionRoute(
    router,
    'post',
    '/admin/partners/:id/reset-2fa',
    'users.manage',
    permissions,
    adminOnly(resetTwoFactor),
  );
  return router;
}
