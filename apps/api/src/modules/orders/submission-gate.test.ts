import { describe, expect, it } from 'vitest';
import {
  orderSubmissionGateError,
  approvedServiceTerms,
  recomputeOrderAmounts,
  submissionValidation,
} from './submission-gate.js';
import { loadConfig } from '../../config.js';

describe('order submission gate', () => {
  const approved = {
    approved: true,
    approvedAt: new Date('2026-01-01T00:00:00.000Z'),
    approvedBy: '507f1f77bcf86cd799439011',
    services: {
      '507f1f77bcf86cd799439012': {
        eligible: true,
        pricePaise: 500,
        gstRateBp: 1_800,
        taxTreatment: 'exclusive',
        turnaroundHours: 24,
        requiredDocuments: ['identity_copy'],
        deliverables: ['Synthetic output'],
        cancellationPolicy: 'Synthetic cancellation policy',
        refundPolicy: 'Synthetic refund policy',
        saleTerms: 'Synthetic sale terms',
        termsVersion: 'synthetic-v1',
      },
    },
  };

  it('fails closed when feature flag is off', () => {
    expect(
      loadConfig({ ...process.env, ORDER_SUBMISSION_ENABLED: undefined }).ORDER_SUBMISSION_ENABLED,
    ).toBe(false);
    expect(
      loadConfig({ ...process.env, ORDER_ASSIGNMENT_ENABLED: undefined }).ORDER_ASSIGNMENT_ENABLED,
    ).toBe(false);
    expect(
      loadConfig({ ...process.env, ORDER_SUBMISSION_ENABLED: 'false' }).ORDER_SUBMISSION_ENABLED,
    ).toBe(false);
    expect(orderSubmissionGateError(false, approved)).toBe('ORDER_SUBMISSION_CLOSED');
  });

  it('fails closed when settings are absent or unapproved', () => {
    expect(orderSubmissionGateError(true, null)).toBe('ORDER_SUBMISSION_UNAPPROVED');
    expect(orderSubmissionGateError(true, { ...approved, approved: false })).toBe(
      'ORDER_SUBMISSION_UNAPPROVED',
    );
    expect(orderSubmissionGateError(true, { ...approved, approvedAt: null })).toBe(
      'ORDER_SUBMISSION_UNAPPROVED',
    );
  });

  it('accepts a complete approval envelope without providing business defaults', () => {
    expect(orderSubmissionGateError(true, approved)).toBeNull();
  });

  it('recomputes integer-paise tax and ignores any client-provided total', () => {
    expect(recomputeOrderAmounts(5, 1_000)).toEqual({
      pricePaise: 5,
      gstPaise: 1,
      totalPaise: 6,
    });
    expect(recomputeOrderAmounts(5, 1_000_000)).toBeNull();
    expect(recomputeOrderAmounts(106, 600, 'inclusive')).toEqual({
      pricePaise: 100,
      gstPaise: 6,
      totalPaise: 106,
    });
  });

  it('requires every approved OA-03 field before a service can be submitted', () => {
    const serviceTerms = {
      eligible: true,
      pricePaise: 5_000,
      gstRateBp: 1_800,
      taxTreatment: 'exclusive' as const,
      turnaroundHours: 24,
      requiredDocuments: ['identity_copy'],
      deliverables: ['Synthetic output'],
      cancellationPolicy: 'Synthetic cancellation policy',
      refundPolicy: 'Synthetic refund policy',
      saleTerms: 'Synthetic sale terms',
      termsVersion: 'synthetic-v1',
    };
    expect(
      approvedServiceTerms({ ...approved, services: { service: serviceTerms } }, 'service'),
    ).toEqual(serviceTerms);
    expect(
      approvedServiceTerms(
        { ...approved, services: { service: { ...serviceTerms, refundPolicy: '' } } },
        'service',
      ),
    ).toBeNull();
  });

  it('requires valid shared form answers and completed private documents', () => {
    const schema = {
      sections: [
        {
          id: 'details',
          title: 'Details',
          fields: [{ id: 'name', type: 'text', label: 'Name', required: true }],
        },
      ],
    };
    expect(
      submissionValidation(
        schema,
        {},
        ['identity'],
        [{ documentType: 'identity', status: 'uploaded' }],
      ).valid,
    ).toBe(false);
    expect(
      submissionValidation(
        schema,
        { name: 'Synthetic' },
        ['identity'],
        [{ documentType: 'identity', status: 'pending_upload' }],
      ),
    ).toMatchObject({ valid: false, missingDocuments: ['identity'] });
    expect(
      submissionValidation(
        schema,
        { name: 'Synthetic' },
        ['identity'],
        [{ documentType: 'identity', status: 'uploaded' }],
      ).valid,
    ).toBe(true);
  });
});
