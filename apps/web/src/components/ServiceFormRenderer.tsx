import { useState } from 'react';
import type { ServiceFormField, ServiceFormSchema } from '@crm/shared';
import messages from '../messages/en.json';

type Values = Record<string, unknown>;
type Props = Readonly<{
  schema: ServiceFormSchema;
  values?: Values;
  disabled?: boolean;
  onChange?: (values: Values) => void;
  onFileSelected?: (fieldId: string, file: File) => void;
}>;
const copy = messages.adminArea.formBuilder;

function isVisible(field: ServiceFormField, values: Values) {
  return !field.visibleWhen || values[field.visibleWhen.fieldId] === field.visibleWhen.equals;
}

export function ServiceFormRenderer({
  schema,
  values: externalValues,
  disabled = false,
  onChange,
  onFileSelected,
}: Props) {
  const [internalValues, setInternalValues] = useState<Values>({});
  const values = externalValues ?? internalValues;
  function setValue(id: string, value: unknown) {
    const next = { ...values, [id]: value };
    if (!externalValues) setInternalValues(next);
    onChange?.(next);
  }
  function renderField(
    field: ServiceFormField,
    fieldValues: Values,
    change: (id: string, value: unknown) => void,
    suffix = '',
  ) {
    if (!isVisible(field, fieldValues)) return null;
    const id = suffix ? `${suffix}.${field.id}` : field.id;
    const value = fieldValues[field.id];
    const control =
      field.type === 'checkbox' ? (
        <input
          id={id}
          type="checkbox"
          checked={value === true}
          required={field.required}
          disabled={disabled}
          onChange={(event) => change(field.id, event.target.checked)}
        />
      ) : field.type === 'select' || field.type === 'multi_select' ? (
        <select
          id={id}
          value={
            field.type === 'multi_select' && Array.isArray(value)
              ? (value as string[])
              : typeof value === 'string'
                ? value
                : ''
          }
          multiple={field.type === 'multi_select'}
          required={field.required}
          disabled={disabled}
          onChange={(event) =>
            change(
              field.id,
              field.type === 'multi_select'
                ? Array.from(event.currentTarget.selectedOptions, (option) => option.value)
                : event.target.value,
            )
          }
        >
          <option value="">{copy.selectOption}</option>
          {field.options.map((option) => (
            <option key={option} value={option}>
              {option}
            </option>
          ))}
        </select>
      ) : field.type === 'textarea' || field.type === 'address' ? (
        <textarea
          id={id}
          value={typeof value === 'string' ? value : ''}
          required={field.required}
          minLength={typeof field.validation?.min === 'number' ? field.validation.min : undefined}
          maxLength={typeof field.validation?.max === 'number' ? field.validation.max : undefined}
          disabled={disabled}
          onChange={(event) => change(field.id, event.target.value)}
        />
      ) : field.type === 'file' ? (
        <input
          id={id}
          type="file"
          accept={field.accept?.join(',')}
          required={field.required}
          disabled={disabled || !onFileSelected}
          onChange={(event) => {
            const file = event.currentTarget.files?.[0];
            if (file) onFileSelected?.(field.id, file);
            event.currentTarget.value = '';
          }}
        />
      ) : field.type === 'repeatable_group' ? (
        <div className="service-form-repeatable">
          <button
            type="button"
            disabled={disabled || (Array.isArray(value) && value.length >= field.maxItems)}
            onClick={() => change(field.id, [...(Array.isArray(value) ? value : []), {}])}
          >
            {copy.addEntry}
          </button>
          {(Array.isArray(value) ? (value as Values[]) : []).map((entry, index) => (
            <fieldset key={index}>
              <legend>
                {copy.entryLabel} {index + 1}
              </legend>
              {field.fields.map((child) =>
                renderField(
                  child as ServiceFormField,
                  entry,
                  (childId, childValue) =>
                    change(
                      field.id,
                      (Array.isArray(value) ? (value as Values[]) : []).map((row, rowIndex) =>
                        rowIndex === index ? { ...row, [childId]: childValue } : row,
                      ),
                    ),
                  `${field.id}.${index}`,
                ),
              )}
              <button
                type="button"
                disabled={disabled || (value as Values[]).length <= field.minItems}
                onClick={() =>
                  change(
                    field.id,
                    (value as Values[]).filter((_, rowIndex) => rowIndex !== index),
                  )
                }
              >
                {copy.removeEntry}
              </button>
            </fieldset>
          ))}
        </div>
      ) : (
        <input
          id={id}
          type={field.type === 'number' ? 'number' : field.type === 'date' ? 'date' : 'text'}
          value={typeof value === 'string' || typeof value === 'number' ? value : ''}
          required={field.required}
          min={
            field.type === 'number' && typeof field.validation?.min === 'number'
              ? field.validation.min
              : undefined
          }
          max={
            field.type === 'number' && typeof field.validation?.max === 'number'
              ? field.validation.max
              : undefined
          }
          minLength={
            field.type !== 'number' && typeof field.validation?.min === 'number'
              ? field.validation.min
              : undefined
          }
          maxLength={
            field.type !== 'number' && typeof field.validation?.max === 'number'
              ? field.validation.max
              : undefined
          }
          pattern={field.validation?.pattern}
          disabled={disabled}
          onChange={(event) =>
            change(
              field.id,
              field.type === 'number'
                ? event.target.value === ''
                  ? ''
                  : Number(event.target.value)
                : event.target.value,
            )
          }
        />
      );
    return (
      <label className="service-form-field" key={id} htmlFor={id}>
        <span>
          {field.label}
          {field.required ? ' *' : ''}
        </span>
        {control}
      </label>
    );
  }
  return (
    <div className="service-form-renderer">
      {schema.sections.map((section) => (
        <section key={section.id}>
          <h3>{section.title}</h3>
          {section.fields.map((field) => renderField(field, values, setValue))}
        </section>
      ))}
    </div>
  );
}
