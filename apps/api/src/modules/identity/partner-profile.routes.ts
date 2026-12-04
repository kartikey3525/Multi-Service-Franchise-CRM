import { Router, type RequestHandler } from 'express';
import { Types } from 'mongoose';
import { z } from 'zod';
import type { Actor } from './actor.js';
import type { AuditRepository } from '../audit/audit.repository.js';
import { runAuditedMutation } from '../audit/audit.service.js';
import { MongoosePartnerProfileRepository } from './user.repository.js';
import { registerApiRoute } from './permissions.js';

const profileSchema = z
  .object({
    name: z.string().trim().min(1).max(160).optional(),
    mobile: z.string().trim().max(32).nullable().optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0);
const passwordSchema = z
  .object({
    currentPassword: z.string().min(1).max(1_024),
    newPassword: z.string().min(12).max(1_024),
  })
  .strict();

export function createPartnerProfileRouter(
  repository: MongoosePartnerProfileRepository,
  audit: AuditRepository,
): Router {
  const router = Router();
  const getProfile: RequestHandler = async (_request, response, next) => {
    try {
      const actor = response.locals.actor as Actor | undefined;
      if (!actor || actor.kind !== 'partner') {
        response.status(actor ? 403 : 401).json({
          code: actor ? 'FORBIDDEN' : 'UNAUTHENTICATED',
          message: 'Partner session required',
        });
        return;
      }
      const profile = await repository.find(actor.userId);
      if (!profile) {
        response.status(404).json({ code: 'NOT_FOUND', message: 'Profile not found' });
        return;
      }
      response.json(profile);
    } catch (error) {
      next(error);
    }
  };
  registerApiRoute(router, 'get', '/partners/me/profile', { kind: 'session' }, getProfile);

  const updateProfile: RequestHandler = async (request, response, next) => {
    try {
      const actor = response.locals.actor as Actor | undefined;
      if (!actor || actor.kind !== 'partner') {
        response.status(actor ? 403 : 401).json({
          code: actor ? 'FORBIDDEN' : 'UNAUTHENTICATED',
          message: 'Partner session required',
        });
        return;
      }
      const parsed = profileSchema.safeParse(request.body);
      if (!parsed.success) {
        response
          .status(400)
          .json({ code: 'INVALID_REQUEST', message: 'Profile update is invalid' });
        return;
      }
      const before = await repository.find(actor.userId);
      if (!before) {
        response.status(404).json({ code: 'NOT_FOUND', message: 'Profile not found' });
        return;
      }
      const update = {
        ...(parsed.data.name !== undefined ? { name: parsed.data.name } : {}),
        ...(parsed.data.mobile !== undefined ? { mobile: parsed.data.mobile } : {}),
      };
      const profile = await runAuditedMutation(
        audit,
        {
          actor,
          action: 'partner.profile.updated',
          entity: 'user',
          entityId: actor.userId,
          before: { profileUpdated: false },
          ...(request.ip ? { ip: request.ip } : {}),
        },
        async () => {
          const updated = await repository.update(actor.userId, update);
          return { result: updated, ...(updated ? { after: { profileUpdated: true } } : {}) };
        },
      );
      if (!profile) {
        response.status(404).json({ code: 'NOT_FOUND', message: 'Profile not found' });
        return;
      }
      response.json(profile);
    } catch (error) {
      next(error);
    }
  };
  registerApiRoute(router, 'put', '/partners/me/profile', { kind: 'session' }, updateProfile);

  const changePassword: RequestHandler = async (request, response, next) => {
    try {
      const actor = response.locals.actor as Actor | undefined;
      if (!actor || actor.kind !== 'partner') {
        response.status(actor ? 403 : 401).json({
          code: actor ? 'FORBIDDEN' : 'UNAUTHENTICATED',
          message: 'Partner session required',
        });
        return;
      }
      const parsed = passwordSchema.safeParse(request.body);
      if (!parsed.success) {
        response
          .status(400)
          .json({ code: 'INVALID_REQUEST', message: 'Password change is invalid' });
        return;
      }
      const changed = await repository.changePassword(
        actor.userId,
        parsed.data.currentPassword,
        parsed.data.newPassword,
      );
      if (!changed) {
        response
          .status(400)
          .json({ code: 'CURRENT_PASSWORD_INVALID', message: 'Current password is incorrect' });
        return;
      }
      await audit.append({
        actorUserId: new Types.ObjectId(actor.userId),
        action: 'partner.password.changed',
        entity: 'user',
        entityId: actor.userId,
        before: { passwordChanged: false },
        after: { passwordChanged: true },
        ...(request.ip ? { ip: request.ip } : {}),
      });
      response.status(204).end();
    } catch (error) {
      next(error);
    }
  };
  registerApiRoute(router, 'put', '/partners/me/password', { kind: 'session' }, changePassword);
  return router;
}
