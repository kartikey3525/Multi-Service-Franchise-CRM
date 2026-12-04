import { Types } from 'mongoose';
import { validateFormResponse } from '../catalogue/form-validation.js';

export type ApprovedOrderTerms = Readonly<{
  approved: boolean;
  approvedAt: Date | null;
  approvedBy: string | null;
  services?: Record<
    string,
    Readonly<{
      eligible: boolean;
      allowedPlanKeys?: readonly string[];
      pricePaise: number;
      gstRateBp: number;
      taxTreatment: 'exclusive' | 'inclusive';
      turnaroundHours: number;
      requiredDocuments: readonly string[];
      deliverables: readonly string[];
      cancellationPolicy: string;
      refundPolicy: string;
      completedOrderRefund?: 'full_order';
      saleTerms: string;
      termsVersion: string;
    }>
  >;
}>;

/** Null means open; otherwise returns a stable fail-closed error code. */
export function orderSubmissionGateError(
  enabled: boolean,
  settings: ApprovedOrderTerms | null,
): 'ORDER_SUBMISSION_CLOSED' | 'ORDER_SUBMISSION_UNAPPROVED' | null {
  if (!enabled) return 'ORDER_SUBMISSION_CLOSED';
  if (
    !settings?.approved ||
    !(settings.approvedAt instanceof Date) ||
    !Number.isFinite(settings.approvedAt.getTime()) ||
    !Types.ObjectId.isValid(settings.approvedBy ?? '') ||
    !settings.services ||
    Object.keys(settings.services).length === 0
  )
    return 'ORDER_SUBMISSION_UNAPPROVED';
  return null;
}

export function approvedServiceTerms(settings: ApprovedOrderTerms, serviceId: string) {
  const terms = settings.services?.[serviceId];
  if (
    !terms?.eligible ||
    !Number.isSafeInteger(terms.pricePaise) ||
    terms.pricePaise < 0 ||
    !Number.isSafeInteger(terms.gstRateBp) ||
    terms.gstRateBp < 0 ||
    terms.gstRateBp > 100_000 ||
    (terms.taxTreatment !== 'exclusive' && terms.taxTreatment !== 'inclusive') ||
    !Number.isSafeInteger(terms.turnaroundHours) ||
    terms.turnaroundHours < 1 ||
    terms.turnaroundHours > 87_600 ||
    typeof terms.termsVersion !== 'string' ||
    !terms.termsVersion.trim() ||
    !Array.isArray(terms.requiredDocuments) ||
    terms.requiredDocuments.some((item) => typeof item !== 'string' || !item.trim()) ||
    !Array.isArray(terms.deliverables) ||
    terms.deliverables.length === 0 ||
    terms.deliverables.some((item) => typeof item !== 'string' || !item.trim()) ||
    !hasApprovedText(terms.cancellationPolicy) ||
    !hasApprovedText(terms.refundPolicy) ||
    !hasApprovedText(terms.saleTerms)
  )
    return null;
  return terms;
}

export function recomputeOrderAmounts(
  pricePaise: number,
  gstRateBp: number,
  taxTreatment: 'exclusive' | 'inclusive' = 'exclusive',
) {
  if (
    !Number.isSafeInteger(pricePaise) ||
    pricePaise < 0 ||
    !Number.isSafeInteger(gstRateBp) ||
    gstRateBp < 0 ||
    gstRateBp > 100_000 ||
    (taxTreatment !== 'exclusive' && taxTreatment !== 'inclusive')
  )
    return null;
  if (taxTreatment === 'inclusive') {
    const denominator = 10_000n + BigInt(gstRateBp);
    const basePaise = Number((BigInt(pricePaise) * 10_000n + denominator / 2n) / denominator);
    const gstPaise = pricePaise - basePaise;
    return Number.isSafeInteger(basePaise) && basePaise >= 0
      ? { pricePaise: basePaise, gstPaise, totalPaise: pricePaise }
      : null;
  }
  const gstPaise = Number((BigInt(pricePaise) * BigInt(gstRateBp) + 5_000n) / 10_000n);
  const totalPaise = pricePaise + gstPaise;
  return Number.isSafeInteger(totalPaise) ? { pricePaise, gstPaise, totalPaise } : null;
}

function hasApprovedText(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0 && value.length <= 5_000;
}

export function submissionValidation(
  formSchema: unknown,
  formData: unknown,
  requiredDocuments: readonly string[],
  uploadedDocuments: readonly Readonly<{ documentType: string; status: string }>[],
) {
  const form = validateFormResponse(formSchema, formData);
  const uploaded = new Set(
    uploadedDocuments.filter((item) => item.status === 'uploaded').map((item) => item.documentType),
  );
  const missingDocuments = requiredDocuments.filter((item) => !uploaded.has(item));
  return {
    valid: form.valid && missingDocuments.length === 0,
    formIssues: form.issues,
    missingDocuments,
  };
}
