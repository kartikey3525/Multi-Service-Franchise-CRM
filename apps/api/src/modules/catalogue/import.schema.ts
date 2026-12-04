import { z } from 'zod';
import { serviceFormSchema } from '@crm/shared';

const documentSchema = z
  .object({
    docType: z.string().trim().min(1).max(100),
    required: z.boolean(),
    helpText: z.string().trim().min(1).max(1_000),
  })
  .strict();

const importedServiceSchema = z
  .object({
    key: z.string().regex(/^[a-z0-9][a-z0-9-]{1,78}[a-z0-9]$/u),
    name: z.string().trim().min(1).max(160),
    description: z.string().trim().min(1).max(4_000),
    pricePaise: z.number().int().safe().min(0),
    gstRateBp: z.number().int().safe().min(0).max(100_000),
    tatHours: z.number().int().safe().min(1),
    allowedPlanKeys: z
      .array(z.string().regex(/^[a-z0-9][a-z0-9_-]{1,78}[a-z0-9]$/u))
      .max(100)
      .default([]),
    form: serviceFormSchema,
    documents: z.array(documentSchema).max(50),
    deliverables: z.array(z.string().trim().min(1).max(500)).max(50).default([]),
  })
  .strict()
  .superRefine((service, context) => {
    const totalPaise =
      BigInt(service.pricePaise) +
      (BigInt(service.pricePaise) * BigInt(service.gstRateBp) + 5_000n) / 10_000n;
    if (totalPaise > BigInt(Number.MAX_SAFE_INTEGER))
      context.addIssue({
        code: 'custom',
        path: ['pricePaise'],
        message: 'Price plus configured GST must remain within safe integer paise',
      });
    const seen = new Set<string>();
    service.documents.forEach((document, index) => {
      if (seen.has(document.docType))
        context.addIssue({
          code: 'custom',
          path: ['documents', index, 'docType'],
          message: 'Document types must be unique within a service',
        });
      seen.add(document.docType);
    });
    if (new Set(service.allowedPlanKeys).size !== service.allowedPlanKeys.length)
      context.addIssue({
        code: 'custom',
        path: ['allowedPlanKeys'],
        message: 'Plan visibility keys must be unique within a service',
      });
    if (new Set(service.deliverables).size !== service.deliverables.length)
      context.addIssue({
        code: 'custom',
        path: ['deliverables'],
        message: 'Deliverables must be unique within a service',
      });
  });

export const catalogueImportSchema = z
  .object({
    category: z
      .object({
        key: z.string().regex(/^[a-z0-9][a-z0-9-]{1,78}[a-z0-9]$/u),
        name: z.string().trim().min(1).max(160),
        sortOrder: z.number().int().safe().min(0),
      })
      .strict(),
    services: z.array(importedServiceSchema).min(1).max(250),
  })
  .strict()
  .superRefine((catalogue, context) => {
    const seen = new Set<string>();
    catalogue.services.forEach((service, index) => {
      if (seen.has(service.key))
        context.addIssue({
          code: 'custom',
          path: ['services', index, 'key'],
          message: 'Service keys must be unique within a catalogue file',
        });
      seen.add(service.key);
    });
  });

export type CatalogueImport = z.infer<typeof catalogueImportSchema>;
