import { Router, type RequestHandler } from 'express';
import type { Actor } from '../identity/actor.js';
import type { PermissionResolver } from '../identity/permissions.js';
import { registerPermissionRoute } from '../identity/permissions.js';
import { MongoosePartnerHierarchyRepository } from './hierarchy.repository.js';

export function createPartnerHierarchyRouter(permissions: PermissionResolver): Router {
  const router = Router();
  const tree: RequestHandler = async (_request, response, next) => {
    try {
      const actor = response.locals.actor as Actor | undefined;
      if (!actor || actor.kind !== 'partner')
        return response
          .status(403)
          .json({ code: 'FORBIDDEN', message: 'Partner access is required.' });
      const result = await new MongoosePartnerHierarchyRepository().treeForActor(actor);
      return result
        ? response.json(result)
        : response
            .status(404)
            .json({ code: 'PARTNER_SCOPE_NOT_FOUND', message: 'Partner scope was not found.' });
    } catch (error) {
      return next(error);
    }
  };
  registerPermissionRoute(router, 'get', '/partners/tree', 'partners.view', permissions, tree);
  return router;
}
