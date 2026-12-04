import { describe, expect, it } from 'vitest';
import {
  applicationStatuses,
  money,
  orderStatuses,
  partnerStatuses,
  permissionKeys,
  splitGst,
  serviceFormSchema,
  topUpStatuses,
} from './index.js';

describe('shared domain contracts', () => {
  it('keeps permission keys and statuses unique', () => {
    for (const values of [
      permissionKeys,
      partnerStatuses,
      applicationStatuses,
      orderStatuses,
      topUpStatuses,
    ]) {
      expect(new Set(values).size).toBe(values.length);
      expect(values.length).toBeGreaterThan(0);
    }
  });
});

describe('versioned service form contract', () => {
  const valid = {
    sections: [
      {
        id: 'details',
        title: 'Details',
        fields: [
          { id: 'kind', type: 'select', label: 'Kind', options: ['A', 'B'], required: true },
          {
            id: 'description',
            type: 'textarea',
            label: 'Description',
            validation: { min: 1, max: 200, pattern: '^[a-z]+$' },
            visibleWhen: { fieldId: 'kind', equals: 'A' },
          },
          {
            id: 'children',
            type: 'repeatable_group',
            label: 'Children',
            minItems: 0,
            maxItems: 4,
            fields: [{ id: 'child_name', type: 'text', label: 'Name' }],
          },
        ],
      },
    ],
  };
  it('accepts bounded form sections, field types, validations and conditional rules', () => {
    expect(serviceFormSchema.safeParse(valid).success).toBe(true);
  });
  it.each([
    {
      ...valid,
      sections: [
        { ...valid.sections[0], fields: [{ id: 'x', type: 'select', label: 'X', options: [] }] },
      ],
    },
    {
      ...valid,
      sections: [
        {
          ...valid.sections[0],
          fields: [{ id: 'x', type: 'text', label: 'X', validation: { min: 5, max: 1 } }],
        },
      ],
    },
    {
      ...valid,
      sections: [
        {
          ...valid.sections[0],
          fields: [{ id: 'x', type: 'text', label: 'X', validation: { pattern: '[' } }],
        },
      ],
    },
    {
      ...valid,
      sections: [
        {
          ...valid.sections[0],
          fields: [
            {
              id: 'x',
              type: 'text',
              label: 'X',
              visibleWhen: { fieldId: 'missing', equals: true },
            },
          ],
        },
      ],
    },
    {
      ...valid,
      sections: [
        {
          ...valid.sections[0],
          fields: [
            { id: 'same', type: 'text', label: 'X' },
            { id: 'same', type: 'number', label: 'Y' },
          ],
        },
      ],
    },
  ])('rejects invalid bounds, patterns, references or duplicate IDs', (candidate) => {
    expect(serviceFormSchema.safeParse(candidate).success).toBe(false);
  });
});

describe('money', () => {
  it.each([-Number.MAX_SAFE_INTEGER, -1, 0, 1, Number.MAX_SAFE_INTEGER])(
    'stores safe integer paise exactly: %i',
    (paise) => {
      expect(money(paise)).toEqual({ paise });
    },
  );

  it.each([1.5, Number.NaN, Number.POSITIVE_INFINITY, Number.MAX_SAFE_INTEGER + 1])(
    'rejects non-integer or unsafe paise: %s',
    (paise) => {
      expect(() => money(paise)).toThrow(TypeError);
    },
  );

  it('rounds GST half paise away from zero using integer arithmetic', () => {
    // 1 paise at 50% is exactly half a paise.
    expect(splitGst(money(1), 5_000, false).igstPaise).toBe(1);
    expect(splitGst(money(-1), 5_000, false).igstPaise).toBe(-1);
    expect(splitGst(money(1), 4_999, false).igstPaise).toBe(0);
  });

  it('splits interstate GST into IGST only', () => {
    expect(splitGst(money(10_000), 1_800, false)).toEqual({
      cgstPaise: 0,
      sgstPaise: 0,
      igstPaise: 1_800,
      totalPaise: 1_800,
    });
  });

  it('splits intrastate GST evenly, assigning an odd paisa to SGST', () => {
    expect(splitGst(money(1_000), 1_500, true)).toEqual({
      cgstPaise: 75,
      sgstPaise: 75,
      igstPaise: 0,
      totalPaise: 150,
    });
    expect(splitGst(money(1), 10_000, true)).toEqual({
      cgstPaise: 0,
      sgstPaise: 1,
      igstPaise: 0,
      totalPaise: 1,
    });
  });

  it('handles negative tax reversals symmetrically', () => {
    expect(splitGst(money(-1_000), 1_500, true)).toEqual({
      cgstPaise: -75,
      sgstPaise: -75,
      igstPaise: 0,
      totalPaise: -150,
    });
  });

  it('rejects invalid rates and unsafe taxable amounts', () => {
    expect(() => splitGst(money(100), -1, true)).toThrow(RangeError);
    expect(() => splitGst(money(100), 1.5, true)).toThrow(RangeError);
    expect(() => splitGst({ paise: Number.MAX_SAFE_INTEGER + 1 }, 1_800, true)).toThrow(TypeError);
  });
});
