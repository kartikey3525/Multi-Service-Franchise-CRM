import { Router, type RequestHandler, type Router as ExpressRouter } from 'express';
import { z } from 'zod';
import { runAuditedMutation } from '../audit/audit.service.js';
import type { AuditRepository } from '../audit/audit.repository.js';
import type { Actor } from '../identity/actor.js';
import type { PermissionResolver } from '../identity/permissions.js';
import { registerPermissionRoute } from '../identity/permissions.js';
import { recurrencePreview } from './recurrence.logic.js';
import {
  MongooseRecurrenceRepository,
  type RecurrenceSettingsInput,
} from './recurrence.repository.js';

const id = z.string().regex(/^[a-f\d]{24}$/iu);
const cadence = z
  .object({
    unit: z.enum(['days', 'weeks', 'months', 'years']),
    interval: z.number().int().safe().min(1).max(120),
  })
  .strict();
const saveSchema = z
  .object({
    recurring: z.boolean(),
    cadence: cadence.optional(),
    handoffMode: z.enum(['reminder', 'draft_order']),
    leadTimeDays: z.number().int().safe().min(0).max(365),
    approved: z.boolean(),
    previewFrom: z.string().datetime().optional(),
  })
  .strict()
  .refine((value) => !value.approved || (value.recurring && Boolean(value.cadence)), {
    message: 'APPROVAL_REQUIRES_CADENCE',
  });

export function createAdminRecurrenceRouter(
  permissions: PermissionResolver,
  audit: AuditRepository,
  repository = new MongooseRecurrenceRepository(),
): ExpressRouter {
  const router = Router();
  const list: RequestHandler = async (_request, response, next) => {
    try {
      response.setHeader('Cache-Control', 'private, no-store');
      response.json({ items: await repository.list() });
    } catch (error) {
      next(error);
    }
  };
  registerPermissionRoute(
    router,
    'get',
    '/admin/crm/recurrence',
    'settings.manage',
    permissions,
    list,
  );
  const save: RequestHandler = async (request, response, next) => {
    try {
      const actor = response.locals.actor as Actor | undefined;
      const serviceId = id.safeParse(request.params.serviceId);
      const parsed = saveSchema.safeParse(request.body);
      if (actor?.kind !== 'admin')
        return response
          .status(actor ? 403 : 401)
          .json({ code: actor ? 'FORBIDDEN' : 'UNAUTHENTICATED' });
      if (!serviceId.success || !parsed.success)
        return response.status(400).json({ code: 'INVALID_RECURRENCE_SETTINGS' });
      const { previewFrom, ...input } = parsed.data;
      const key = serviceId.data;
      const result = await runAuditedMutation(
        audit,
        {
          actor,
          action: 'crm.recurrence.settings_saved',
          entity: 'recurrence_settings',
          entityId: key,
          ...(request.ip ? { ip: request.ip } : {}),
        },
        async () => {
          const saved = await repository.save(actor, key, input as RecurrenceSettingsInput);
          const preview =
            saved.approved && saved.cadence
              ? recurrencePreview(
                  new Date(previewFrom ?? '2026-01-15T18:30:00.000Z'),
                  saved.cadence,
                  saved.leadTimeDays,
                ).map((date) => date.toISOString())
              : [];
          return {
            result: { ...saved, preview },
            after: {
              recurring: saved.recurring,
              approved: saved.approved,
              handoffMode: saved.handoffMode,
              leadTimeDays: saved.leadTimeDays,
              hasCadence: Boolean(saved.cadence),
            },
          };
        },
      );
      return response.json(result);
    } catch (error) {
      if (error instanceof Error && error.message === 'RECURRENCE_SERVICE_NOT_FOUND')
        return response.status(404).json({ code: 'RECURRENCE_SERVICE_NOT_FOUND' });
      return next(error);
    }
  };
  registerPermissionRoute(
    router,
    'put',
    '/admin/crm/recurrence/:serviceId',
    'settings.manage',
    permissions,
    save,
  );
  return router;
}
