import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import type { Actor } from '../identity/actor.js';
import type { AuditRepository } from '../audit/audit.repository.js';
import { runAuditedMutation } from '../audit/audit.service.js';
import { registerApiRoute } from '../identity/permissions.js';
import { PartnerSensitiveDataRepository } from './sensitive-data.repository.js';

const sensitiveSchema = z
  .object({
    pan: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z]{5}[0-9]{4}[A-Z]$/u),
    bankAccount: z
      .string()
      .trim()
      .regex(/^\d{6,18}$/u),
    bankIfsc: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z]{4}0[A-Z0-9]{6}$/u),
  })
  .strict();

export function createPartnerSensitiveDataRouter(
  repository: PartnerSensitiveDataRepository,
  audit: AuditRepository,
): Router {
  const router = Router();
  const get: RequestHandler = async (_request, response, next) => {
    try {
      const actor = response.locals.actor as Actor | undefined;
      if (!actor || actor.kind !== 'partner' || !actor.partnerId)
        return response.status(actor ? 403 : 401).json({
          code: actor ? 'FORBIDDEN' : 'UNAUTHENTICATED',
          message: 'Partner owner session required.',
        });
      const data = await repository.getForOwner(actor.userId, actor.partnerId);
      return data
        ? response.json(data)
        : response
            .status(404)
            .json({ code: 'NOT_FOUND', message: 'Sensitive partner details were not found.' });
    } catch (error) {
      return next(error);
    }
  };
  registerApiRoute(router, 'get', '/partners/me/secure-details', { kind: 'session' }, get);

  const save: RequestHandler = async (request, response, next) => {
    try {
      const actor = response.locals.actor as Actor | undefined;
      if (!actor || actor.kind !== 'partner' || !actor.partnerId)
        return response.status(actor ? 403 : 401).json({
          code: actor ? 'FORBIDDEN' : 'UNAUTHENTICATED',
          message: 'Partner owner session required.',
        });
      const parsed = sensitiveSchema.safeParse(request.body);
      if (!parsed.success)
        return response
          .status(400)
          .json({ code: 'INVALID_REQUEST', message: 'Secure partner details are invalid.' });
      const masked = await runAuditedMutation(
        audit,
        {
          actor,
          action: 'partner.secure_details.updated',
          entity: 'partner',
          entityId: actor.partnerId,
          before: { secureDetailsPresent: true },
          ...(request.ip ? { ip: request.ip } : {}),
        },
        async () => {
          const value = await repository.saveForOwner(actor.userId, actor.partnerId!, parsed.data);
          return { result: value, ...(value ? { after: { secureDetailsPresent: true } } : {}) };
        },
      );
      return masked
        ? response.json(masked)
        : response.status(404).json({ code: 'NOT_FOUND', message: 'Partner owner was not found.' });
    } catch (error) {
      return next(error);
    }
  };
  registerApiRoute(router, 'put', '/partners/me/secure-details', { kind: 'session' }, save);
  return router;
}
