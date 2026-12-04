import { Router, type RequestHandler, type Router as ExpressRouter } from 'express';
import { z } from 'zod';
import type { AuditRepository } from '../audit/audit.repository.js';
import { runAuditedMutation } from '../audit/audit.service.js';
import type { Actor } from '../identity/actor.js';
import type { PermissionResolver } from '../identity/permissions.js';
import { registerPermissionRoute } from '../identity/permissions.js';
import { MongooseOrderNotificationRepository } from './order-notifications.js';

const idsSchema = z.object({ ids: z.array(z.string().regex(/^[a-f\d]{24}$/iu)).max(100) }).strict();
const templateSchema = z
  .object({
    subject: z.string().trim().min(1).max(180),
    body: z.string().trim().min(1).max(4_000),
    inAppTitle: z.string().trim().min(1).max(160),
    inAppBody: z.string().trim().min(1).max(500),
    enabled: z.boolean(),
  })
  .strict();

export function createOrderNotificationsRouter(
  permissions: PermissionResolver,
  audit: AuditRepository,
  repository = new MongooseOrderNotificationRepository(),
): ExpressRouter {
  const router = Router();
  const inbox: RequestHandler = async (_request, response, next) => {
    try {
      const actor = response.locals.actor as Actor | undefined;
      if (!actor) return response.status(401).json({ code: 'UNAUTHENTICATED' });
      response.setHeader('Cache-Control', 'private, no-store');
      return response.json({ items: await repository.list(actor) });
    } catch (error) {
      return next(error);
    }
  };
  registerPermissionRoute(router, 'get', '/notifications', 'orders.view', permissions, inbox);

  const markRead: RequestHandler = async (request, response, next) => {
    try {
      const actor = response.locals.actor as Actor | undefined;
      const parsed = idsSchema.safeParse(request.body);
      if (!actor) return response.status(401).json({ code: 'UNAUTHENTICATED' });
      if (!parsed.success) return response.status(400).json({ code: 'INVALID_NOTIFICATION_IDS' });
      await repository.markRead(actor, parsed.data.ids);
      return response.status(204).end();
    } catch (error) {
      return next(error);
    }
  };
  registerPermissionRoute(
    router,
    'post',
    '/notifications/read',
    'orders.view',
    permissions,
    markRead,
  );

  const listTemplates: RequestHandler = async (_request, response, next) => {
    try {
      return response.json({ items: await repository.templates() });
    } catch (error) {
      return next(error);
    }
  };
  registerPermissionRoute(
    router,
    'get',
    '/admin/order-notification-templates',
    'settings.manage',
    permissions,
    listTemplates,
  );

  const updateTemplate: RequestHandler = async (request, response, next) => {
    try {
      const actor = response.locals.actor as Actor | undefined;
      const rawKey = request.params.key;
      const key = Array.isArray(rawKey) ? rawKey[0] : rawKey;
      const parsed = templateSchema.safeParse(request.body);
      if (actor?.kind !== 'admin')
        return response
          .status(actor ? 403 : 401)
          .json({ code: actor ? 'ADMIN_REQUIRED' : 'UNAUTHENTICATED' });
      if (
        !key ||
        !/^order_(submitted|assigned|start|query_raised|query_answered|complete|reject|cancel|refunded)$/u.test(
          key,
        ) ||
        !parsed.success
      )
        return response.status(400).json({ code: 'INVALID_NOTIFICATION_TEMPLATE' });
      const before = (await repository.templates()).find((item) => item.key === key);
      if (!before) return response.status(404).json({ code: 'NOTIFICATION_TEMPLATE_NOT_FOUND' });
      const result = await runAuditedMutation(
        audit,
        {
          actor,
          action: 'notifications.order_template.updated',
          entity: 'email_template',
          entityId: key,
          before: { enabled: before.enabled },
          ...(request.ip ? { ip: request.ip } : {}),
        },
        async () => {
          const item = await repository.updateTemplate(key, parsed.data);
          return { result: item, after: { enabled: item?.enabled ?? false } };
        },
      );
      return result
        ? response.json(result)
        : response.status(404).json({ code: 'NOTIFICATION_TEMPLATE_NOT_FOUND' });
    } catch (error) {
      return next(error);
    }
  };
  registerPermissionRoute(
    router,
    'put',
    '/admin/order-notification-templates/:key',
    'settings.manage',
    permissions,
    updateTemplate,
  );
  return router;
}
