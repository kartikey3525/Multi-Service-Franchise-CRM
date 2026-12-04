import { Router, type RequestHandler, type Response, type Router as ExpressRouter } from 'express';
import { Types } from 'mongoose';
import { z } from 'zod';
import type { AuditRepository } from '../audit/audit.repository.js';
import { runAuditedMutation } from '../audit/audit.service.js';
import type { Actor } from '../identity/actor.js';
import type { PermissionResolver } from '../identity/permissions.js';
import { registerPermissionRoute } from '../identity/permissions.js';
import { leadStages } from './models.js';
import { MongooseLeadsRepository } from './leads.repository.js';

const objectId = z.string().regex(/^[a-f\d]{24}$/iu);
const dateTime = z
  .string()
  .datetime({ offset: true })
  .transform((value) => new Date(value));
const createSchema = z
  .object({
    source: z.string().trim().max(80).default('manual'),
    name: z.string().trim().min(1).max(160),
    mobile: z
      .string()
      .trim()
      .regex(/^\+?[0-9][0-9\s().-]{6,30}$/u),
    email: z.string().trim().email().max(320).optional(),
    serviceId: objectId.optional(),
    ownerUserId: objectId.optional(),
    nextFollowupAt: dateTime.optional(),
    notes: z.string().trim().max(4_000).optional(),
  })
  .strict();
