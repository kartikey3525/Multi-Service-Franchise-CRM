import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import { runAuditedMutation } from '../audit/audit.service.js';
import type { AuditRepository } from '../audit/audit.repository.js';
import type { Actor } from '../identity/actor.js';
import type { PermissionResolver } from '../identity/permissions.js';
import { registerApiRoute, registerPermissionRoute } from '../identity/permissions.js';
import { MongoosePlanRepository, type PlanDraftInput } from './plans.repository.js';

const idSchema = z.string().regex(/^[a-f\d]{24}$/iu);
const planShape = z.object({
  key: z
    .string()
    .trim()
    .toLowerCase()
    .min(2)
    .max(80)
    .regex(/^[a-z0-9_]+$/u),
  name: z.string().trim().min(1).max(160),
  tier: z.enum(['retailer', 'distributor', 'master_distributor']),
  priceMinPaise: z.number().int().safe().min(0),
  priceMaxPaise: z.number().int().safe().min(0),
  idQuota: z.number().int().safe().min(0).nullable(),
  gstRateBp: z.number().int().safe().min(0).max(100_000),
  features: z.record(z.string(), z.unknown()).optional(),
});
const planSchema = planShape.strict().refine((plan) => plan.priceMinPaise <= plan.priceMaxPaise, {
  path: ['priceMaxPaise'],
  message: 'Maximum price must be at least the minimum price',
});
const patchSchema = planShape
  .partial()
  .strict()
  .refine((plan) => Object.keys(plan).length > 0);

function requireAdmin(actor: Actor | undefined, response: Parameters<RequestHandler>[1]): boolean {
  if (!actor || actor.kind !== 'admin') {
    response.status(actor ? 403 : 401).json({
      code: actor ? 'FORBIDDEN' : 'UNAUTHENTICATED',
      message: actor ? 'Admin access is required.' : 'A valid session is required.',
    });
    return false;
  }
  return true;
}

export function createPlansRouter(
  permissions: PermissionResolver,
  audit: AuditRepository,
  repository = new MongoosePlanRepository(),
): Router {
  const router = Router();
  const listPublic: RequestHandler = async (_request, response, next) => {
    try {
      response.json({ items: await repository.listPublic() });
    } catch (error) {
      next(error);
    }
  };
  registerApiRoute(router, 'get', '/plans', { kind: 'public' }, listPublic);

  const listAdmin: RequestHandler = async (_request, response, next) => {
    try {
      const actor = response.locals.actor as Actor | undefined;
      if (!requireAdmin(actor, response)) return;
      response.json({ items: await repository.listDrafts() });
    } catch (error) {
      next(error);
    }
  };
  registerPermissionRoute(router, 'get', '/admin/plans', 'plans.view', permissions, listAdmin);

  const create: RequestHandler = async (request, response, next) => {
    try {
      const actor = response.locals.actor as Actor | undefined;
      if (!requireAdmin(actor, response)) return;
      const parsed = planSchema.safeParse(request.body);
      if (!parsed.success) {
        response.status(400).json({ code: 'INVALID_REQUEST', message: 'Plan values are invalid.' });
        return;
      }
      const result = await runAuditedMutation(
        audit,
        {
          actor: actor!,
          action: 'billing.plan.created',
          entity: 'plan',
          entityId: parsed.data.key,
          ...(request.ip ? { ip: request.ip } : {}),
        },
        async () => {
          const plan = await repository.createDraft(parsed.data as PlanDraftInput);
          return {
            result: plan,
            after: {
              key: plan.key,
              needsReview: plan.needsReview,
              active: plan.active,
              priceMinPaise: plan.priceMinPaise,
              priceMaxPaise: plan.priceMaxPaise,
              idQuota: plan.idQuota,
            },
          };
        },
      );
      response.status(201).json(result);
    } catch (error) {
      if (error instanceof Error && error.message.includes('duplicate key')) {
        response.status(409).json({ code: 'PLAN_KEY_EXISTS', message: 'Plan key already exists.' });
        return;
      }
      next(error);
    }
  };
  registerPermissionRoute(router, 'post', '/admin/plans', 'plans.manage', permissions, create);

  const update: RequestHandler = async (request, response, next) => {
    try {
      const actor = response.locals.actor as Actor | undefined;
      const id = idSchema.safeParse(request.params.id);
      const parsed = patchSchema.safeParse(request.body);
      if (!requireAdmin(actor, response)) return;
      if (!id.success || !parsed.success) {
        response.status(400).json({ code: 'INVALID_REQUEST', message: 'Plan update is invalid.' });
        return;
      }
      const before = await repository.find(id.data);
      if (!before) {
        response.status(404).json({ code: 'NOT_FOUND', message: 'Plan not found.' });
        return;
      }
      if (
        (parsed.data.priceMinPaise ?? before.priceMinPaise) >
        (parsed.data.priceMaxPaise ?? before.priceMaxPaise)
      ) {
        response.status(400).json({ code: 'INVALID_REQUEST', message: 'Price band is invalid.' });
        return;
      }
      const after = await runAuditedMutation(
        audit,
        {
          actor: actor!,
          action: 'billing.plan.updated',
          entity: 'plan',
          entityId: id.data,
          before: {
            key: before.key,
            priceMinPaise: before.priceMinPaise,
            priceMaxPaise: before.priceMaxPaise,
            idQuota: before.idQuota,
          },
          ...(request.ip ? { ip: request.ip } : {}),
        },
        async () => {
          const result = await repository.updateDraft(
            id.data,
            parsed.data as Partial<PlanDraftInput>,
          );
          return {
            result,
            ...(result
              ? {
                  after: {
                    key: result.key,
                    priceMinPaise: result.priceMinPaise,
                    priceMaxPaise: result.priceMaxPaise,
                    idQuota: result.idQuota,
                  },
                }
              : {}),
          };
        },
      );
      if (!after) {
        response.status(404).json({ code: 'NOT_FOUND', message: 'Plan not found.' });
        return;
      }
      response.json(after);
    } catch (error) {
      next(error);
    }
  };
  registerPermissionRoute(router, 'patch', '/admin/plans/:id', 'plans.manage', permissions, update);

  const archive: RequestHandler = async (request, response, next) => {
    try {
      const actor = response.locals.actor as Actor | undefined;
      const id = idSchema.safeParse(request.params.id);
      if (!requireAdmin(actor, response)) return;
      if (!id.success) {
        response.status(400).json({ code: 'INVALID_REQUEST', message: 'Plan ID is invalid.' });
        return;
      }
      const before = await repository.find(id.data);
      if (!before) {
        response.status(404).json({ code: 'NOT_FOUND', message: 'Plan not found.' });
        return;
      }
      const archived = await runAuditedMutation(
        audit,
        {
          actor: actor!,
          action: 'billing.plan.archived',
          entity: 'plan',
          entityId: id.data,
          before: { key: before.key, active: before.active, needsReview: before.needsReview },
          ...(request.ip ? { ip: request.ip } : {}),
        },
        async () => {
          const result = await repository.archiveDraft(id.data);
          return {
            result,
            ...(result
              ? {
                  after: {
                    key: result.key,
                    active: result.active,
                    needsReview: result.needsReview,
                  },
                }
              : {}),
          };
        },
      );
      if (!archived) {
        response.status(404).json({ code: 'NOT_FOUND', message: 'Plan not found.' });
        return;
      }
      response.json(archived);
    } catch (error) {
      next(error);
    }
  };
  registerPermissionRoute(
    router,
    'delete',
    '/admin/plans/:id',
    'plans.manage',
    permissions,
    archive,
  );

  return router;
}
