import { Router, type RequestHandler } from 'express';
import { Types } from 'mongoose';
import { z } from 'zod';
import type { AuditRepository } from '../audit/audit.repository.js';
import type { Actor } from '../identity/actor.js';
import type { PermissionResolver } from '../identity/permissions.js';
import { registerPermissionRoute } from '../identity/permissions.js';
import { MongoosePayoutRepository } from './payout.repository.js';

const amountSchema = z.object({ amountPaise: z.number().int().safe().positive() }).strict();

export function createPartnerPayoutRouter(
  permissions: PermissionResolver,
  audit: AuditRepository,
  repository: MongoosePayoutRepository,
): Router {
  const router = Router();
  const list: RequestHandler = async (_request, response, next) => {
    try {
      const actor = response.locals.actor as Actor | undefined;
      if (!actor || actor.kind !== 'partner')
        return response
          .status(actor ? 403 : 401)
          .json({ code: actor ? 'FORBIDDEN' : 'UNAUTHENTICATED' });
      const result = await repository.list(actor);
      response.setHeader('Cache-Control', 'private, no-store');
      return respond(result, response);
    } catch (error) {
      return next(error);
    }
  };
  registerPermissionRoute(router, 'get', '/payout-requests', 'payouts.view', permissions, list);

  const create: RequestHandler = async (request, response, next) => {
    try {
      const actor = response.locals.actor as Actor | undefined;
      if (!actor || actor.kind !== 'partner')
        return response
          .status(actor ? 403 : 401)
          .json({ code: actor ? 'FORBIDDEN' : 'UNAUTHENTICATED' });
      const parsed = amountSchema.safeParse(request.body);
      if (!parsed.success) return response.status(400).json({ code: 'INVALID_PAYOUT_REQUEST' });
      const key = request.header('idempotency-key') ?? '';
      const result = await repository.create(actor, parsed.data.amountPaise, key);
      if (result.kind === 'created') {
        await audit.append({
          actorUserId: new Types.ObjectId(actor.userId),
          action: 'commission.payout_request.created',
          entity: 'payout_request',
          entityId: result.request.id,
          after: { amountPaise: result.request.amountPaise, status: 'requested' },
          ...(request.ip ? { ip: request.ip } : {}),
        });
      }
      response.setHeader('Cache-Control', 'private, no-store');
      return respond(result, response);
    } catch (error) {
      return next(error);
    }
  };
  registerPermissionRoute(
    router,
    'post',
    '/payout-requests',
    'payouts.manage',
    permissions,
    create,
  );
  return router;
}

function respond(
  result:
    | Awaited<ReturnType<MongoosePayoutRepository['list']>>
    | Awaited<ReturnType<MongoosePayoutRepository['create']>>,
  response: import('express').Response,
) {
  switch (result.kind) {
    case 'ok':
      return response.json({ items: result.items, availablePaise: result.availablePaise });
    case 'created':
      return response
        .status(201)
        .json({ request: result.request, availablePaise: result.availablePaise });
    case 'replay':
      return response.json({
        request: result.request,
        availablePaise: result.availablePaise,
        replayed: true,
      });
    case 'closed':
      return response.status(423).json({ code: 'PAYOUT_REQUESTS_CLOSED' });
    case 'forbidden':
      return response.status(403).json({ code: 'FORBIDDEN' });
    case 'not_found':
      return response.status(404).json({ code: 'PAYOUT_SCOPE_UNAVAILABLE' });
    case 'invalid':
      return response.status(400).json({ code: 'INVALID_PAYOUT_REQUEST' });
    case 'insufficient':
      return response.status(422).json({ code: 'PAYOUT_INSUFFICIENT_AVAILABLE' });
    case 'conflict':
      return response.status(409).json({ code: 'IDEMPOTENCY_CONFLICT' });
  }
}
