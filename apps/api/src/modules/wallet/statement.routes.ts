import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import type { Actor } from '../identity/actor.js';
import type { PermissionResolver } from '../identity/permissions.js';
import { registerPermissionRoute } from '../identity/permissions.js';
import { PartnerWalletStatementService } from './statement.service.js';

const querySchema = z
  .object({
    from: z.string().datetime().optional(),
    to: z.string().datetime().optional(),
    format: z.enum(['json', 'csv', 'pdf']).default('json'),
  })
  .strict();
const thresholdSchema = z
  .object({ thresholdPaise: z.number().int().safe().nonnegative().nullable() })
  .strict();

export function createPartnerWalletStatementRouter(
  service: PartnerWalletStatementService,
  permissions: PermissionResolver,
): Router {
  const router = Router();
  const statement: RequestHandler = async (request, response, next) => {
    try {
      const actor = response.locals.actor as Actor | undefined;
      if (!actor || actor.kind !== 'partner')
        return response.status(actor ? 403 : 401).json({
          code: actor ? 'FORBIDDEN' : 'UNAUTHENTICATED',
          message: 'Partner session required.',
        });
      const parsed = querySchema.safeParse(request.query);
      if (!parsed.success) return response.status(400).json({ code: 'INVALID_STATEMENT_FILTER' });
      const filter = {
        ...(parsed.data.from ? { from: new Date(parsed.data.from) } : {}),
        ...(parsed.data.to ? { to: new Date(parsed.data.to) } : {}),
      };
      response.setHeader('Cache-Control', 'private, no-store');
      response.setHeader('X-Content-Type-Options', 'nosniff');
      if (parsed.data.format === 'csv') {
        response.type('text/csv; charset=utf-8');
        response.setHeader('Content-Disposition', 'attachment; filename="wallet-statement.csv"');
        response.send(await service.csv(actor, filter));
      } else if (parsed.data.format === 'pdf') {
        response.type('application/pdf');
        response.setHeader('Content-Disposition', 'attachment; filename="wallet-statement.pdf"');
        response.send(await service.pdf(actor, filter));
      } else response.json(await service.get(actor, filter));
    } catch (error) {
      if (error instanceof Error && error.message === 'INVALID_DATE_RANGE')
        return response.status(400).json({ code: 'INVALID_STATEMENT_FILTER' });
      if (error instanceof Error && error.message === 'WALLET_NOT_FOUND')
        return response.status(404).json({ code: 'WALLET_NOT_FOUND' });
      return next(error);
    }
  };
  registerPermissionRoute(
    router,
    'get',
    '/wallet/statement',
    'wallet.view',
    permissions,
    statement,
  );
  const threshold: RequestHandler = async (request, response, next) => {
    try {
      const actor = response.locals.actor as Actor | undefined;
      if (!actor || actor.kind !== 'partner')
        return response.status(actor ? 403 : 401).json({
          code: actor ? 'FORBIDDEN' : 'UNAUTHENTICATED',
          message: 'Partner session required.',
        });
      const parsed = thresholdSchema.safeParse(request.body);
      if (!parsed.success)
        return response.status(400).json({ code: 'INVALID_LOW_BALANCE_THRESHOLD' });
      response.setHeader('Cache-Control', 'private, no-store');
      response.json(await service.setLowBalanceThreshold(actor, parsed.data.thresholdPaise));
    } catch (error) {
      if (error instanceof Error && error.message === 'WALLET_NOT_FOUND')
        return response.status(404).json({ code: 'WALLET_NOT_FOUND' });
      return next(error);
    }
  };
  registerPermissionRoute(
    router,
    'patch',
    '/wallet/low-balance-threshold',
    'wallet.view',
    permissions,
    threshold,
  );
  return router;
}
