import { Router, type RequestHandler, type Response, type Router as ExpressRouter } from 'express';
import { Types } from 'mongoose';
import { z } from 'zod';
import type { AuditRepository } from '../audit/audit.repository.js';
import { runAuditedMutation } from '../audit/audit.service.js';
import type { Actor } from '../identity/actor.js';
import type { PermissionResolver } from '../identity/permissions.js';
import { registerPermissionRoute } from '../identity/permissions.js';
import { MongooseRemindersRepository } from './reminders.repository.js';

const objectId = z.string().regex(/^[a-f\d]{24}$/iu);
const dateOnly = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/u)
  .refine((value) => {
    const parsed = new Date(`${value}T12:00:00.000Z`);
    return Number.isFinite(parsed.getTime()) && parsed.toISOString().startsWith(value);
  });
const createSchema = z
  .object({
    customerId: objectId,
    kind: z.string().trim().min(1).max(80),
    dueDate: dateOnly,
    message: z.string().trim().min(1).max(1_000),
  })
  .strict();
const rangeSchema = z.object({ from: dateOnly, through: dateOnly }).strict();
const idsSchema = z.object({ ids: z.array(objectId).max(100) }).strict();

function localMidnight(day: string) {
  return new Date(`${day}T00:00:00+05:30`);
}

function requirePartner(actor: Actor | undefined, response: Response) {
  if (actor?.kind !== 'partner' || !actor.partnerId || !Types.ObjectId.isValid(actor.partnerId)) {
    response
      .status(actor ? 403 : 401)
      .json({ code: actor ? 'PARTNER_REQUIRED' : 'UNAUTHENTICATED' });
    return false;
  }
  return true;
}

export function createPartnerRemindersRouter(
  permissions: PermissionResolver,
  audit: AuditRepository,
  repository = new MongooseRemindersRepository(),
): ExpressRouter {
  const router = Router();

  const list: RequestHandler = async (request, response, next) => {
    try {
      const actor = response.locals.actor as Actor | undefined;
      if (!requirePartner(actor, response)) return;
      const parsed = rangeSchema.safeParse(request.query);
      if (!parsed.success || parsed.data.through < parsed.data.from)
        return response.status(400).json({ code: 'INVALID_REMINDER_RANGE' });
      const from = localMidnight(parsed.data.from);
      const through = new Date(localMidnight(parsed.data.through).getTime() + 86_400_000);
      if (through.getTime() - from.getTime() > 93 * 86_400_000)
        return response.status(400).json({ code: 'REMINDER_RANGE_TOO_LARGE' });
      response.setHeader('Cache-Control', 'private, no-store');
      return response.json({ items: await repository.list(actor, from, through) });
    } catch (error) {
      return next(error);
    }
  };
  registerPermissionRoute(router, 'get', '/reminders', 'customers.view', permissions, list);

  const create: RequestHandler = async (request, response, next) => {
    try {
      const actor = response.locals.actor as Actor | undefined;
      if (!requirePartner(actor, response)) return;
      const parsed = createSchema.safeParse(request.body);
      if (!parsed.success) return response.status(400).json({ code: 'INVALID_REMINDER' });
      const authorizedActor = actor!;
      const id = new Types.ObjectId();
      const result = await runAuditedMutation(
        audit,
        {
          actor: authorizedActor,
          action: 'crm.reminder.created',
          entity: 'reminder',
          entityId: id.toHexString(),
          ...(request.ip ? { ip: request.ip } : {}),
        },
        async () => {
          const reminder = await repository.create(
            authorizedActor,
            {
              customerId: new Types.ObjectId(parsed.data.customerId),
              kind: parsed.data.kind,
              dueOn: localMidnight(parsed.data.dueDate),
              message: parsed.data.message,
            },
            id,
          );
          return {
            result: reminder,
            after: { dueOn: parsed.data.dueDate, hasMessage: true },
          };
        },
      );
      return response.status(201).json(result);
    } catch (error) {
      if (error instanceof Error && error.message === 'REMINDER_CUSTOMER_NOT_FOUND')
        return response.status(404).json({ code: 'REMINDER_CUSTOMER_NOT_FOUND' });
      if (error && typeof error === 'object' && 'code' in error && error.code === 11000)
        return response.status(409).json({ code: 'REMINDER_ALREADY_EXISTS' });
      return next(error);
    }
  };
  registerPermissionRoute(router, 'post', '/reminders', 'customers.manage', permissions, create);

  const complete: RequestHandler = async (request, response, next) => {
    try {
      const actor = response.locals.actor as Actor | undefined;
      if (!requirePartner(actor, response)) return;
      const id = objectId.safeParse(request.params.id);
      if (!id.success) return response.status(400).json({ code: 'INVALID_REMINDER_ID' });
      const authorizedActor = actor!;
      const result = await runAuditedMutation(
        audit,
        {
          actor: authorizedActor,
          action: 'crm.reminder.completed',
          entity: 'reminder',
          entityId: id.data,
          ...(request.ip ? { ip: request.ip } : {}),
        },
        async () => {
          const reminder = await repository.complete(authorizedActor, id.data);
          if (!reminder) throw new Error('REMINDER_NOT_FOUND');
          return { result: reminder, after: { completed: true } };
        },
      );
      return response.json(result);
    } catch (error) {
      if (error instanceof Error && error.message === 'REMINDER_NOT_FOUND')
        return response.status(404).json({ code: 'REMINDER_NOT_FOUND' });
      return next(error);
    }
  };
  registerPermissionRoute(
    router,
    'post',
    '/reminders/:id/complete',
    'customers.manage',
    permissions,
    complete,
  );

  const notifications: RequestHandler = async (_request, response, next) => {
    try {
      const actor = response.locals.actor as Actor | undefined;
      if (!requirePartner(actor, response)) return;
      response.setHeader('Cache-Control', 'private, no-store');
      return response.json({ items: await repository.notifications(actor) });
    } catch (error) {
      return next(error);
    }
  };
  registerPermissionRoute(
    router,
    'get',
    '/reminders/notifications',
    'customers.view',
    permissions,
    notifications,
  );

  const readNotifications: RequestHandler = async (request, response, next) => {
    try {
      const actor = response.locals.actor as Actor | undefined;
      if (!requirePartner(actor, response)) return;
      const parsed = idsSchema.safeParse(request.body);
      if (!parsed.success)
        return response.status(400).json({ code: 'INVALID_REMINDER_NOTIFICATION_IDS' });
      await repository.markNotificationsRead(actor, parsed.data.ids);
      return response.status(204).end();
    } catch (error) {
      return next(error);
    }
  };
  registerPermissionRoute(
    router,
    'post',
    '/reminders/notifications/read',
    'customers.view',
    permissions,
    readNotifications,
  );
  return router;
}
