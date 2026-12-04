import express, {
  Router,
  type RequestHandler,
  type Response,
  type Router as ExpressRouter,
} from 'express';
import { createHash } from 'node:crypto';
import { Types } from 'mongoose';
import { z } from 'zod';
import type { AuditRepository } from '../audit/audit.repository.js';
import { runAuditedMutation } from '../audit/audit.service.js';
import type { Actor } from '../identity/actor.js';
import type { PermissionResolver } from '../identity/permissions.js';
import { registerPermissionRoute } from '../identity/permissions.js';
import { customerCsvCell, parseCustomerCsv } from './customers.csv.js';
import { MongooseCustomersRepository, type CustomerDraft } from './customers.repository.js';

const idSchema = z.string().regex(/^[a-f\d]{24}$/iu);
const mobileSchema = z
  .string()
  .trim()
  .regex(/^\+?[0-9][0-9\s().-]{6,30}$/u);
const businessesSchema = z
  .array(
    z.object({
      name: z.string().trim().min(1).max(200),
      gstin: z.string().trim().max(32).optional(),
      billingAddress: z.string().trim().max(1_000).optional(),
      billingState: z.string().trim().max(80).optional(),
    }),
  )
  .max(20);
const createSchema = z
  .object({
    name: z.string().trim().min(1).max(160),
    mobile: mobileSchema,
    email: z.string().trim().email().max(320).optional(),
    businessName: z.string().trim().max(200).optional(),
    billingAddress: z.string().trim().max(1_000).optional(),
    billingState: z.string().trim().max(80).optional(),
    gstin: z.string().trim().max(32).optional(),
    businesses: businessesSchema.optional(),
    pan: z.string().trim().max(32).optional(),
    notes: z.string().trim().max(4_000).optional(),
    duplicateAcknowledged: z.boolean().default(false),
  })
  .strict();
const patchSchema = z
  .object({
    name: z.string().trim().min(1).max(160).optional(),
    mobile: mobileSchema.optional(),
    email: z.string().trim().email().max(320).nullable().optional(),
    businessName: z.string().trim().max(200).nullable().optional(),
    billingAddress: z.string().trim().max(1_000).nullable().optional(),
    billingState: z.string().trim().max(80).nullable().optional(),
    gstin: z.string().trim().max(32).nullable().optional(),
    businesses: businessesSchema.optional(),
    pan: z.string().trim().max(32).nullable().optional(),
    notes: z.string().trim().max(4_000).nullable().optional(),
    status: z.enum(['active', 'inactive']).optional(),
    duplicateAcknowledged: z.boolean().default(false),
  })
  .strict()
  .refine((value) => Object.keys(value).some((key) => key !== 'duplicateAcknowledged'));

function requirePartner(actor: Actor | undefined, response: Response) {
  if (actor?.kind !== 'partner' || !actor.partnerId || !Types.ObjectId.isValid(actor.partnerId)) {
    response
      .status(actor ? 403 : 401)
      .json({ code: actor ? 'PARTNER_REQUIRED' : 'UNAUTHENTICATED' });
    return false;
  }
  return true;
}

