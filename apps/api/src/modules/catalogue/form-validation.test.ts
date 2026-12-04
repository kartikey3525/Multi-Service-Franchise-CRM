import { describe, expect, it } from 'vitest';
import { validateFormResponse } from './form-validation.js';

const schema = {
  sections: [
    {
      id: 'main',
      title: 'Main',
      fields: [
        { id: 'choice', type: 'select', label: 'Choice', options: ['yes', 'no'], required: true },
        {
          id: 'note',
          type: 'text',
          label: 'Note',
          validation: { min: 2, max: 5, pattern: '^[a-z]+$' },
          visibleWhen: { fieldId: 'choice', equals: 'yes' },
        },
        { id: 'age', type: 'number', label: 'Age', validation: { min: 1, max: 120 } },
        { id: 'accepted', type: 'checkbox', label: 'Accepted' },
        {
          id: 'items',
          type: 'repeatable_group',
          label: 'Items',
          minItems: 1,
          maxItems: 3,
          fields: [{ id: 'name', type: 'text', label: 'Name', required: true }],
        },
      ],
    },
  ],
};

describe('API service form response validator', () => {
  it('validates required values, field types, bounds, patterns and repeatable groups', () => {
    expect(
      validateFormResponse(schema, {
        choice: 'yes',
        note: 'okay',
        age: 20,
        accepted: true,
        items: [{ name: 'one' }],
      }),
    ).toEqual({ valid: true, issues: [] });
    expect(
      validateFormResponse(schema, {
        choice: 'yes',
        note: '!',
        age: 0,
        accepted: 'yes',
        items: [],
      }).issues,
    ).toEqual(
      expect.arrayContaining([
        { fieldId: 'note', code: 'min' },
        { fieldId: 'note', code: 'pattern' },
        { fieldId: 'age', code: 'min' },
        { fieldId: 'accepted', code: 'type' },
        { fieldId: 'items', code: 'item_count' },
      ]),
    );
  });
  it('ignores hidden fields, requires visible fields and rejects unknown fields', () => {
    expect(
      validateFormResponse(schema, {
        choice: 'no',
        age: 20,
        accepted: false,
        items: [{ name: 'ok' }],
        unknown: 'x',
      }).issues,
    ).toEqual([{ fieldId: 'unknown', code: 'unknown_field' }]);
    expect(
      validateFormResponse(schema, { age: 20, accepted: false, items: [{ name: 'ok' }] }).issues,
    ).toEqual([{ fieldId: 'choice', code: 'required' }]);
  });
  it('allows an omitted optional empty group but rejects unknown child values', () => {
    const optionalGroup = {
      sections: [
        {
          id: 'section',
          title: 'S',
          fields: [
            {
              id: 'rows',
              type: 'repeatable_group',
              label: 'Rows',
              minItems: 0,
              maxItems: 2,
              fields: [{ id: 'row_name', type: 'text', label: 'Row' }],
            },
          ],
        },
      ],
    };
    expect(validateFormResponse(optionalGroup, {}).valid).toBe(true);
    expect(
      validateFormResponse(optionalGroup, { rows: [{ row_name: 'ok', extra: 'blocked' }] }).issues,
    ).toContainEqual({ fieldId: 'rows.0.extra', code: 'unknown_field' });
  });
});
