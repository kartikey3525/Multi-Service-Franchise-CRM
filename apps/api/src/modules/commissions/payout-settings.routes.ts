import { Router, type RequestHandler } from 'express';
import mongoose from 'mongoose';
import { z } from 'zod';
import { runAuditedMutation } from '../audit/audit.service.js';
import type { AuditRepository } from '../audit/audit.repository.js';
import type { Actor } from '../identity/actor.js';
import type { PermissionResolver } from '../identity/permissions.js';
import { registerPermissionRoute } from '../identity/permissions.js';

const payoutTermsSchema = z
  .object({
    minimumPayoutPaise: z.number().int().safe().positive().nullable(),
    tdsPercentBps: z.number().int().safe().min(0).max(10_000).nullable(),
    tdsThresholdPaise: z.number().int().safe().min(0).nullable(),
  })
  .strict();

const draftKey = 'oa04_payout_terms_draft';

function admin(actor: Actor | undefined, response: Parameters<RequestHandler>[1]): actor is Actor {
  if (actor?.kind === 'admin') return true;
  response
    .status(actor ? 403 : 401)
    .json({ code: actor ? 'FORBIDDEN' : 'UNAUTHENTICATED', message: 'Admin access is required.' });
  return false;
}

function draftDto(value: Record<string, unknown> | null) {
  return {
    minimumPayoutPaise:
      typeof value?.minimumPayoutPaise === 'number' ? value.minimumPayoutPaise : null,
    tdsPercentBps: typeof value?.tdsPercentBps === 'number' ? value.tdsPercentBps : null,
    tdsThresholdPaise:
      typeof value?.tdsThresholdPaise === 'number' ? value.tdsThresholdPaise : null,
    needsReview: true as const,
    approved: false as const,
  };
}

export function createAdminPayoutSettingsRouter(
  permissions: PermissionResolver,
  audit: AuditRepository,
): Router {
  const router = Router();
  const read: RequestHandler = async (_request, response, next) => {
    try {
      const actor = response.locals.actor as Actor | undefined;
      if (!admin(actor, response)) return;
      const database = mongoose.connection.db;
      if (!database) throw new Error('PAYOUT_SETTINGS_DATABASE_UNAVAILABLE');
      const stored = (await database.collection('settings').findOne({ key: draftKey })) as Record<
        string,
        unknown
      > | null;
      response.setHeader('Cache-Control', 'private, no-store');
      return response.json(draftDto(stored));
    } catch (error) {
      return next(error);
    }
  };
  registerPermissionRoute(
    router,
    'get',
    '/admin/commission-payout-settings',
    'commissions.view',
    permissions,
    read,
  );

  const save: RequestHandler = async (request, response, next) => {
    try {
      const actor = response.locals.actor as Actor | undefined;
      const parsed = payoutTermsSchema.safeParse(request.body);
      if (!admin(actor, response)) return;
      if (!parsed.success) return response.status(400).json({ code: 'INVALID_PAYOUT_SETTINGS' });
      const database = mongoose.connection.db;
      if (!database) throw new Error('PAYOUT_SETTINGS_DATABASE_UNAVAILABLE');
      const result = await runAuditedMutation(
        audit,
        {
          actor,
          action: 'commission.payout_terms.draft.saved',
          entity: 'commission_payout_terms',
          entityId: draftKey,
          before: { configured: false },
          ...(request.ip ? { ip: request.ip } : {}),
        },
        async () => {
          await database.collection('settings').updateOne(
            { key: draftKey },
            {
              $set: {
                ...parsed.data,
                key: draftKey,
                needsReview: true,
                approved: false,
                updatedBy: actor.userId,
                updatedAt: new Date(),
              },
              $setOnInsert: { createdAt: new Date() },
            },
            { upsert: true },
          );
          const saved = (await database
            .collection('settings')
            .findOne({ key: draftKey })) as Record<string, unknown> | null;
          return { result: draftDto(saved), after: { configured: true, needsReview: true } };
        },
      );
      response.json(result);
    } catch (error) {
      return next(error);
    }
  };
  registerPermissionRoute(
    router,
    'put',
    '/admin/commission-payout-settings',
    'commissions.manage',
    permissions,
    save,
  );
  return router;
}
