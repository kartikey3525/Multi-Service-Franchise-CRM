import { Router, type RequestHandler, type Router as ExpressRouter } from 'express';
import type { Actor } from '../identity/actor.js';
import type { PermissionResolver } from '../identity/permissions.js';
import { registerPermissionRoute } from '../identity/permissions.js';
import { MongooseCrmDashboardRepository } from './dashboard.repository.js';

export function createPartnerCrmDashboardRouter(
  permissions: PermissionResolver,
  repository = new MongooseCrmDashboardRepository(),
): ExpressRouter {
  const router = Router();
  const summary: RequestHandler = async (_request, response, next) => {
    try {
      const actor = response.locals.actor as Actor | undefined;
      if (actor?.kind !== 'partner')
        return response
          .status(actor ? 403 : 401)
          .json({ code: actor ? 'PARTNER_REQUIRED' : 'UNAUTHENTICATED' });
      const actorPermissions = await permissions.permissionsForUser(actor.userId, 'partner');
      if (!actorPermissions.has('leads.view'))
        return response.status(403).json({ code: 'FORBIDDEN' });
      response.setHeader('Cache-Control', 'private, no-store');
      return response.json(await repository.summary(actor));
    } catch (error) {
      return next(error);
    }
  };
  registerPermissionRoute(router, 'get', '/crm/dashboard', 'customers.view', permissions, summary);
  return router;
}
