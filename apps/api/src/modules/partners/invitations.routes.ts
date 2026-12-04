import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import type { Actor } from '../identity/actor.js';
import type { PermissionResolver } from '../identity/permissions.js';
import { registerPermissionRoute } from '../identity/permissions.js';
import { PartnerInvitationsService } from './invitations.service.js';

const inviteSchema = z.object({ email: z.string().trim().email().max(320) }).strict();

export function createPartnerInvitationsRouter(
  service: PartnerInvitationsService,
  permissions: PermissionResolver,
): Router {
  const router = Router();
  const invite: RequestHandler = async (request, response, next) => {
    try {
      const parsed = inviteSchema.safeParse(request.body);
      const key = request.header('idempotency-key');
      if (!parsed.success || !key || !/^[a-zA-Z0-9._:-]{8,128}$/u.test(key))
        return response
          .status(400)
          .json({ code: 'INVALID_REQUEST', message: 'Invitation details are invalid.' });
      const actor = response.locals.actor as Actor | undefined;
      if (!actor)
        return response
          .status(401)
          .json({ code: 'UNAUTHENTICATED', message: 'A valid session is required.' });
      const result = await service.invite(actor, parsed.data.email, key);
      return response.status(result.created ? 202 : 200).json({
        invitationId: result.id,
        tier: result.tier,
        status: result.status,
        expiresAt: result.expiresAt.toISOString(),
      });
    } catch (error) {
      if (error instanceof Error) {
        if (error.message === 'INVITER_NOT_ELIGIBLE')
          return response
            .status(403)
            .json({ code: error.message, message: 'This partner cannot invite a lower tier.' });
        if (
          ['PLAN_QUOTA_UNAVAILABLE', 'SEAT_QUOTA_EXHAUSTED', 'IDEMPOTENCY_KEY_REUSED'].includes(
            error.message,
          )
        )
          return response
            .status(409)
            .json({ code: error.message, message: 'A valid available plan seat is required.' });
      }
      return next(error);
    }
  };
  registerPermissionRoute(
    router,
    'post',
    '/partners/invite',
    'partners.create',
    permissions,
    invite,
  );
  return router;
}
