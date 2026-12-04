import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import { runAuditedMutation } from '../audit/audit.service.js';
import type { AuditRepository } from '../audit/audit.repository.js';
import type { Actor } from '../identity/actor.js';
import type { PermissionResolver } from '../identity/permissions.js';
import { registerPermissionRoute } from '../identity/permissions.js';
import { MongooseCatalogueImportRepository } from './import.repository.js';
import { CatalogueImportError, CatalogueImportService } from './import.service.js';
import {
  MongooseAdminCatalogueRepository,
  type CategoryDraft,
  type CategoryPatch,
  type ServiceDraft,
  type ServicePatch,
} from './admin.repository.js';

const idSchema = z.string().regex(/^[a-f\d]{24}$/iu);
const keySchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(2)
  .max(80)
  .regex(/^[a-z0-9_]+$/u);
const categoryShape = z.object({
  key: keySchema,
  name: z.string().trim().min(1).max(160),
  sortOrder: z.number().int().safe().min(0),
});
const categoryCreateSchema = categoryShape.strict();
const categoryPatchSchema = categoryShape
  .partial()
  .extend({ active: z.boolean().optional() })
  .strict()
  .refine((value) => Object.keys(value).length > 0);
const serviceShape = z.object({
  categoryId: idSchema,
  key: keySchema,
  name: z.string().trim().min(1).max(160),
  description: z.string().trim().min(1).max(4_000),
  pricePaise: z.number().int().safe().min(0),
  gstRateBp: z.number().int().safe().min(0).max(100_000),
  tatHours: z.number().int().safe().min(1),
  allowedPlanIds: z.array(idSchema).max(100),
});
const serviceCreateSchema = serviceShape.strict();
const servicePatchSchema = serviceShape
  .partial()
  .strict()
  .refine((value) => Object.keys(value).length > 0);

function requireAdmin(actor: Actor | undefined, response: Parameters<RequestHandler>[1]) {
  if (!actor || actor.kind !== 'admin') {
    response.status(actor ? 403 : 401).json({ code: actor ? 'FORBIDDEN' : 'UNAUTHENTICATED' });
    return false;
  }
  return true;
}