export function createPartnerCustomersRouter(
  permissions: PermissionResolver,
  audit: AuditRepository,
  encryptionKey: string,
  repository: MongooseCustomersRepository = new MongooseCustomersRepository(encryptionKey),
): ExpressRouter {
  const router = Router();
  router.use('/customers/import', express.text({ type: 'text/csv', limit: '5mb' }));
  const csvSchema = z.object({ csv: z.string().max(5_000_000) }).strict();
  const csvFromRequest = (body: unknown) =>
    typeof body === 'string' ? body : csvSchema.safeParse(body).data?.csv;
  const importRows = async (actor: Actor, csv: string) => {
    const parsed = parseCustomerCsv(csv);
    const issues = [...parsed.issues];
    const accepted: typeof parsed.valid = [];
    const seenMobiles = new Set<string>();
    const seenGstins = new Set<string>();
    const existing = await repository.existingDuplicateKeys(
      actor,
      parsed.valid.map(({ value }) => value),
    );
    for (const item of parsed.valid) {
      const mobile = item.value.mobile.replace(/[\s().-]/gu, '');
      const gstin = item.value.gstin?.trim().toUpperCase();
      const duplicateFields: string[] = [];
      const duplicateInFile = seenMobiles.has(mobile) || Boolean(gstin && seenGstins.has(gstin));
      if (seenMobiles.has(mobile) || existing.mobiles.has(mobile)) duplicateFields.push('mobile');
      if (gstin && (seenGstins.has(gstin) || existing.gstins.has(gstin)))
        duplicateFields.push('gstin');
      seenMobiles.add(mobile);
      if (gstin) seenGstins.add(gstin);
      if (duplicateFields.length) {
        const code = duplicateInFile ? 'DUPLICATE_IN_FILE' : 'POSSIBLE_DUPLICATE';
        for (const field of duplicateFields) issues.push({ row: item.row, field, code });
        continue;
      }
      accepted.push(item);
    }
    return { accepted, issues };
  };

  const exportCsv: RequestHandler = async (_request, response, next) => {
    try {
      const actor = response.locals.actor as Actor | undefined;
      if (!requirePartner(actor, response)) return;
      const rows = await repository.list(actor);
      const headers = ['name', 'mobile', 'email', 'businessName', 'gstin', 'notes'];
      const lines = rows.map((row) =>
        [row.name, row.mobile, row.email, row.businessName, row.gstin, row.notes]
          .map(customerCsvCell)
          .join(','),
      );
      response.setHeader('Cache-Control', 'private, no-store');
      response.type('text/csv; charset=utf-8').send([headers.join(','), ...lines].join('\r\n'));
    } catch (error) {
      return next(error);
    }
  };
  registerPermissionRoute(
    router,
    'get',
    '/customers/export',
    'customers.view',
    permissions,
    exportCsv,
  );

  const previewImport: RequestHandler = async (request, response, next) => {
    try {
      const actor = response.locals.actor as Actor | undefined;
      if (!requirePartner(actor, response)) return;
      const csv = csvFromRequest(request.body);
      if (csv === undefined) return response.status(400).json({ code: 'INVALID_CUSTOMER_CSV' });
      const result = await importRows(actor!, csv);
      return response.json({
        accepted: result.accepted.map(({ row, value }) => ({ row, value })),
        issues: result.issues,
      });
    } catch (error) {
      if (error instanceof Error && error.message.startsWith('CSV_'))
        return response.status(400).json({ code: error.message });
      return next(error);
    }
  };
  registerPermissionRoute(
    router,
    'post',
    '/customers/import/preview',
    'customers.manage',
    permissions,
    previewImport,
  );

  const applyImport: RequestHandler = async (request, response, next) => {
    try {
      const actor = response.locals.actor as Actor | undefined;
      if (!requirePartner(actor, response)) return;
      const csv = csvFromRequest(request.body);
      if (csv === undefined) return response.status(400).json({ code: 'INVALID_CUSTOMER_CSV' });
      const result = await importRows(actor!, csv);
      const auditResult = await runAuditedMutation(
        audit,
        {
          actor: actor!,
          action: 'customer.csv_imported',
          entity: 'customer_import',
          entityId: new Types.ObjectId().toHexString(),
          ...(request.ip ? { ip: request.ip } : {}),
        },
        async () => {
          const imported = await repository.importBatch(
            actor,
            createHash('sha256').update(csv).digest('hex'),
            result.accepted.map(({ value }) => value),
            result.issues.length,
          );
          return {
            result: { importedCount: imported.importedCount, issues: result.issues },
            after: { importedCount: imported.importedCount, issueCount: result.issues.length },
          };
        },
      );
      return response.status(201).json(auditResult);
    } catch (error) {
      if (error instanceof Error && error.message.startsWith('CSV_'))
        return response.status(400).json({ code: error.message });
      return next(error);
    }
  };
  registerPermissionRoute(
    router,
    'post',
    '/customers/import',
    'customers.manage',
    permissions,
    applyImport,
  );
  const list: RequestHandler = async (_request, response, next) => {
    try {
      const actor = response.locals.actor as Actor | undefined;
      if (!requirePartner(actor, response)) return;
      return response.json({ items: await repository.list(actor) });
    } catch (error) {
      return next(error);
    }
  };
  registerPermissionRoute(router, 'get', '/customers', 'customers.view', permissions, list);

  const detail: RequestHandler = async (request, response, next) => {
    try {
      const actor = response.locals.actor as Actor | undefined;
      if (!requirePartner(actor, response)) return;
      const id = idSchema.safeParse(request.params.id);
      if (!id.success) return response.status(400).json({ code: 'INVALID_CUSTOMER_ID' });
      const customer = await repository.detail(actor, id.data);
      return customer
        ? response.json(customer)
        : response.status(404).json({ code: 'CUSTOMER_NOT_FOUND' });
    } catch (error) {
      return next(error);
    }
  };
  registerPermissionRoute(router, 'get', '/customers/:id', 'customers.view', permissions, detail);

  const create: RequestHandler = async (request, response, next) => {
    try {
      const actor = response.locals.actor as Actor | undefined;
      if (!requirePartner(actor, response)) return;
      const parsed = createSchema.safeParse(request.body);
      if (!parsed.success) return response.status(400).json({ code: 'INVALID_CUSTOMER' });
      const { duplicateAcknowledged, ...draft } = parsed.data;
      const matchedFields = await repository.possibleDuplicates(actor, draft);
      if (matchedFields.length && !duplicateAcknowledged)
        return response
          .status(409)
          .json({ code: 'POSSIBLE_DUPLICATE', details: { matchedFields } });
      const customerId = new Types.ObjectId();
      const result = await runAuditedMutation(
        audit,
        {
          actor: actor!,
          action: 'customer.created',
          entity: 'customer',
          entityId: customerId.toHexString(),
          ...(request.ip ? { ip: request.ip } : {}),
        },
        async () => {
          const customer = await repository.create(actor, draft as CustomerDraft, customerId);
          return {
            result: customer,
            after: {
              status: customer.status,
              panPresent: customer.panPresent,
              duplicateAcknowledged,
            },
          };
        },
      );
      return response.status(201).json(result);
    } catch (error) {
      return next(error);
    }
  };
  registerPermissionRoute(router, 'post', '/customers', 'customers.manage', permissions, create);

  const update: RequestHandler = async (request, response, next) => {
    try {
      const actor = response.locals.actor as Actor | undefined;
      if (!requirePartner(actor, response)) return;
      const id = idSchema.safeParse(request.params.id);
      const parsed = patchSchema.safeParse(request.body);
      if (!id.success || !parsed.success)
        return response.status(400).json({ code: 'INVALID_CUSTOMER' });
      const before = await repository.find(actor, id.data);
      if (!before) return response.status(404).json({ code: 'CUSTOMER_NOT_FOUND' });
      const { duplicateAcknowledged, ...patch } = parsed.data;
      if (patch.mobile !== undefined || patch.gstin !== undefined) {
        const matchedFields = await repository.possibleDuplicates(
          actor,
          {
            mobile: patch.mobile ?? before.mobile,
            gstin: patch.gstin ?? before.gstin ?? undefined,
          },
          id.data,
        );
        if (matchedFields.length && !duplicateAcknowledged)
          return response
            .status(409)
            .json({ code: 'POSSIBLE_DUPLICATE', details: { matchedFields } });
      }
      const result = await runAuditedMutation(
        audit,
        {
          actor: actor!,
          action: 'customer.updated',
          entity: 'customer',
          entityId: id.data,
          before: { status: before.status },
          ...(request.ip ? { ip: request.ip } : {}),
        },
        async () => {
          const normalizedPatch = Object.fromEntries(
            Object.entries(patch).map(([key, value]) => [key, value ?? '']),
          );
          const customer = await repository.update(
            actor,
            id.data,
            normalizedPatch as Partial<CustomerDraft>,
          );
          return {
            result: customer,
            ...(customer
              ? {
                  after: {
                    status: customer.status,
                    panPresent: customer.panPresent,
                    duplicateAcknowledged,
                  },
                }
              : {}),
          };
        },
      );
      return result
        ? response.json(result)
        : response.status(404).json({ code: 'CUSTOMER_NOT_FOUND' });
    } catch (error) {
      return next(error);
    }
  };
  registerPermissionRoute(
    router,
    'patch',
    '/customers/:id',
    'customers.manage',
    permissions,
    update,
  );

  const deactivate: RequestHandler = async (request, response, next) => {
    try {
      const actor = response.locals.actor as Actor | undefined;
      if (!requirePartner(actor, response)) return;
      const id = idSchema.safeParse(request.params.id);
      if (!id.success) return response.status(400).json({ code: 'INVALID_CUSTOMER_ID' });
      const before = await repository.find(actor, id.data);
      if (!before) return response.status(404).json({ code: 'CUSTOMER_NOT_FOUND' });
      const result = await runAuditedMutation(
        audit,
        {
          actor: actor!,
          action: 'customer.deactivated',
          entity: 'customer',
          entityId: id.data,
          before: { status: before.status },
          ...(request.ip ? { ip: request.ip } : {}),
        },
        async () => {
          const customer = await repository.update(actor, id.data, { status: 'inactive' });
          return { result: customer, ...(customer ? { after: { status: customer.status } } : {}) };
        },
      );
      return response.json(result);
    } catch (error) {
      return next(error);
    }
  };
  registerPermissionRoute(
    router,
    'post',
    '/customers/:id/deactivate',
    'customers.manage',
    permissions,
    deactivate,
  );
  return router;
}
