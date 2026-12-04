import { Router, type RequestHandler } from 'express';
import type { Actor } from '../identity/actor.js';
import type { PermissionResolver } from '../identity/permissions.js';
import { registerPermissionRoute } from '../identity/permissions.js';
import { MongoosePartnerInvoicesRepository } from './partner-invoices.repository.js';

export function createPartnerInvoicesRouter(
  permissions: PermissionResolver,
  repository = new MongoosePartnerInvoicesRepository(),
): Router {
  const router = Router();
  const list: RequestHandler = async (_request, response, next) => {
    const actor = response.locals.actor as Actor | undefined;
    if (!actor || actor.kind !== 'partner' || !actor.partnerId)
      return response.status(actor ? 403 : 401).json({
        code: actor ? 'FORBIDDEN' : 'UNAUTHENTICATED',
        message: 'Partner session required',
      });
    try {
      return response.json(await repository.list(actor));
    } catch (error) {
      return next(error);
    }
  };
  registerPermissionRoute(router, 'get', '/invoices', 'invoices.view', permissions, list);

  const download: RequestHandler = async (request, response, next) => {
    const actor = response.locals.actor as Actor | undefined;
    if (!actor || actor.kind !== 'partner' || !actor.partnerId)
      return response.status(actor ? 403 : 401).json({
        code: actor ? 'FORBIDDEN' : 'UNAUTHENTICATED',
        message: 'Partner session required',
      });
    try {
      const id = typeof request.params.id === 'string' ? request.params.id : '';
      const pdf = await repository.pdf(actor, id);
      if (!pdf)
        return response
          .status(404)
          .json({ code: 'INVOICE_NOT_FOUND', message: 'Invoice PDF was not found.' });
      response.set({
        'Cache-Control': 'private, no-store',
        'Content-Disposition': 'attachment; filename="invoice.pdf"',
        'Content-Length': String(pdf.length),
        'X-Content-Type-Options': 'nosniff',
      });
      return response.type('application/pdf').send(pdf);
    } catch (error) {
      return next(error);
    }
  };
  registerPermissionRoute(
    router,
    'get',
    '/invoices/:id/pdf',
    'invoices.view',
    permissions,
    download,
  );
  return router;
}
