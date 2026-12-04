import { Router, type RequestHandler, type Router as ExpressRouter } from 'express';
import { serviceFormSchema } from '@crm/shared';
import { z } from 'zod';
import type { Actor } from '../identity/actor.js';
import { registerPermissionRoute } from '../identity/permissions.js';
import type { PermissionResolver } from '../identity/permissions.js';
import type { AuditRepository } from '../audit/audit.repository.js';
import { runAuditedMutation } from '../audit/audit.service.js';
import { MongooseServiceFormsRepository } from './forms.repository.js';

const idSchema = z.string().regex(/^[a-f\d]{24}$/iu);
function requireAdmin(actor: Actor | undefined, response: import('express').Response) {
  if (actor?.kind !== 'admin') {
    response.status(actor ? 403 : 401).json({ code: actor ? 'ADMIN_REQUIRED' : 'UNAUTHENTICATED' });
    return false;
  }
  return true;
}

export function createAdminServiceFormsRouter(
  permissions: PermissionResolver,
  audit: AuditRepository,
  repository: MongooseServiceFormsRepository = new MongooseServiceFormsRepository(),
): ExpressRouter {
  const router = Router();
  const list: RequestHandler = async (request, response, next) => {
    try {
      const actor = response.locals.actor as Actor | undefined;
      if (!requireAdmin(actor, response)) return;
      const serviceId = idSchema.safeParse(request.params.id);
      if (!serviceId.success) return response.status(400).json({ code: 'INVALID_SERVICE' });
      return response.json({ items: await repository.list(serviceId.data) });
    } catch (error) {
      return next(error);
    }
  };
  registerPermissionRoute(
    router,
    'get',
    '/admin/services/:id/forms',
    'services.view',
    permissions,
    list,
  );

  const append: RequestHandler = async (request, response, next) => {
    try {
      const actor = response.locals.actor as Actor | undefined;
      if (!requireAdmin(actor, response)) return;
      const serviceId = idSchema.safeParse(request.params.id);
      const body = z
        .object({ schema: serviceFormSchema, published: z.boolean().default(false) })
        .strict()
        .safeParse(request.body);
      if (!serviceId.success || !body.success)
        return response.status(400).json({ code: 'INVALID_FORM_SCHEMA' });
      const result = await runAuditedMutation(
        audit,
        {
          actor: actor!,
          action: body.data.published
            ? 'catalogue.form.published'
            : 'catalogue.form.version_created',
          entity: 'service_form',
          entityId: serviceId.data,
          ...(request.ip ? { ip: request.ip } : {}),
        },
        async () => {
          const item = await repository.appendVersion(
            serviceId.data,
            body.data.schema as unknown as Record<string, unknown>,
            body.data.published,
          );
          return {
            result: item,
            after: { serviceId: item.serviceId, version: item.version, published: item.published },
          };
        },
      );
      return response.status(201).json(result);
    } catch (error) {
      if (error instanceof Error && error.message === 'SERVICE_NOT_FOUND')
        return response.status(404).json({ code: 'SERVICE_NOT_FOUND' });
      if ((error as { code?: number }).code === 11000)
        return response.status(409).json({ code: 'FORM_VERSION_CONFLICT', retryable: true });
      return next(error);
    }
  };
  registerPermissionRoute(
    router,
    'post',
    '/admin/services/:id/forms',
    'services.manage',
    permissions,
    append,
  );
  return router;
}
