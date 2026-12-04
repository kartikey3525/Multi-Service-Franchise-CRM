import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import type { Actor } from '../identity/actor.js';
import type { PermissionResolver } from '../identity/permissions.js';
import { registerPermissionRoute } from '../identity/permissions.js';
import { ledgerEntryTypes } from './models.js';
import { MongooseLedgerRepository } from './ledger.repository.js';
import { MongooseWalletReconciliationRepository } from './reconciliation.repository.js';

const querySchema = z
  .object({
    partnerId: z.string().optional(),
    type: z.enum(ledgerEntryTypes).optional(),
    from: z.string().datetime().optional(),
    to: z.string().datetime().optional(),
    page: z.coerce.number().int().min(1).default(1),
    pageSize: z.coerce.number().int().min(1).max(100).default(25),
  })
  .strict();

export function createAdminWalletLedgerRouter(
  repository: MongooseLedgerRepository,
  permissions: PermissionResolver,
  reconciliation = new MongooseWalletReconciliationRepository(repository),
): Router {
  const router = Router();
  const explorer: RequestHandler = async (request, response, next) => {
    try {
      const actor = response.locals.actor as Actor | undefined;
      if (!actor || actor.kind !== 'admin')
        return response
          .status(actor ? 403 : 401)
          .json({ code: actor ? 'FORBIDDEN' : 'UNAUTHENTICATED' });
      const parsed = querySchema.safeParse(request.query);
      if (!parsed.success) return response.status(400).json({ code: 'INVALID_LEDGER_FILTER' });
      const { from, to, partnerId, type, page, pageSize } = parsed.data;
      response.setHeader('Cache-Control', 'private, no-store');
      response.setHeader('X-Content-Type-Options', 'nosniff');
      const [result, alerts] = await Promise.all([
        repository.adminExplorer(actor, {
          page,
          pageSize,
          ...(partnerId ? { partnerId } : {}),
          ...(type ? { type } : {}),
          ...(from ? { from: new Date(from) } : {}),
          ...(to ? { to: new Date(to) } : {}),
        }),
        reconciliation.openAlerts(actor),
      ]);
      response.json({ ...result, alerts });
    } catch (error) {
      if (error instanceof Error && error.message === 'INVALID_EXPLORER_FILTER')
        return response.status(400).json({ code: 'INVALID_LEDGER_FILTER' });
      return next(error);
    }
  };
  registerPermissionRoute(
    router,
    'get',
    '/admin/wallet/ledger',
    'wallet.view',
    permissions,
    explorer,
  );
  return router;
}
