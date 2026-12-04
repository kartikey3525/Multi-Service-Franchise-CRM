import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import type { Actor } from '../identity/actor.js';
import type { PermissionResolver } from '../identity/permissions.js';
import { registerPermissionRoute } from '../identity/permissions.js';
import { createTextPdf } from '../billing/invoice.service.js';
import { annualCommissionCsv, MongoosePartnerCommissionRepository } from './partner.repository.js';

const querySchema = z.object({ month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/u) }).strict();

export function createPartnerCommissionsRouter(
  permissions: PermissionResolver,
  repository = new MongoosePartnerCommissionRepository(),
): Router {
  const router = Router();
  const list: RequestHandler = async (request, response, next) => {
    try {
      const actor = response.locals.actor as Actor | undefined;
      if (!actor || actor.kind !== 'partner')
        return response.status(actor ? 403 : 401).json({
          code: actor ? 'FORBIDDEN' : 'UNAUTHENTICATED',
          message: 'Partner session required.',
        });
      const parsed = querySchema.safeParse(request.query);
      if (!parsed.success) return response.status(400).json({ code: 'INVALID_COMMISSION_MONTH' });
      response.setHeader('Cache-Control', 'private, no-store');
      return response.json(await repository.month(actor, parsed.data.month));
    } catch (error) {
      return handleError(error, response, next);
    }
  };
  registerPermissionRoute(router, 'get', '/commissions', 'commissions.view', permissions, list);

  const annual: RequestHandler = async (request, response, next) => {
    try {
      const actor = response.locals.actor as Actor | undefined;
      if (!actor || actor.kind !== 'partner')
        return response.status(actor ? 403 : 401).json({
          code: actor ? 'FORBIDDEN' : 'UNAUTHENTICATED',
          message: 'Partner session required.',
        });
      const parsed = z
        .object({ financialYear: z.string().regex(/^\d{4}-\d{2}$/u) })
        .strict()
        .safeParse(request.query);
      if (!parsed.success)
        return response.status(400).json({ code: 'INVALID_COMMISSION_FINANCIAL_YEAR' });
      const result = await repository.annual(actor, parsed.data.financialYear);
      response.setHeader('Cache-Control', 'private, no-store');
      response.setHeader('X-Content-Type-Options', 'nosniff');
      response.setHeader(
        'Content-Disposition',
        `attachment; filename="commission-summary-${result.financialYear}.csv"`,
      );
      return response.type('text/csv; charset=utf-8').send(annualCommissionCsv(result));
    } catch (error) {
      return handleError(error, response, next);
    }
  };
  registerPermissionRoute(
    router,
    'get',
    '/commissions/annual.csv',
    'commissions.view',
    permissions,
    annual,
  );

  const statement: RequestHandler = async (request, response, next) => {
    try {
      const actor = response.locals.actor as Actor | undefined;
      if (!actor || actor.kind !== 'partner')
        return response.status(actor ? 403 : 401).json({
          code: actor ? 'FORBIDDEN' : 'UNAUTHENTICATED',
          message: 'Partner session required.',
        });
      const parsed = querySchema
        .extend({ format: z.enum(['json', 'pdf']).default('json') })
        .strict()
        .safeParse(request.query);
      if (!parsed.success) return response.status(400).json({ code: 'INVALID_COMMISSION_MONTH' });
      response.setHeader('Cache-Control', 'private, no-store');
      const result = await repository.month(actor, parsed.data.month);
      if (parsed.data.format === 'pdf') {
        const pdf = createTextPdf([
          'Monthly commission statement',
          `Period: ${result.month}`,
          `Credits paise: ${result.creditTotalPaise}`,
          `Reversals paise: ${result.reversalTotalPaise}`,
          `Net paise: ${result.netPaise}`,
          '',
          'Order | Level | Posted at | Amount paise | Type | Status',
          ...result.rows.map(
            (row) =>
              `${row.orderNumber} | ${row.level} | ${row.postedAt.toISOString()} | ${row.amountPaise} | ${row.ledgerType} | ${row.entryStatus}`,
          ),
        ]);
        response.setHeader('X-Content-Type-Options', 'nosniff');
        response.setHeader(
          'Content-Disposition',
          `attachment; filename="commission-${result.month}.pdf"`,
        );
        response.type('application/pdf').send(pdf);
      } else return response.json(result);
    } catch (error) {
      return handleError(error, response, next);
    }
  };
  registerPermissionRoute(
    router,
    'get',
    '/commissions/statement',
    'commissions.view',
    permissions,
    statement,
  );

  const downline: RequestHandler = async (request, response, next) => {
    try {
      const actor = response.locals.actor as Actor | undefined;
      if (!actor || actor.kind !== 'partner')
        return response.status(actor ? 403 : 401).json({
          code: actor ? 'FORBIDDEN' : 'UNAUTHENTICATED',
          message: 'Partner session required.',
        });
      const parsed = querySchema.safeParse(request.query);
      if (!parsed.success) return response.status(400).json({ code: 'INVALID_COMMISSION_MONTH' });
      response.setHeader('Cache-Control', 'private, no-store');
      return response.json(await repository.downline(actor, parsed.data.month));
    } catch (error) {
      return handleError(error, response, next);
    }
  };
  registerPermissionRoute(
    router,
    'get',
    '/commissions/downline',
    'commissions.view',
    permissions,
    downline,
  );
  return router;
}

function handleError(
  error: unknown,
  response: import('express').Response,
  next: import('express').NextFunction,
) {
  if (error instanceof Error && error.message === 'COMMISSION_STATEMENT_CLOSED')
    return response.status(423).json({
      code: 'COMMISSION_STATEMENT_CLOSED',
      message: 'Commission statements are unavailable until the approved policy is enabled.',
    });
  if (error instanceof Error && error.message === 'COMMISSION_DOWNLINE_FORBIDDEN')
    return response
      .status(403)
      .json({ code: 'FORBIDDEN', message: 'Downline view is not available.' });
  if (error instanceof Error && error.message === 'PARTNER_SCOPE_NOT_FOUND')
    return response.status(404).json({ code: 'PARTNER_SCOPE_NOT_FOUND' });
  if (error instanceof Error && error.message === 'INVALID_COMMISSION_MONTH')
    return response.status(400).json({ code: 'INVALID_COMMISSION_MONTH' });
  return next(error);
}
