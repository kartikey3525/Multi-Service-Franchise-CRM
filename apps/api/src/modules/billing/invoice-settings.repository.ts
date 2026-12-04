import mongoose from 'mongoose';
import type { ClientSession } from 'mongoose';

export type InvoiceCompanySettings = Readonly<{
  reviewStatus: 'approved';
  planTermsApproved: true;
  legalName: string;
  address: string;
  state: string;
  gstin: string;
  countryCode: 'IN';
}>;

export interface InvoiceSettingsProvider {
  getInvoiceCompanySettings(session?: ClientSession): Promise<InvoiceCompanySettings | null>;
}

/** Reads the shared settings record. Missing or unreviewed values fail closed. */
export class MongooseInvoiceSettingsProvider implements InvoiceSettingsProvider {
  async getInvoiceCompanySettings(session?: ClientSession): Promise<InvoiceCompanySettings | null> {
    const database = mongoose.connection.db;
    if (!database) return null;
    const [document, planTerms] = await Promise.all([
      database
        .collection('settings')
        .findOne({ key: 'invoice_company' }, session ? { session } : {}),
      database.collection('settings').findOne({ key: 'plan_terms' }, session ? { session } : {}),
    ]);
    if (
      !document ||
      document.needsReview !== false ||
      !(document.approvedAt instanceof Date) ||
      !planTerms ||
      planTerms.needsReview !== false ||
      !(planTerms.approvedAt instanceof Date)
    )
      return null;
    const value = document.value;
    if (!isRecord(value)) return null;
    const settings = {
      reviewStatus: 'approved' as const,
      planTermsApproved: true as const,
      legalName: value.legalName,
      address: value.address,
      state: value.state,
      gstin: value.gstin,
      countryCode: value.countryCode,
    };
    return validSettings(settings) ? settings : null;
  }
}

/** Default provider for isolated services; issuance is unavailable without reviewed settings. */
export class UnconfiguredInvoiceSettingsProvider implements InvoiceSettingsProvider {
  async getInvoiceCompanySettings(): Promise<null> {
    return null;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function validSettings(value: unknown): value is InvoiceCompanySettings {
  if (!isRecord(value)) return false;
  return (
    value.reviewStatus === 'approved' &&
    value.planTermsApproved === true &&
    value.countryCode === 'IN' &&
    typeof value.legalName === 'string' &&
    Boolean(value.legalName.trim()) &&
    typeof value.address === 'string' &&
    Boolean(value.address.trim()) &&
    typeof value.state === 'string' &&
    Boolean(value.state.trim()) &&
    typeof value.gstin === 'string' &&
    Boolean(value.gstin.trim())
  );
}