const updateSchema = z
  .object({
    stage: z.enum(leadStages).optional(),
    ownerUserId: objectId.nullable().optional(),
    nextFollowupAt: dateTime.nullable().optional(),
    notes: z.string().trim().max(4_000).nullable().optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0);
const activitySchema = z
  .object({
    type: z.enum(['call', 'visit', 'message', 'note']),
    note: z.string().trim().min(1).max(4_000),
    at: dateTime.optional(),
  })
  .strict();
const filterSchema = z
  .object({
    stage: z.enum(leadStages).optional(),
    ownerUserId: objectId.optional(),
    q: z.string().trim().max(120).optional(),
  })
  .strict();

function requirePartner(
  actor: Actor | undefined,
  response: Response,
): actor is Actor & { partnerId: string } {
  if (actor?.kind !== 'partner' || !actor.partnerId || !Types.ObjectId.isValid(actor.partnerId)) {
    response
      .status(actor ? 403 : 401)
      .json({ code: actor ? 'PARTNER_REQUIRED' : 'UNAUTHENTICATED' });
    return false;
  }
  return true;
}

export function createPartnerLeadsRouter(
  permissions: PermissionResolver,
  audit: AuditRepository,
  repository = new MongooseLeadsRepository(),
): ExpressRouter {
  const router = Router();
  const staff: RequestHandler = async (_request, response, next) => {
    try {
      const actor = response.locals.actor as Actor | undefined;
      if (!requirePartner(actor, response)) return;
      return response.json({ items: await repository.staff(actor) });
    } catch (error) {
      return next(error);
    }
  };
  registerPermissionRoute(router, 'get', '/leads/staff', 'leads.view', permissions, staff);

  const list: RequestHandler = async (request, response, next) => {
    try {
      const actor = response.locals.actor as Actor | undefined;
      if (!requirePartner(actor, response)) return;
      const filters = filterSchema.safeParse(request.query);
      if (!filters.success) return response.status(400).json({ code: 'INVALID_LEAD_FILTER' });
      return response.json({ items: await repository.list(actor, filters.data) });
    } catch (error) {
      return next(error);
    }
  };
  registerPermissionRoute(router, 'get', '/leads', 'leads.view', permissions, list);

  const create: RequestHandler = async (request, response, next) => {
    try {
      const actor = response.locals.actor as Actor | undefined;
      if (!requirePartner(actor, response)) return;
      const parsed = createSchema.safeParse(request.body);
      if (!parsed.success) return response.status(400).json({ code: 'INVALID_LEAD' });
      const input = {
        source: parsed.data.source,
        name: parsed.data.name,
        mobile: parsed.data.mobile,
        ...(parsed.data.email ? { email: parsed.data.email.toLowerCase() } : {}),
        ...(parsed.data.serviceId ? { serviceId: new Types.ObjectId(parsed.data.serviceId) } : {}),
        ...(parsed.data.ownerUserId
          ? { ownerUserId: new Types.ObjectId(parsed.data.ownerUserId) }
          : {}),
        ...(parsed.data.nextFollowupAt ? { nextFollowupAt: parsed.data.nextFollowupAt } : {}),
        ...(parsed.data.notes ? { notes: parsed.data.notes } : {}),
      };
      const id = new Types.ObjectId();
      const result = await runAuditedMutation(
        audit,
        {
          actor,
          action: 'lead.created',
          entity: 'lead',
          entityId: id.toHexString(),
          ...(request.ip ? { ip: request.ip } : {}),
        },
        async () => {
          const lead = await repository.create(actor, input, id);
          return {
            result: lead,
            after: {
              stage: lead.stage,
              hasOwner: Boolean(lead.ownerUserId),
              hasFollowup: Boolean(lead.nextFollowupAt),
            },
          };
        },
      );
      return response.status(201).json(result);
    } catch (error) {
      if (error instanceof Error && error.message === 'LEAD_OWNER_NOT_ELIGIBLE')
        return response.status(400).json({ code: 'INVALID_LEAD_OWNER' });
      return next(error);
    }
  };
  registerPermissionRoute(router, 'post', '/leads', 'leads.manage', permissions, create);

  const convert: RequestHandler = async (request, response, next) => {
    try {
      const actor = response.locals.actor as Actor | undefined;
      if (!requirePartner(actor, response)) return;
      const id = objectId.safeParse(request.params.id);
      if (
        !id.success ||
        !z
          .object({})
          .strict()
          .safeParse(request.body ?? {}).success
      )
        return response.status(400).json({ code: 'INVALID_LEAD_CONVERSION' });
      const result = await runAuditedMutation(
        audit,
        {
          actor,
          action: 'lead.converted',
          entity: 'lead',
          entityId: id.data,
          ...(request.ip ? { ip: request.ip } : {}),
        },
        async () => {
          const customer = await repository.convertToCustomer(actor, id.data);
          return { result: { leadId: id.data, customer }, after: { converted: true } };
        },
      );
      return response.json(result);
    } catch (error) {
      if (error instanceof Error && error.message === 'LEAD_NOT_FOUND')
        return response.status(404).json({ code: 'LEAD_NOT_FOUND' });
      if (error instanceof Error && error.message === 'LEAD_CUSTOMER_LINK_INVALID')
        return response.status(409).json({ code: 'LEAD_CONVERSION_CONFLICT' });
      return next(error);
    }
  };
  registerPermissionRoute(
    router,
    'post',
    '/leads/:id/convert',
    'leads.manage',
    permissions,
    convert,
  );

  const update: RequestHandler = async (request, response, next) => {
    try {
      const actor = response.locals.actor as Actor | undefined;
      if (!requirePartner(actor, response)) return;
      const id = objectId.safeParse(request.params.id);
      const parsed = updateSchema.safeParse(request.body);
      if (!id.success || !parsed.success)
        return response.status(400).json({ code: 'INVALID_LEAD_UPDATE' });
      const input = {
        ...(parsed.data.stage !== undefined ? { stage: parsed.data.stage } : {}),
        ...(parsed.data.ownerUserId !== undefined
          ? {
              ownerUserId:
                parsed.data.ownerUserId === null
                  ? null
                  : new Types.ObjectId(parsed.data.ownerUserId),
            }
          : {}),
        ...(parsed.data.nextFollowupAt !== undefined
          ? { nextFollowupAt: parsed.data.nextFollowupAt }
          : {}),
        ...(parsed.data.notes !== undefined ? { notes: parsed.data.notes } : {}),
      };
      const result = await runAuditedMutation(
        audit,
        {
          actor,
          action: 'lead.updated',
          entity: 'lead',
          entityId: id.data,
          ...(request.ip ? { ip: request.ip } : {}),
        },
        async () => {
          const lead = await repository.update(actor, id.data, input);
          if (!lead) throw new Error('LEAD_NOT_FOUND');
          return {
            result: lead,
            after: {
              stage: lead.stage,
              hasOwner: Boolean(lead.ownerUserId),
              hasFollowup: Boolean(lead.nextFollowupAt),
            },
          };
        },
      );
      return response.json(result);
    } catch (error) {
      if (error instanceof Error && error.message === 'LEAD_NOT_FOUND')
        return response.status(404).json({ code: 'LEAD_NOT_FOUND' });
      if (error instanceof Error && error.message === 'LEAD_OWNER_NOT_ELIGIBLE')
        return response.status(400).json({ code: 'INVALID_LEAD_OWNER' });
      return next(error);
    }
  };
  registerPermissionRoute(router, 'patch', '/leads/:id', 'leads.manage', permissions, update);

  const activities: RequestHandler = async (request, response, next) => {
    try {
      const actor = response.locals.actor as Actor | undefined;
      if (!requirePartner(actor, response)) return;
      const id = objectId.safeParse(request.params.id);
      if (!id.success) return response.status(400).json({ code: 'INVALID_LEAD_ID' });
      const items = await repository.activities(actor, id.data);
      return items
        ? response.json({ items })
        : response.status(404).json({ code: 'LEAD_NOT_FOUND' });
    } catch (error) {
      return next(error);
    }
  };
  registerPermissionRoute(
    router,
    'get',
    '/leads/:id/activities',
    'leads.view',
    permissions,
    activities,
  );

  const addActivity: RequestHandler = async (request, response, next) => {
    try {
      const actor = response.locals.actor as Actor | undefined;
      if (!requirePartner(actor, response)) return;
      const id = objectId.safeParse(request.params.id);
      const parsed = activitySchema.safeParse(request.body);
      if (!id.success || !parsed.success)
        return response.status(400).json({ code: 'INVALID_LEAD_ACTIVITY' });
      const result = await runAuditedMutation(
        audit,
        {
          actor,
          action: 'lead.activity_added',
          entity: 'lead',
          entityId: id.data,
          ...(request.ip ? { ip: request.ip } : {}),
        },
        async () => {
          const item = await repository.addActivity(actor, id.data, {
            type: parsed.data.type,
            note: parsed.data.note,
            at: parsed.data.at ?? new Date(),
          });
          if (!item) throw new Error('LEAD_NOT_FOUND');
          return { result: item, after: { activityType: item.type } };
        },
      );
      return response.status(201).json(result);
    } catch (error) {
      if (error instanceof Error && error.message === 'LEAD_NOT_FOUND')
        return response.status(404).json({ code: 'LEAD_NOT_FOUND' });
      return next(error);
    }
  };
  registerPermissionRoute(
    router,
    'post',
    '/leads/:id/activities',
    'leads.manage',
    permissions,
    addActivity,
  );
  return router;
}
