import { Router, type RequestHandler } from 'express';
import { Types } from 'mongoose';
import { z } from 'zod';
import type { AuditRepository } from '../audit/audit.repository.js';
import type { Actor } from '../identity/actor.js';
import type { PermissionResolver } from '../identity/permissions.js';
import { registerPermissionRoute } from '../identity/permissions.js';
import { MongoosePayoutBatchRepository } from './payout-batch.repository.js';

const batchSchema = z
  .object({
    requestIds: z
      .array(z.string().regex(/^[a-f\d]{24}$/iu))
      .min(1)
      .max(500),
  })
  .strict();
const paidSchema = z.object({ bankReference: z.string().trim().min(3).max(120) }).strict();

export function createAdminPayoutBatchRouter(
  permissions: PermissionResolver,
  audit: AuditRepository,
  repository: MongoosePayoutBatchRepository,
): Router {
  const router = Router();
  const actorFor = (response: import('express').Response) =>
    response.locals.actor as Actor | undefined;

  const candidates: RequestHandler = async (_request, response, next) => {
    try {
      const actor = actorFor(response);
      if (!actor || actor.kind !== 'admin')
        return response
          .status(actor ? 403 : 401)
          .json({ code: actor ? 'FORBIDDEN' : 'UNAUTHENTICATED' });
      const result = await repository.candidates(actor);
      response.setHeader('Cache-Control', 'private, no-store');
      return respond(result, response);
    } catch (error) {
      return next(error);
    }
  };
  registerPermissionRoute(
    router,
    'get',
    '/admin/payout-batches/requests',
    'payouts.view',
    permissions,
    candidates,
  );

  const create: RequestHandler = async (request, response, next) => {
    try {
      const actor = actorFor(response);
      if (!actor || actor.kind !== 'admin')
        return response
          .status(actor ? 403 : 401)
          .json({ code: actor ? 'FORBIDDEN' : 'UNAUTHENTICATED' });
      const parsed = batchSchema.safeParse(request.body);
      if (!parsed.success) return response.status(400).json({ code: 'INVALID_PAYOUT_BATCH' });
      const result = await repository.create(actor, parsed.data.requestIds);
      if (result.kind === 'created') {
        const batch = result.batch;
        await audit.append({
          actorUserId: new Types.ObjectId(actor.userId),
          action: 'commission.payout_batch.created',
          entity: 'payout_batch',
          entityId: String(batch.id),
          after: { status: batch.status, itemCount: batch.itemCount },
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
    '/admin/payout-batches',
    'payouts.manage',
    permissions,
    create,
  );

  const exportCsv: RequestHandler = async (request, response, next) => {
    try {
      const actor = actorFor(response);
      if (!actor || actor.kind !== 'admin')
        return response
          .status(actor ? 403 : 401)
          .json({ code: actor ? 'FORBIDDEN' : 'UNAUTHENTICATED' });
      const id = typeof request.params.id === 'string' ? request.params.id : '';
      const result = await repository.exportCsv(actor, id);
      if (result.kind === 'csv') {
        await audit.append({
          actorUserId: new Types.ObjectId(actor.userId),
          action: 'commission.payout_batch.exported',
          entity: 'payout_batch',
          entityId: result.batchId,
          after: { exported: true },
          ...(request.ip ? { ip: request.ip } : {}),
        });
        response.setHeader('Cache-Control', 'private, no-store');
        response.type('text/csv; charset=utf-8');
        response.setHeader(
          'Content-Disposition',
          `attachment; filename="payout-${result.batchId}.csv"`,
        );
        return response.send(result.csv);
      }
      response.setHeader('Cache-Control', 'private, no-store');
      return respond(result, response);
    } catch (error) {
      return next(error);
    }
  };
  registerPermissionRoute(
    router,
    'get',
    '/admin/payout-batches/:id/export.csv',
    'payouts.manage',
    permissions,
    exportCsv,
  );

  const paid: RequestHandler = async (request, response, next) => {
    try {
      const actor = actorFor(response);
      if (!actor || actor.kind !== 'admin')
        return response
          .status(actor ? 403 : 401)
          .json({ code: actor ? 'FORBIDDEN' : 'UNAUTHENTICATED' });
      const parsed = paidSchema.safeParse(request.body);
      if (!parsed.success) return response.status(400).json({ code: 'INVALID_PAYOUT_BATCH' });
      const id = typeof request.params.id === 'string' ? request.params.id : '';
      const result = await repository.markPaid(actor, id, parsed.data.bankReference);
      if (result.kind === 'paid') {
        await audit.append({
          actorUserId: new Types.ObjectId(actor.userId),
          action: 'commission.payout_batch.paid',
          entity: 'payout_batch',
          entityId: result.batchId,
          after: { status: 'paid' },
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
    '/admin/payout-batches/:id/paid',
    'payouts.manage',
    permissions,
    paid,
  );
  return router;
}

function respond(
  result:
    | Awaited<ReturnType<MongoosePayoutBatchRepository['candidates']>>
    | Awaited<ReturnType<MongoosePayoutBatchRepository['create']>>,
  response: import('express').Response,
) {
  switch (result.kind) {
    case 'ok':
      return response.json({ items: result.items });
    case 'created':
      return response.status(201).json({ batch: result.batch });
    case 'paid':
      return response.status(200).json({ batchId: result.batchId, status: 'paid' });
    case 'replay':
      return response.json({ batchId: result.batchId, status: 'paid', replayed: true });
    case 'closed':
      return response.status(423).json({ code: 'PAYOUT_BATCHES_CLOSED' });
    case 'forbidden':
      return response.status(403).json({ code: 'FORBIDDEN' });
    case 'not_found':
      return response.status(404).json({ code: 'PAYOUT_BATCH_NOT_FOUND' });
    case 'invalid':
      return response.status(400).json({ code: 'INVALID_PAYOUT_BATCH' });
    case 'conflict':
      return response.status(409).json({ code: 'PAYOUT_BATCH_CONFLICT' });
    case 'csv':
      response.setHeader('Cache-Control', 'private, no-store');
      response.type('text/csv; charset=utf-8');
      return response.send(result.csv);
    default:
      return response.status(500).json({ code: 'INTERNAL_ERROR' });
  }
}
