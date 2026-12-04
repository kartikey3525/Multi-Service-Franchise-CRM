import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import { runAuditedMutation } from '../audit/audit.service.js';
import type { AuditRepository } from '../audit/audit.repository.js';
import type { Actor } from '../identity/actor.js';
import type { PermissionResolver } from '../identity/permissions.js';
import { registerPermissionRoute } from '../identity/permissions.js';
import { InvoiceService } from './invoice.service.js';
import {
  MongooseInvoiceSettingsProvider,
  type InvoiceSettingsProvider,
} from './invoice-settings.repository.js';
import { MongooseAdminInvoicesRepository } from './admin-invoices.repository.js';

const idSchema = z.string().regex(/^[a-f\d]{24}$/iu);

function adminOnly(handler: RequestHandler): RequestHandler {
  return (request, response, next) => {
    if ((response.locals.actor as Actor | undefined)?.kind !== 'admin')
      return response.status(403).json({ code: 'FORBIDDEN', message: 'Admin access is required.' });
    return handler(request, response, next);
  };
}

export function createAdminInvoicesRouter(
  permissions: PermissionResolver,
  audit: AuditRepository,
  repository = new MongooseAdminInvoicesRepository(),
  invoices = new InvoiceService(),
  settings: InvoiceSettingsProvider = new MongooseInvoiceSettingsProvider(),
): Router {
  const router = Router();
  registerPermissionRoute(
    router,
    'get',
    '/admin/invoices',
    'invoices.view',
    permissions,
    adminOnly(async (request, response, next) => {
      try {
        const page = Math.max(1, Number(request.query.page) || 1);
        const pageSize = Math.min(100, Math.max(1, Number(request.query.pageSize) || 20));
        return response.json(await repository.list(page, pageSize));
      } catch (error) {
        return next(error);
      }
    }),
  );

  registerPermissionRoute(
    router,
    'post',
    '/admin/invoices/:id/void',
    'invoices.manage',
    permissions,
    adminOnly(async (request, response, next) => {
      try {
        const parsedId = idSchema.safeParse(request.params.id);
        if (!parsedId.success)
          return response
            .status(400)
            .json({ code: 'INVALID_INVOICE_ID', message: 'Invoice ID is invalid.' });
        const before = await repository.find(parsedId.data);
        if (!before)
          return response
            .status(404)
            .json({ code: 'INVOICE_NOT_FOUND', message: 'Invoice was not found.' });
        const actor = response.locals.actor as Actor;
        const result = await runAuditedMutation(
          audit,
          {
            actor,
            action: 'invoice.draft.voided',
            entity: 'invoice',
            entityId: parsedId.data,
            before: { status: before.status, kind: before.kind },
            ...(request.ip ? { ip: request.ip } : {}),
          },
          async () => {
            const invoice = await repository.voidDraft(parsedId.data);
            return {
              result: invoice,
              ...(invoice ? { after: { status: invoice.status, kind: invoice.kind } } : {}),
            };
          },
        );
        return result
          ? response.json({ id: parsedId.data, status: 'void' })
          : response.status(409).json({
              code: 'INVOICE_NOT_DRAFT',
              message: 'Only an unnumbered draft invoice can be voided.',
            });
      } catch (error) {
        return next(error);
      }
    }),
  );

  registerPermissionRoute(
    router,
    'post',
    '/admin/invoices/:id/credit-note',
    'invoices.manage',
    permissions,
    adminOnly(async (request, response, next) => {
      try {
        const parsedId = idSchema.safeParse(request.params.id);
        if (!parsedId.success)
          return response
            .status(400)
            .json({ code: 'INVALID_INVOICE_ID', message: 'Invoice ID is invalid.' });
        const before = await repository.find(parsedId.data);
        if (!before)
          return response
            .status(404)
            .json({ code: 'INVOICE_NOT_FOUND', message: 'Invoice was not found.' });
        if (before.status !== 'issued' && before.status !== 'paid')
          return response.status(409).json({
            code: 'ORIGINAL_INVOICE_NOT_ISSUED',
            message: 'A credit note requires an issued invoice.',
          });
        if (!(await settings.getInvoiceCompanySettings()))
          return response.status(409).json({
            code: 'INVOICE_ISSUANCE_DISABLED',
            message: 'Credit note issuance is disabled until invoice settings are approved.',
          });
        const actor = response.locals.actor as Actor;
        const result = await runAuditedMutation(
          audit,
          {
            actor,
            action: 'invoice.credit_note.issued',
            entity: 'invoice',
            entityId: parsedId.data,
            before: { status: before.status, kind: before.kind },
            ...(request.ip ? { ip: request.ip } : {}),
          },
          async () => {
            let creditNote = await repository.findCreditNoteFor(parsedId.data);
            if (!creditNote) {
              try {
                const draft = await invoices.createCreditNoteDraft(parsedId.data);
                creditNote = await repository.find(String(draft._id));
              } catch (error) {
                if (!(error instanceof Error) || error.message !== 'CREDIT_NOTE_ALREADY_EXISTS')
                  throw error;
                creditNote = await repository.findCreditNoteFor(parsedId.data);
              }
            }
            if (!creditNote) throw new Error('CREDIT_NOTE_CREATE_FAILED');
            const issued =
              creditNote.status === 'draft'
                ? (await invoices.issueDraft(String(creditNote._id))).invoice
                : creditNote;
            return {
              result: {
                id: String(creditNote._id),
                status: issued.status,
                financialYear: issued.financialYear,
                invoiceNumber: issued.invoiceNumber,
                totalPaise: issued.totalPaise,
              },
              after: {
                kind: 'credit_note',
                status: issued.status,
                ...(issued.invoiceNumber ? { invoiceNumber: issued.invoiceNumber } : {}),
              },
            };
          },
        );
        return response.status(200).json({
          id: result.id,
          kind: 'credit_note',
          status: result.status,
          financialYear: result.financialYear,
          invoiceNumber: result.invoiceNumber,
          totalPaise: result.totalPaise,
        });
      } catch (error) {
        return next(error);
      }
    }),
  );
  return router;
}
