import { Router, type RequestHandler } from 'express';
import { Types } from 'mongoose';
import { z } from 'zod';
import { runAuditedMutation } from '../audit/audit.service.js';
import type { AuditRepository } from '../audit/audit.repository.js';
import type { Actor } from '../identity/actor.js';
import type { PermissionResolver } from '../identity/permissions.js';
import { registerPermissionRoute } from '../identity/permissions.js';
import { commissionScopes, commissionTypes } from './models.js';
import { MongooseCommissionAdminRepository, type CommissionRuleDraft } from './admin.repository.js';
import { previewCommissionRules } from './admin.logic.js';

const id = z.string().regex(/^[a-f\d]{24}$/iu);
const ruleShape = z
  .object({
    scope: z.enum(commissionScopes),
    serviceId: id.optional(),
    categoryId: id.optional(),
    planId: id.optional(),
    tier: z.enum(['retailer', 'distributor', 'master_distributor']).optional(),
    type: z.enum(commissionTypes),
    value: z.number().int().safe().min(0),
    uplineLevel: z.number().int().safe().min(0).max(20),
    priority: z.number().int().safe().default(0),
    validFrom: z.coerce.date().optional(),
    validTo: z.coerce.date().optional(),
  })
  .strict()
  .superRefine((value, context) => {
    const field =
      value.scope === 'service'
        ? 'serviceId'
        : value.scope === 'category'
          ? 'categoryId'
          : value.scope === 'plan'
            ? 'planId'
            : 'tier';
    if (!value[field])
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: [field],
        message: `A ${field} value is required for this scope`,
      });
    for (const selector of ['serviceId', 'categoryId', 'planId', 'tier'] as const) {
      if (selector !== field && value[selector])
        context.addIssue({
          code: z.ZodIssueCode.custom,
          path: [selector],
          message: 'Only the selector for this scope may be set',
        });
    }
    if (!Number.isSafeInteger(value.value))
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['value'],
        message: 'Value must be a safe integer',
      });
    if (value.validFrom && value.validTo && value.validTo <= value.validFrom)
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['validTo'],
        message: 'End must be after start',
      });
  });
const previewSchema = z
  .object({
    servicePricePaise: z.number().int().safe().min(0),
    serviceId: id.optional(),
    categoryId: id.optional(),
    planId: id.optional(),
    tier: z.enum(['retailer', 'distributor', 'master_distributor']),
    asOf: z.coerce.date().optional(),
  })
  .strict();

function admin(actor: Actor | undefined, response: Parameters<RequestHandler>[1]): actor is Actor {
  if (actor?.kind === 'admin') return true;
  response
    .status(actor ? 403 : 401)
    .json({ code: actor ? 'FORBIDDEN' : 'UNAUTHENTICATED', message: 'Admin access is required.' });
  return false;
}