export function createAdminCatalogueRouter(
  permissions: PermissionResolver,
  audit: AuditRepository,
  repository = new MongooseAdminCatalogueRepository(),
  imports = new MongooseCatalogueImportRepository(),
): Router {
  const router = Router();
  const releaseService = new CatalogueImportService(imports);

  const listReleases: RequestHandler = async (_request, response, next) => {
    try {
      const actor = response.locals.actor as Actor | undefined;
      if (!requireAdmin(actor, response)) return;
      response.json({ items: await imports.listReleases() });
    } catch (error) {
      return next(error);
    }
  };
  registerPermissionRoute(
    router,
    'get',
    '/admin/catalogue/releases',
    'services.view',
    permissions,
    listReleases,
  );

  const releaseFilesSchema = z
    .object({
      files: z
        .array(
          z
            .object({
              fileName: z.string().regex(/^[a-zA-Z0-9_.-]{1,100}\.ya?ml$/iu),
              source: z.string().min(1).max(1_000_000),
            })
            .strict(),
        )
        .min(1)
        .max(100),
    })
    .strict()
    .refine(
      (value) => value.files.reduce((size, file) => size + file.source.length, 0) <= 4_000_000,
    )
    .refine(
      (value) => new Set(value.files.map(({ fileName }) => fileName)).size === value.files.length,
    );
  const releaseApplySchema = releaseFilesSchema
    .extend({
      expectedReleaseHash: z.string().regex(/^[a-f0-9]{64}$/u),
      expectedBaseHash: z
        .string()
        .regex(/^[a-f0-9]{64}$/u)
        .nullable(),
    })
    .strict();

  const previewRelease: RequestHandler = async (request, response, next) => {
    try {
      const actor = response.locals.actor as Actor | undefined;
      const parsed = releaseFilesSchema.safeParse(request.body);
      if (!requireAdmin(actor, response)) return;
      if (!parsed.success) return response.status(400).json({ code: 'INVALID_CATALOGUE_FILES' });
      const result = await releaseService.runFiles(parsed.data.files, { mode: 'dry-run' });
      response.json(result);
    } catch (error) {
      if (error instanceof CatalogueImportError)
        return response.status(400).json({ code: error.code, detail: error.message });
      if (error instanceof Error && error.message === 'CATALOGUE_PLAN_VISIBILITY_INVALID')
        return response.status(400).json({ code: error.message });
      if (error instanceof Error && error.message === 'CATALOGUE_RELEASE_CONFLICT')
        return response.status(409).json({ code: error.message });
      return next(error);
    }
  };
  registerPermissionRoute(
    router,
    'post',
    '/admin/catalogue/releases/preview',
    'services.manage',
    permissions,
    previewRelease,
  );

  const applyRelease: RequestHandler = async (request, response, next) => {
    try {
      const actor = response.locals.actor as Actor | undefined;
      const parsed = releaseApplySchema.safeParse(request.body);
      if (!requireAdmin(actor, response)) return;
      if (!parsed.success) return response.status(400).json({ code: 'INVALID_CATALOGUE_FILES' });
      const result = await runAuditedMutation(
        audit,
        {
          actor: actor!,
          action: 'catalogue.release.applied',
          entity: 'catalogue_release',
          entityId: 'pending',
          ...(request.ip ? { ip: request.ip } : {}),
        },
        async () => {
          const imported = await releaseService.runFiles(parsed.data.files, {
            mode: 'apply',
            expectedReleaseHash: parsed.data.expectedReleaseHash,
            expectedBaseHash: parsed.data.expectedBaseHash,
          });
          return {
            result: imported,
            after: {
              releaseHash: imported.releaseHash,
              files: imported.files,
              services: imported.services,
              diff: imported.diff,
              noOp: imported.applied?.noOp ?? false,
            },
          };
        },
      );
      response.json(result);
    } catch (error) {
      if (error instanceof CatalogueImportError)
        return response.status(400).json({ code: error.code, detail: error.message });
      if (error instanceof Error && error.message === 'CATALOGUE_PLAN_VISIBILITY_INVALID')
        return response.status(400).json({ code: error.message });
      if (error instanceof Error && error.message === 'CATALOGUE_RELEASE_CONFLICT')
        return response.status(409).json({ code: error.message });
      if (error instanceof Error && error.message === 'CATALOGUE_PREVIEW_MISMATCH')
        return response.status(409).json({ code: error.message });
      return next(error);
    }
  };
  registerPermissionRoute(
    router,
    'post',
    '/admin/catalogue/releases/apply',
    'services.manage',
    permissions,
    applyRelease,
  );

  const categories: RequestHandler = async (_request, response, next) => {
    try {
      const actor = response.locals.actor as Actor | undefined;
      if (!requireAdmin(actor, response)) return;
      response.json({ items: await repository.listCategories() });
    } catch (error) {
      return next(error);
    }
  };
  registerPermissionRoute(
    router,
    'get',
    '/admin/categories',
    'services.view',
    permissions,
    categories,
  );

  const createCategory: RequestHandler = async (request, response, next) => {
    try {
      const actor = response.locals.actor as Actor | undefined;
      const parsed = categoryCreateSchema.safeParse(request.body);
      if (!requireAdmin(actor, response)) return;
      if (!parsed.success) return response.status(400).json({ code: 'INVALID_CATEGORY' });
      const result = await runAuditedMutation(
        audit,
        {
          actor: actor!,
          action: 'catalogue.category.created',
          entity: 'service_category',
          entityId: parsed.data.key,
          ...(request.ip ? { ip: request.ip } : {}),
        },
        async () => {
          const category = await repository.createCategory(parsed.data as CategoryDraft);
          return { result: category, after: { key: category.key, active: category.active } };
        },
      );
      response.status(201).json(result);
    } catch (error) {
      if (isDuplicate(error)) return response.status(409).json({ code: 'CATEGORY_KEY_EXISTS' });
      return next(error);
    }
  };
  registerPermissionRoute(
    router,
    'post',
    '/admin/categories',
    'services.manage',
    permissions,
    createCategory,
  );

  const updateCategory: RequestHandler = async (request, response, next) => {
    try {
      const actor = response.locals.actor as Actor | undefined;
      const id = idSchema.safeParse(request.params.id);
      const parsed = categoryPatchSchema.safeParse(request.body);
      if (!requireAdmin(actor, response)) return;
      if (!id.success || !parsed.success)
        return response.status(400).json({ code: 'INVALID_CATEGORY' });
      const before = await repository.findCategory(id.data);
      if (!before) return response.status(404).json({ code: 'CATEGORY_NOT_FOUND' });
      if (parsed.data.active === false && (await repository.categoryHasServices(id.data)))
        return response.status(409).json({ code: 'CATEGORY_HAS_SERVICES' });
      const result = await runAuditedMutation(
        audit,
        {
          actor: actor!,
          action: 'catalogue.category.updated',
          entity: 'service_category',
          entityId: id.data,
          before: { key: before.key, active: before.active },
          ...(request.ip ? { ip: request.ip } : {}),
        },
        async () => {
          const updated = await repository.updateCategory(id.data, parsed.data as CategoryPatch);
          return {
            result: updated,
            ...(updated ? { after: { key: updated.key, active: updated.active } } : {}),
          };
        },
      );
      response.json(result);
    } catch (error) {
      if (isDuplicate(error)) return response.status(409).json({ code: 'CATEGORY_KEY_EXISTS' });
      return next(error);
    }
  };
  registerPermissionRoute(
    router,
    'patch',
    '/admin/categories/:id',
    'services.manage',
    permissions,
    updateCategory,
  );

  const services: RequestHandler = async (_request, response, next) => {
    try {
      const actor = response.locals.actor as Actor | undefined;
      if (!requireAdmin(actor, response)) return;
      const [items, categoryItems, plans] = await Promise.all([
        repository.listServices(),
        repository.listCategories(),
        repository.listPlanVisibility(),
      ]);
      response.json({ items, categories: categoryItems, plans });
    } catch (error) {
      return next(error);
    }
  };
  registerPermissionRoute(router, 'get', '/admin/services', 'services.view', permissions, services);

  const reviewReport: RequestHandler = async (_request, response, next) => {
    try {
      const actor = response.locals.actor as Actor | undefined;
      if (!requireAdmin(actor, response)) return;
      response.json({ items: await repository.listReviewReport() });
    } catch (error) {
      return next(error);
    }
  };
  registerPermissionRoute(
    router,
    'get',
    '/admin/catalogue/review-report',
    'services.view',
    permissions,
    reviewReport,
  );

  const createService: RequestHandler = async (request, response, next) => {
    try {
      const actor = response.locals.actor as Actor | undefined;
      const parsed = serviceCreateSchema.safeParse(request.body);
      if (!requireAdmin(actor, response)) return;
      if (!parsed.success) return response.status(400).json({ code: 'INVALID_SERVICE' });
      const result = await runAuditedMutation(
        audit,
        {
          actor: actor!,
          action: 'catalogue.service.created',
          entity: 'service',
          entityId: parsed.data.key,
          ...(request.ip ? { ip: request.ip } : {}),
        },
        async () => {
          const service = await repository.createService(parsed.data as ServiceDraft);
          return { result: service, after: serviceAuditSnapshot(service) };
        },
      );
      response.status(201).json(result);
    } catch (error) {
      if (isDuplicate(error)) return response.status(409).json({ code: 'SERVICE_KEY_EXISTS' });
      if (error instanceof Error && error.message === 'CATEGORY_NOT_FOUND')
        return response.status(404).json({ code: 'CATEGORY_NOT_FOUND' });
      if (error instanceof Error && error.message === 'PLAN_NOT_FOUND')
        return response.status(400).json({ code: 'INVALID_PLAN_VISIBILITY' });
      return next(error);
    }
  };
  registerPermissionRoute(
    router,
    'post',
    '/admin/services',
    'services.manage',
    permissions,
    createService,
  );

  const updateService: RequestHandler = async (request, response, next) => {
    try {
      const actor = response.locals.actor as Actor | undefined;
      const id = idSchema.safeParse(request.params.id);
      const parsed = servicePatchSchema.safeParse(request.body);
      if (!requireAdmin(actor, response)) return;
      if (!id.success || !parsed.success)
        return response.status(400).json({ code: 'INVALID_SERVICE' });
      const before = await repository.findService(id.data);
      if (!before) return response.status(404).json({ code: 'SERVICE_NOT_FOUND' });
      const result = await runAuditedMutation(
        audit,
        {
          actor: actor!,
          action: 'catalogue.service.updated',
          entity: 'service',
          entityId: id.data,
          before: serviceAuditSnapshot(before),
          ...(request.ip ? { ip: request.ip } : {}),
        },
        async () => {
          const updated = await repository.updateService(id.data, parsed.data as ServicePatch);
          return { result: updated, ...(updated ? { after: serviceAuditSnapshot(updated) } : {}) };
        },
      );
      response.json(result);
    } catch (error) {
      if (isDuplicate(error)) return response.status(409).json({ code: 'SERVICE_KEY_EXISTS' });
      if (error instanceof Error && error.message === 'CATEGORY_NOT_FOUND')
        return response.status(404).json({ code: 'CATEGORY_NOT_FOUND' });
      if (error instanceof Error && error.message === 'PLAN_NOT_FOUND')
        return response.status(400).json({ code: 'INVALID_PLAN_VISIBILITY' });
      return next(error);
    }
  };
  registerPermissionRoute(
    router,
    'patch',
    '/admin/services/:id',
    'services.manage',
    permissions,
    updateService,
  );

  const archiveService: RequestHandler = async (request, response, next) => {
    try {
      const actor = response.locals.actor as Actor | undefined;
      const id = idSchema.safeParse(request.params.id);
      if (!requireAdmin(actor, response)) return;
      if (!id.success) return response.status(400).json({ code: 'INVALID_SERVICE' });
      const before = await repository.findService(id.data);
      if (!before) return response.status(404).json({ code: 'SERVICE_NOT_FOUND' });
      const result = await runAuditedMutation(
        audit,
        {
          actor: actor!,
          action: 'catalogue.service.archived',
          entity: 'service',
          entityId: id.data,
          before: serviceAuditSnapshot(before),
          ...(request.ip ? { ip: request.ip } : {}),
        },
        async () => {
          const archived = await repository.archiveService(id.data);
          return {
            result: archived,
            ...(archived ? { after: serviceAuditSnapshot(archived) } : {}),
          };
        },
      );
      response.json(result);
    } catch (error) {
      return next(error);
    }
  };
  registerPermissionRoute(
    router,
    'post',
    '/admin/services/:id/archive',
    'services.manage',
    permissions,
    archiveService,
  );

  const activateService: RequestHandler = async (request, response, next) => {
    try {
      const actor = response.locals.actor as Actor | undefined;
      const id = idSchema.safeParse(request.params.id);
      if (!requireAdmin(actor, response)) return;
      if (!id.success) return response.status(400).json({ code: 'INVALID_SERVICE' });
      if (process.env.CATALOGUE_ACTIVATION_ENABLED !== 'true')
        return response.status(423).json({ code: 'CATALOGUE_ACTIVATION_CLOSED' });
      const before = await repository.findService(id.data);
      if (!before) return response.status(404).json({ code: 'SERVICE_NOT_FOUND' });
      const result = await runAuditedMutation(
        audit,
        {
          actor: actor!,
          action: 'catalogue.service.activated',
          entity: 'service',
          entityId: id.data,
          before: serviceAuditSnapshot(before),
          ...(request.ip ? { ip: request.ip } : {}),
        },
        async () => {
          const activated = await repository.activateApprovedService(id.data);
          return {
            result: activated,
            ...(activated ? { after: serviceAuditSnapshot(activated) } : {}),
          };
        },
      );
      response.json(result);
    } catch (error) {
      if (error instanceof Error && error.message.startsWith('CATALOGUE_ACTIVATION_'))
        return response.status(423).json({ code: error.message });
      return next(error);
    }
  };
  registerPermissionRoute(
    router,
    'post',
    '/admin/services/:id/activate',
    'services.manage',
    permissions,
    activateService,
  );

  return router;
}

function serviceAuditSnapshot(service: {
  id: string;
  key: string;
  categoryId: string;
  pricePaise: number;
  gstRateBp: number;
  tatHours: number;
  allowedPlanIds: string[];
  active: boolean;
  needsReview: boolean;
}) {
  return {
    id: service.id,
    key: service.key,
    categoryId: service.categoryId,
    pricePaise: service.pricePaise,
    gstRateBp: service.gstRateBp,
    tatHours: service.tatHours,
    allowedPlanIds: service.allowedPlanIds,
    active: service.active,
    needsReview: service.needsReview,
  };
}

function isDuplicate(error: unknown) {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === 11000;
}
