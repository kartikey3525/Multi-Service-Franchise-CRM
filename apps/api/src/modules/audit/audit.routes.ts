import { Router, type Request, type Response, type RequestHandler } from 'express';
import { z } from 'zod';
import type { PermissionResolver } from '../identity/permissions.js';
import { registerPermissionRoute } from '../identity/permissions.js';
import type { AuditFilters, AuditRepository } from './audit.repository.js';

const filterSchema = z.object({
  actorUserId: z
    .string()
    .regex(/^[a-f\d]{24}$/iu)
    .optional(),
  action: z.string().trim().min(1).max(120).optional(),
  entity: z.string().trim().min(1).max(120).optional(),
  entityId: z.string().trim().min(1).max(160).optional(),
  from: z.string().datetime({ offset: true }).optional(),
  to: z.string().datetime({ offset: true }).optional(),
  page: z.coerce.number().int().positive().default(1),
  pageSize: z.coerce.number().int().positive().max(100).default(20),
});

export function createAuditRouter(
  repository: AuditRepository,
  permissions: PermissionResolver,
): Router {
  const router = Router();
  const getAudit: RequestHandler = async (request: Request, response: Response, next) => {
    try {
      const parsed = filterSchema.safeParse(request.query);
      if (!parsed.success) {
        response
          .status(400)
          .json({ code: 'INVALID_REQUEST', message: 'Audit filters are invalid' });
        return;
      }
      const filters: AuditFilters = {
        ...(parsed.data.actorUserId ? { actorUserId: parsed.data.actorUserId } : {}),
        ...(parsed.data.action ? { action: parsed.data.action } : {}),
        ...(parsed.data.entity ? { entity: parsed.data.entity } : {}),
        ...(parsed.data.entityId ? { entityId: parsed.data.entityId } : {}),
        ...(parsed.data.from ? { from: new Date(parsed.data.from) } : {}),
        ...(parsed.data.to ? { to: new Date(parsed.data.to) } : {}),
        page: parsed.data.page,
        pageSize: parsed.data.pageSize,
      };
      response.json(await repository.find(filters));
    } catch (error) {
      next(error);
    }
  };
  registerPermissionRoute(router, 'get', '/admin/audit', 'audit.view', permissions, getAudit);
  return router;
}