export function createAdminCommissionsRouter(
  permissions: PermissionResolver,
  audit: AuditRepository,
  repository = new MongooseCommissionAdminRepository(),
): Router {
  const router = Router();
  const list: RequestHandler = async (_request, response, next) => {
    try {
      const actor = response.locals.actor as Actor | undefined;
      if (!admin(actor, response)) return;
      response.json({ items: await repository.list(actor) });
    } catch (error) {
      next(error);
    }
  };
  registerPermissionRoute(
    router,
    'get',
    '/admin/commission-rules',
    'commissions.view',
    permissions,
    list,
  );

  const create: RequestHandler = async (request, response, next) => {
    try {
      const actor = response.locals.actor as Actor | undefined;
      const parsed = ruleShape.safeParse(request.body);
      if (!admin(actor, response)) return;
      if (!parsed.success) {
        response
          .status(400)
          .json({ code: 'INVALID_REQUEST', message: 'Commission rule values are invalid.' });
        return;
      }
      const draft = {
        ...parsed.data,
        ...(parsed.data.serviceId ? { serviceId: new Types.ObjectId(parsed.data.serviceId) } : {}),
        ...(parsed.data.categoryId
          ? { categoryId: new Types.ObjectId(parsed.data.categoryId) }
          : {}),
        ...(parsed.data.planId ? { planId: new Types.ObjectId(parsed.data.planId) } : {}),
      } as unknown as CommissionRuleDraft;
      const saved = await runAuditedMutation(
        audit,
        {
          actor,
          action: 'commission.rule.draft.created',
          entity: 'commission_rule',
          entityId: 'new',
          ...(request.ip ? { ip: request.ip } : {}),
        },
        async () => {
          const result = await repository.create(actor, draft);
          return {
            result,
            after: {
              id: result.id,
              scope: result.scope,
              type: result.type,
              value: result.value,
              active: false,
            },
          };
        },
      );
      response.status(201).json(saved);
    } catch (error) {
      next(error);
    }
  };
  registerPermissionRoute(
    router,
    'post',
    '/admin/commission-rules',
    'commissions.manage',
    permissions,
    create,
  );

  const update: RequestHandler = async (request, response, next) => {
    try {
      const actor = response.locals.actor as Actor | undefined;
      const ruleId = id.safeParse(request.params.id);
      const parsed = ruleShape.safeParse(request.body);
      if (!admin(actor, response)) return;
      if (!ruleId.success || !parsed.success || !Object.keys(parsed.data).length) {
        response
          .status(400)
          .json({ code: 'INVALID_REQUEST', message: 'Commission rule update is invalid.' });
        return;
      }
      const existing = (await repository.list(actor)).find((item) => item.id === ruleId.data);
      if (!existing) {
        response.status(404).json({ code: 'NOT_FOUND', message: 'Commission rule not found.' });
        return;
      }
      const result = await runAuditedMutation(
        audit,
        {
          actor,
          action: 'commission.rule.draft.updated',
          entity: 'commission_rule',
          entityId: ruleId.data,
          before: {
            scope: existing.scope,
            type: existing.type,
            value: existing.value,
            active: false,
          },
          ...(request.ip ? { ip: request.ip } : {}),
        },
        async () => {
          const patch = {
            ...parsed.data,
            ...(parsed.data.serviceId
              ? { serviceId: new Types.ObjectId(parsed.data.serviceId) }
              : {}),
            ...(parsed.data.categoryId
              ? { categoryId: new Types.ObjectId(parsed.data.categoryId) }
              : {}),
            ...(parsed.data.planId ? { planId: new Types.ObjectId(parsed.data.planId) } : {}),
          } as unknown as Partial<CommissionRuleDraft>;
          const savedRule = await repository.update(actor, ruleId.data, patch);
          return {
            result: savedRule,
            after: savedRule
              ? {
                  scope: savedRule.scope,
                  type: savedRule.type,
                  value: savedRule.value,
                  active: false,
                }
              : {},
          };
        },
      );
      if (!result) {
        response.status(404).json({ code: 'NOT_FOUND', message: 'Commission rule not found.' });
        return;
      }
      response.json(result);
    } catch (error) {
      next(error);
    }
  };
  registerPermissionRoute(
    router,
    'patch',
    '/admin/commission-rules/:id',
    'commissions.manage',
    permissions,
    update,
  );

  const preview: RequestHandler = async (request, response, next) => {
    try {
      const actor = response.locals.actor as Actor | undefined;
      const parsed = previewSchema.safeParse(request.body);
      if (!admin(actor, response)) return;
      if (!parsed.success) {
        response
          .status(400)
          .json({ code: 'INVALID_REQUEST', message: 'Preview values are invalid.' });
        return;
      }
      const rules = await repository.previewCandidates(actor, parsed.data);
      const asOf = parsed.data.asOf ?? new Date();
      const previewRows = previewCommissionRules(rules, {
        ...parsed.data,
        asOf,
      });
      response.setHeader('cache-control', 'no-store');
      response.json({
        payable: false,
        source: 'draft_rules',
        servicePricePaise: parsed.data.servicePricePaise,
        asOf: asOf.toISOString(),
        tiers: parsed.data.tier,
        levels: previewRows,
      });
    } catch (error) {
      if (error instanceof RangeError && error.message === 'COMMISSION_PREVIEW_OVERFLOW') {
        response.status(400).json({
          code: 'INVALID_REQUEST',
          message: 'Preview estimate exceeds safe integer limits.',
        });
        return;
      }
      next(error);
    }
  };
  registerPermissionRoute(
    router,
    'post',
    '/admin/commission-rules/preview',
    'commissions.view',
    permissions,
    preview,
  );
  return router;
}
