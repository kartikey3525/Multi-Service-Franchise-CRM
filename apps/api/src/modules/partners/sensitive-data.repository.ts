import { Types } from 'mongoose';
import { decryptField, encryptField } from '../identity/field-encryption.js';
import { PartnerModel, PartnerUserModel } from './models.js';

export type PartnerSensitiveInput = Readonly<{
  pan: string;
  bankAccount: string;
  bankIfsc: string;
}>;
export type PartnerSensitiveMasked = Readonly<{
  pan: string;
  bankAccount: string;
  bankIfsc: string;
}>;

function maskPan(value: string): string {
  return `${value.slice(0, 2)}••••••${value.slice(-2)}`;
}
function maskAccount(value: string): string {
  return `${'•'.repeat(Math.max(4, value.length - 4))}${value.slice(-4)}`;
}
function maskIfsc(value: string): string {
  return `${value.slice(0, 4)}••••`;
}

export class PartnerSensitiveDataRepository {
  constructor(private readonly encryptionKey: string) {}

  async saveForOwner(userId: string, partnerId: string, input: PartnerSensitiveInput) {
    if (!Types.ObjectId.isValid(userId) || !Types.ObjectId.isValid(partnerId)) return null;
    const owner = await PartnerUserModel.exists({ userId, partnerId, role: 'owner' });
    if (!owner) return null;
    const updated = await PartnerModel.updateOne(
      { _id: partnerId, status: { $in: ['pending_payment', 'active'] } },
      {
        $set: {
          panEnc: encryptField(input.pan, this.encryptionKey),
          bankAccountEnc: encryptField(input.bankAccount, this.encryptionKey),
          bankIfsc: input.bankIfsc,
        },
      },
    ).exec();
    if (updated.matchedCount !== 1) return null;
    return this.getForOwner(userId, partnerId);
  }

  async getForOwner(userId: string, partnerId: string): Promise<PartnerSensitiveMasked | null> {
    if (!Types.ObjectId.isValid(userId) || !Types.ObjectId.isValid(partnerId)) return null;
    const owner = await PartnerUserModel.exists({ userId, partnerId, role: 'owner' });
    if (!owner) return null;
    const partner = await PartnerModel.findOne({
      _id: partnerId,
      status: { $in: ['pending_payment', 'active'] },
    })
      .select('+panEnc +bankAccountEnc bankIfsc')
      .lean()
      .exec();
    if (!partner?.panEnc || !partner.bankAccountEnc || !partner.bankIfsc) return null;
    const pan = decryptField(partner.panEnc, this.encryptionKey);
    const bankAccount = decryptField(partner.bankAccountEnc, this.encryptionKey);
    return {
      pan: maskPan(pan),
      bankAccount: maskAccount(bankAccount),
      bankIfsc: maskIfsc(partner.bankIfsc),
    };
  }
}
