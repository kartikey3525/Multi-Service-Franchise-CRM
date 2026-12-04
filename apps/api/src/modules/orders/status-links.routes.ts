import { Router, type RequestHandler, type Router as ExpressRouter } from 'express';
import { Types } from 'mongoose';
import { z } from 'zod';
import type { AuditRepository } from '../audit/audit.repository.js';
import { runAuditedMutation } from '../audit/audit.service.js';
import type { Actor } from '../identity/actor.js';
import type { PermissionResolver } from '../identity/permissions.js';
import { registerApiRoute, registerPermissionRoute } from '../identity/permissions.js';
import { MongooseCustomerStatusLinksRepository } from './status-links.repository.js';

const id = z.string().regex(/^[a-f\d]{24}$/iu);
const token = z.string().regex(/^[A-Za-z0-9_-]{43}$/u);
const generateBody = z
  .object({
    sharedOutputDocumentIds: z.array(id).max(50).default([]),
  })
  .strict();
const lookupBody = z.object({ token }).strict();

function partnerActor(actor: Actor | undefined, response: import('express').Response) {
  if (actor?.kind !== 'partner' || !Types.ObjectId.isValid(actor.userId)) {
    response
      .status(actor ? 403 : 401)
      .json({ code: actor ? 'PARTNER_REQUIRED' : 'UNAUTHENTICATED' });
    return false;
  }
  return true;
}

function noStore(response: import('express').Response) {
  response.setHeader('Cache-Control', 'private, no-store');
  response.setHeader('Referrer-Policy', 'no-referrer');
  response.setHeader('X-Robots-Tag', 'noindex, nofollow');
}

export function createCustomerStatusLinksRouter(
  permissions: PermissionResolver,
  audit: AuditRepository,
  repository: MongooseCustomerStatusLinksRepository,
  appBaseUrl: string,
): ExpressRouter {
  const router = Router();

  const management: RequestHandler = async (request, response, next) => {
    try {
      const actor = response.locals.actor as Actor | undefined;
      if (!partnerActor(actor, response)) return;
      const parsedId = id.safeParse(request.params.id);
      if (!parsedId.success) return response.status(404).json({ code: 'ORDER_NOT_FOUND' });
      noStore(response);
      const result = await repository.management(actor!, parsedId.data);
      if (result.kind === 'not_found')
        return response.status(404).json({ code: 'ORDER_NOT_FOUND' });
      if (result.kind === 'closed')
        return response.status(423).json({ code: 'CUSTOMER_STATUS_LINKS_CLOSED' });
      return response.json(result);
    } catch (error) {
      return next(error);
    }
  };
  registerPermissionRoute(
    router,
    'get',
    '/orders/:id/customer-status-link',
    'orders.status_link.manage',
    permissions,
    management,
  );

  const generate: RequestHandler = async (request, response, next) => {
    try {
      const actor = response.locals.actor as Actor | undefined;
      if (!partnerActor(actor, response)) return;
      const parsedId = id.safeParse(request.params.id);
      const parsedBody = generateBody.safeParse(request.body);
      if (!parsedId.success) return response.status(404).json({ code: 'ORDER_NOT_FOUND' });
      if (!parsedBody.success)
        return response.status(400).json({ code: 'INVALID_STATUS_LINK_REQUEST' });
      noStore(response);
      const result = await runAuditedMutation(
        audit,
        {
          actor: actor!,
          action: 'order.customer_status_link.generated',
          entity: 'order',
          entityId: parsedId.data,
          ...(request.ip ? { ip: request.ip } : {}),
        },
        async () => {
          const value = await repository.generate(
            actor!,
            parsedId.data,
            parsedBody.data.sharedOutputDocumentIds,
          );
          return {
            result: value,
            ...(value.kind === 'generated'
              ? {
                  after: {
                    generation: value.generation,
                    expiresAt: value.expiresAt,
                    sharedOutputCount: value.sharedOutputCount,
                  },
                }
              : {}),
          };
        },
      );
      if (result.kind === 'closed')
        return response.status(423).json({ code: 'CUSTOMER_STATUS_LINKS_CLOSED' });
      if (result.kind === 'not_found')
        return response.status(404).json({ code: 'ORDER_NOT_FOUND' });
      if (result.kind === 'invalid_documents')
        return response.status(422).json({ code: 'OUTPUT_DOCUMENTS_NOT_SHAREABLE' });
      if (result.kind !== 'generated')
        return response.status(500).json({ code: 'STATUS_LINK_FAILED' });
      const root = appBaseUrl.replace(/\/$/u, '');
      return response.status(201).json({
        kind: 'generated',
        url: `${root}/status#${result.token}`,
        expiresAt: result.expiresAt.toISOString(),
        generation: result.generation,
        sharedOutputCount: result.sharedOutputCount,
      });
    } catch (error) {
      return next(error);
    }
  };
  registerPermissionRoute(
    router,
    'post',
    '/orders/:id/customer-status-link',
    'orders.status_link.manage',
    permissions,
    generate,
  );

  const revoke: RequestHandler = async (request, response, next) => {
    try {
      const actor = response.locals.actor as Actor | undefined;
      if (!partnerActor(actor, response)) return;
      const parsedId = id.safeParse(request.params.id);
      if (!parsedId.success) return response.status(404).json({ code: 'ORDER_NOT_FOUND' });
      noStore(response);
      const result = await runAuditedMutation(
        audit,
        {
          actor: actor!,
          action: 'order.customer_status_link.revoked',
          entity: 'order',
          entityId: parsedId.data,
          ...(request.ip ? { ip: request.ip } : {}),
        },
        async () => ({ result: await repository.revoke(actor!, parsedId.data) }),
      );
      if (result.kind === 'closed')
        return response.status(423).json({ code: 'CUSTOMER_STATUS_LINKS_CLOSED' });
      if (result.kind === 'not_found')
        return response.status(404).json({ code: 'ORDER_NOT_FOUND' });
      return response.json({ kind: 'revoked' });
    } catch (error) {
      return next(error);
    }
  };
  registerPermissionRoute(
    router,
    'post',
    '/orders/:id/customer-status-link/revoke',
    'orders.status_link.manage',
    permissions,
    revoke,
  );

  const lookup: RequestHandler = async (request, response, next) => {
    try {
      const parsed = lookupBody.safeParse(request.body);
      noStore(response);
      if (!parsed.success) return response.status(404).json({ code: 'STATUS_NOT_AVAILABLE' });
      const result = await repository.view(parsed.data.token);
      if (result.kind === 'unavailable')
        return response.status(404).json({ code: 'STATUS_NOT_AVAILABLE' });
      return response.json(result);
    } catch (error) {
      return next(error);
    }
  };
  registerApiRoute(router, 'post', '/public/order-status/view', { kind: 'public' }, lookup);

  const download: RequestHandler = async (request, response, next) => {
    try {
      const parsed = lookupBody.safeParse(request.body);
      const parsedId = id.safeParse(request.params.documentId);
      noStore(response);
      if (!parsed.success || !parsedId.success)
        return response.status(404).json({ code: 'STATUS_NOT_AVAILABLE' });
      const result = await repository.documentUrl(parsed.data.token, parsedId.data);
      if (result.kind === 'unavailable')
        return response.status(404).json({ code: 'STATUS_NOT_AVAILABLE' });
      return response.json({ url: result.url, expiresInSeconds: 120 });
    } catch (error) {
      return next(error);
    }
  };
  registerApiRoute(
    router,
    'post',
    '/public/order-status/documents/:documentId/url',
    { kind: 'public' },
    download,
  );

  return router;
}
