import { z } from 'zod';

const fieldTypes = [
  'text',
  'number',
  'date',
  'select',
  'multi_select',
  'checkbox',
  'textarea',
  'address',
  'file',
  'repeatable_group',
] as const;

const visibilitySchema = z
  .object({
    fieldId: z.string().regex(/^[a-z][a-z0-9_]{1,63}$/u),
    equals: z.union([z.string().max(300), z.number().finite(), z.boolean()]),
  })
  .strict();

const validationSchema = z
  .object({
    required: z.boolean().optional(),
    min: z.number().finite().optional(),
    max: z.number().finite().optional(),
    pattern: z.string().max(256).optional(),
  })
  .strict()
  .superRefine((value, context) => {
    if (value.min !== undefined && value.max !== undefined && value.min > value.max) {
      context.addIssue({
        code: 'custom',
        message: 'min must be less than or equal to max',
        path: ['min'],
      });
    }
    if (value.pattern !== undefined) {
      try {
        new RegExp(value.pattern, 'u');
      } catch {
        context.addIssue({
          code: 'custom',
          message: 'pattern must be a valid regular expression',
          path: ['pattern'],
        });
      }
    }
  });

const base = {
  id: z.string().regex(/^[a-z][a-z0-9_]{1,63}$/u),
  label: z.string().trim().min(1).max(160),
  required: z.boolean().default(false),
  validation: validationSchema.optional(),
  visibleWhen: visibilitySchema.optional(),
};

export const formFieldSchema = z.discriminatedUnion('type', [
  z.object({ ...base, type: z.literal('text') }).strict(),
  z.object({ ...base, type: z.literal('number') }).strict(),
  z.object({ ...base, type: z.literal('date') }).strict(),
  z
    .object({
      ...base,
      type: z.literal('select'),
      options: z.array(z.string().trim().min(1).max(120)).min(1).max(100),
    })
    .strict(),
  z
    .object({
      ...base,
      type: z.literal('multi_select'),
      options: z.array(z.string().trim().min(1).max(120)).min(1).max(100),
    })
    .strict(),
  z.object({ ...base, type: z.literal('checkbox') }).strict(),
  z.object({ ...base, type: z.literal('textarea') }).strict(),
  z.object({ ...base, type: z.literal('address') }).strict(),
  z
    .object({
      ...base,
      type: z.literal('file'),
      accept: z
        .array(z.string().regex(/^\.[a-z0-9]{1,10}$/iu))
        .max(20)
        .optional(),
    })
    .strict(),
  z
    .object({
      ...base,
      type: z.literal('repeatable_group'),
      fields: z
        .array(
          z
            .object({
              ...base,
              type: z.enum(
                fieldTypes.filter((type) => type !== 'repeatable_group') as [string, ...string[]],
              ),
            })
            .strict(),
        )
        .min(1)
        .max(30),
      minItems: z.number().int().min(0).max(100).default(0),
      maxItems: z.number().int().min(1).max(100),
    })
    .strict()
    .refine((field) => field.minItems <= field.maxItems),
]);

export const serviceFormSchema = z
  .object({
    sections: z
      .array(
        z
          .object({
            id: z.string().regex(/^[a-z][a-z0-9_]{1,63}$/u),
            title: z.string().trim().min(1).max(160),
            fields: z.array(formFieldSchema).min(1).max(50),
          })
          .strict(),
      )
      .min(1)
      .max(30),
  })
  .strict()
  .superRefine((form, context) => {
    const ids = new Set<string>();
    const fieldIds = new Set<string>();
    for (const [sectionIndex, section] of form.sections.entries()) {
      if (ids.has(section.id))
        context.addIssue({
          code: 'custom',
          message: 'Section IDs must be unique',
          path: ['sections', sectionIndex, 'id'],
        });
      ids.add(section.id);
      for (const [fieldIndex, field] of section.fields.entries()) {
        if (fieldIds.has(field.id))
          context.addIssue({
            code: 'custom',
            message: 'Field IDs must be unique',
            path: ['sections', sectionIndex, 'fields', fieldIndex, 'id'],
          });
        fieldIds.add(field.id);
      }
    }
    form.sections.forEach((section, sectionIndex) =>
      section.fields.forEach((field, fieldIndex) => {
        if (field.visibleWhen && !fieldIds.has(field.visibleWhen.fieldId)) {
          context.addIssue({
            code: 'custom',
            message: 'Conditional field reference must exist',
            path: ['sections', sectionIndex, 'fields', fieldIndex, 'visibleWhen', 'fieldId'],
          });
        }
      }),
    );
  });

export type ServiceFormSchema = z.infer<typeof serviceFormSchema>;
export type ServiceFormField = z.infer<typeof formFieldSchema>;
