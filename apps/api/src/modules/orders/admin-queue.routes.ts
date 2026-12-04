import { Router, type RequestHandler, type Router as ExpressRouter } from 'express';
import { Types } from 'mongoose';
import { z } from 'zod';
import type { AuditRepository } from '../audit/audit.repository.js';
import { runAuditedMutation } from '../audit/audit.service.js';
import type { Actor } from '../identity/actor.js';
import type { PermissionResolver } from '../identity/permissions.js';
import { registerPermissionRoute } from '../identity/permissions.js';
import { MongooseOrderQueueRepository } from './queue.repository.js';

const id = z.string().regex(/^[a-f\d]{24}$/iu);
const listQuery = z
  .object({
    status: z
      .enum(['submitted', 'assigned', 'in_process', 'query', 'completed', 'rejected', 'cancelled'])
      .optional(),
    serviceId: id.optional(),
    partnerId: id.optional(),
    assignedTo: z.union([id, z.literal('unassigned')]).optional(),
    page: z.coerce.number().int().min(1).default(1),
    pageSize: z.coerce.number().int().min(1).max(100).default(25),
  })
  .strict();
const manualAssignment = z.object({ userId: id }).strict();

function adminActor(actor: Actor | undefined, response: import('express').Response) {
  if (actor?.kind !== 'admin' || !Types.ObjectId.isValid(actor.userId)) {
    response.status(actor ? 403 : 401).json({ code: actor ? 'ADMIN_REQUIRED' : 'UNAUTHENTICATED' });
    return false;
  }
  return true;
}

export function createAdminOrderQueueRouter(
  permissions: PermissionResolver,
  audit: AuditRepository,
  repository = new MongooseOrderQueueRepository(),
): ExpressRouter {
  const router = Router();
  const list: RequestHandler = async (request, response, next) => {
    try {
      const actor = response.locals.actor as Actor | undefined;
      if (!adminActor(actor, response)) return;
      const parsed = listQuery.safeParse(request.query);
      if (!parsed.success) return response.status(400).json({ code: 'INVALID_ORDER_FILTERS' });
      response.setHeader('Cache-Control', 'private, no-store');
      return response.json(
        await repository.list(actor!, {
          page: parsed.data.page,
          pageSize: parsed.data.pageSize,
          ...(parsed.data.status ? { status: parsed.data.status } : {}),
          ...(parsed.data.serviceId ? { serviceId: parsed.data.serviceId } : {}),
          ...(parsed.data.partnerId ? { partnerId: parsed.data.partnerId } : {}),
          ...(parsed.data.assignedTo ? { assignedTo: parsed.data.assignedTo } : {}),
        }),
      );
    } catch (error) {
      return next(error);
    }
  };
  registerPermissionRoute(router, 'get', '/admin/orders', 'orders.view', permissions, list);

  const assign =
    (mode: 'manual' | 'round_robin'): RequestHandler =>
    async (request, response, next) => {
      try {
        const actor = response.locals.actor as Actor | undefined;
        if (!adminActor(actor, response)) return;
        const orderId = id.safeParse(request.params.id);
        if (!orderId.success) return response.status(400).json({ code: 'INVALID_ORDER_ID' });
        let userId: string | undefined;
        if (mode === 'manual') {
          const parsed = manualAssignment.safeParse(request.body);
          if (!parsed.success)
            return response.status(400).json({ code: 'INVALID_ORDER_ASSIGNMENT' });
          userId = parsed.data.userId;
        }
        const mutation = await runAuditedMutation(
          audit,
          {
            actor: actor!,
            action: `order.assignment.${mode}`,
            entity: 'order',
            entityId: orderId.data,
            ...(request.ip ? { ip: request.ip } : {}),
          },
          async () => {
            const result = await repository.assign(actor!, orderId.data, userId, mode);
            return {
              result,
              ...(result.kind === 'assigned'
                ? { after: { assignedTo: result.item?.assignedTo, mode } }
                : {}),
            };
          },
        );
        if (mutation.kind === 'invalid')
          return response.status(400).json({ code: 'INVALID_ORDER_ASSIGNMENT' });
        if (mutation.kind === 'closed')
          return response.status(423).json({ code: 'ORDER_ASSIGNMENT_CLOSED' });
        if (mutation.kind === 'ineligible')
          return response.status(422).json({ code: 'PROCESSOR_NOT_ELIGIBLE' });
        if (mutation.kind === 'not_found')
          return response.status(404).json({ code: 'ORDER_NOT_ASSIGNABLE' });
        return response.status(mutation.kind === 'replay' ? 200 : 200).json(mutation);
      } catch (error) {
        return next(error);
      }
    };
  registerPermissionRoute(
    router,
    'post',
    '/admin/orders/:id/assign',
    'orders.assign',
    permissions,
    assign('manual'),
  );
  registerPermissionRoute(
    router,
    'post',
    '/admin/orders/:id/assign-round-robin',
    'orders.assign',
    permissions,
    assign('round_robin'),
  );
  return router;
}
