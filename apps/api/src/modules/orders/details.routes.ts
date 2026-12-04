import { Router, type RequestHandler, type Router as ExpressRouter } from 'express';
import { Types } from 'mongoose';
import type { PermissionResolver } from '../identity/permissions.js';
import { registerPermissionRoute } from '../identity/permissions.js';
import type { Actor } from '../identity/actor.js';
import { MongooseOrderDetailsRepository } from './details.repository.js';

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

export function createOrderDetailsRouter(
  permissions: PermissionResolver,
  repository: MongooseOrderDetailsRepository,
): ExpressRouter {
  const router = Router();

  const detail =
    (kind: 'admin' | 'partner'): RequestHandler =>
    async (request, response, next) => {
      try {
        const actor = response.locals.actor as Actor | undefined;
        if (!requireKind(actor, kind, response)) return;
        response.setHeader('Cache-Control', 'private, no-store');
        const orderId = request.params.id;
        const result = await repository.detail(
          actor!,
          Array.isArray(orderId) ? (orderId[0] ?? '') : (orderId ?? ''),
        );
        if (result.kind === 'found' && result.order.uploadPurpose) {
          const uploadPermission =
            result.order.uploadPurpose === 'output' ? 'orders.process' : 'orders.create';
          if (!(await permissions.permissionsForUser(actor!.userId, kind)).has(uploadPermission)) {
            result.order.uploadPurpose = null;
          }
        }
        return result.kind === 'found'
          ? response.json(result)
          : response.status(404).json({ code: 'ORDER_NOT_FOUND' });
      } catch (error) {
        return next(error);
      }
    };

  const documentUrl =
    (kind: 'admin' | 'partner'): RequestHandler =>
    async (request, response, next) => {
      try {
        const actor = response.locals.actor as Actor | undefined;
        if (!requireKind(actor, kind, response)) return;
        response.setHeader('Cache-Control', 'private, no-store');
        response.setHeader('Pragma', 'no-cache');
        const orderId = request.params.id;
        const documentId = request.params.documentId;
        const result = await repository.documentUrl(
          actor!,
          Array.isArray(orderId) ? (orderId[0] ?? '') : (orderId ?? ''),
          Array.isArray(documentId) ? (documentId[0] ?? '') : (documentId ?? ''),
        );
        if (result.kind === 'ready') return response.json({ url: result.url });
        if (result.kind === 'closed')
          return response.status(423).json({ code: 'ORDER_DOCUMENT_ACCESS_CLOSED' });
        return response.status(404).json({ code: 'ORDER_DOCUMENT_NOT_FOUND' });
      } catch (error) {
        return next(error);
      }
    };

  const partnerList: RequestHandler = async (_request, response, next) => {
    try {
      const actor = response.locals.actor as Actor | undefined;
      if (!requireKind(actor, 'partner', response)) return;
      response.setHeader('Cache-Control', 'private, no-store');
      return response.json(await repository.partnerList(actor!));
    } catch (error) {
      return next(error);
    }
  };

  registerPermissionRoute(router, 'get', '/orders', 'orders.view', permissions, partnerList);
  registerPermissionRoute(
    router,
    'get',
    '/admin/orders/:id',
    'orders.view',
    permissions,
    detail('admin'),
  );
  registerPermissionRoute(
    router,
    'get',
    '/orders/:id',
    'orders.view',
    permissions,
    detail('partner'),
  );
  registerPermissionRoute(
    router,
    'get',
    '/admin/orders/:id/documents/:documentId/url',
    'orders.view',
    permissions,
    documentUrl('admin'),
  );
  registerPermissionRoute(
    router,
    'get',
    '/orders/:id/documents/:documentId/url',
    'orders.view',
    permissions,
    documentUrl('partner'),
  );

  return router;
}
