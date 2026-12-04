import { serviceFormSchema, type ServiceFormField, type ServiceFormSchema } from '@crm/shared';

export type FormValidationIssue = Readonly<{ fieldId: string; code: string }>;
export type FormValidationResult = Readonly<{ valid: boolean; issues: FormValidationIssue[] }>;

function visible(field: ServiceFormField, values: Record<string, unknown>): boolean {
  return !field.visibleWhen || values[field.visibleWhen.fieldId] === field.visibleWhen.equals;
}

function validateField(
  field: ServiceFormField,
  value: unknown,
  values: Record<string, unknown>,
  issues: FormValidationIssue[],
  prefix = '',
) {
  const fieldId = prefix ? `${prefix}.${field.id}` : field.id;
  if (!visible(field, values)) return;
  if (field.type === 'repeatable_group') {
    const entries = value === undefined || value === null ? [] : value;
    if (
      !Array.isArray(entries) ||
      entries.length < field.minItems ||
      entries.length > field.maxItems
    ) {
      issues.push({ fieldId, code: 'item_count' });
      return;
    }
    entries.forEach((entry, index) => {
      if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
        issues.push({ fieldId: `${fieldId}.${index}`, code: 'object' });
        return;
      }
      const entryValues = entry as Record<string, unknown>;
      const childIds = new Set(field.fields.map((child) => child.id));
      for (const unknownId of Object.keys(entryValues).filter((id) => !childIds.has(id)))
        issues.push({ fieldId: `${fieldId}.${index}.${unknownId}`, code: 'unknown_field' });
      for (const child of field.fields)
        validateField(
          child as ServiceFormField,
          entryValues[child.id],
          entryValues,
          issues,
          `${fieldId}.${index}`,
        );
    });
    return;
  }
  const required = field.required || field.validation?.required === true;
  const empty =
    value === undefined ||
    value === null ||
    value === '' ||
    (Array.isArray(value) && value.length === 0);
  if (empty) {
    if (required) issues.push({ fieldId, code: 'required' });
    return;
  }
  const validation = field.validation;
  const badType = () => issues.push({ fieldId, code: 'type' });
  if (field.type === 'number') {
    if (typeof value !== 'number' || !Number.isFinite(value) || !Number.isSafeInteger(value)) {
      badType();
      return;
    }
    if (validation?.min !== undefined && value < validation.min)
      issues.push({ fieldId, code: 'min' });
    if (validation?.max !== undefined && value > validation.max)
      issues.push({ fieldId, code: 'max' });
  } else if (field.type === 'checkbox') {
    if (typeof value !== 'boolean') badType();
  } else if (field.type === 'multi_select') {
    if (
      !Array.isArray(value) ||
      value.some((item) => typeof item !== 'string' || !field.options.includes(item))
    )
      badType();
  } else if (field.type === 'select') {
    if (typeof value !== 'string' || !field.options.includes(value)) badType();
  } else if (field.type === 'file') {
    if (typeof value !== 'string' || value.length > 512) badType();
  } else {
    if (typeof value !== 'string') {
      badType();
      return;
    }
    if (validation?.min !== undefined && value.length < validation.min)
      issues.push({ fieldId, code: 'min' });
    if (validation?.max !== undefined && value.length > validation.max)
      issues.push({ fieldId, code: 'max' });
    if (validation?.pattern && !new RegExp(validation.pattern, 'u').test(value))
      issues.push({ fieldId, code: 'pattern' });
  }
}

export function validateFormResponse(schemaInput: unknown, values: unknown): FormValidationResult {
  const parsedSchema = serviceFormSchema.safeParse(schemaInput);
  if (!parsedSchema.success || !values || typeof values !== 'object' || Array.isArray(values)) {
    return { valid: false, issues: [{ fieldId: '', code: 'invalid_schema_or_response' }] };
  }
  const response = values as Record<string, unknown>;
  const allowed = new Set(
    parsedSchema.data.sections.flatMap((section) => section.fields.map((field) => field.id)),
  );
  const issues: FormValidationIssue[] = Object.keys(response)
    .filter((id) => !allowed.has(id))
    .map((fieldId) => ({ fieldId, code: 'unknown_field' }));
  for (const section of parsedSchema.data.sections) {
    for (const field of section.fields) validateField(field, response[field.id], response, issues);
  }
  return { valid: issues.length === 0, issues };
}

export function assertServiceFormSchema(schema: unknown): ServiceFormSchema {
  return serviceFormSchema.parse(schema);
}
