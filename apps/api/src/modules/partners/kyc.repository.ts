import { randomUUID } from 'node:crypto';
import { Types } from 'mongoose';
import { KycDocumentModel, PartnerModel } from './models.js';
import type { UploadSigner } from './application.repository.js';

type PartnerKycSigner = UploadSigner & {
  signGet(key: string): Promise<string>;
  objectExists(key: string): Promise<boolean>;
};

const allowedTypes = new Set(['application/pdf', 'image/jpeg', 'image/png']);
const maxFileSize = 10 * 1024 * 1024;

export type KycUploadInput = Readonly<{
  documentType: string;
  contentType: string;
  size: number;
  expiresAt?: Date;
}>;

export class PartnerKycService {
  constructor(private readonly signer: PartnerKycSigner) {}

  async list(partnerId: string) {
    if (!(await this.partnerCanManageDocuments(partnerId)))
      throw new Error('PARTNER_SCOPE_INVALID');
    return KycDocumentModel.find({ ownerType: 'partner', ownerId: new Types.ObjectId(partnerId) })
      .select('documentType status expiresAt createdAt')
      .sort({ createdAt: -1, _id: -1 })
      .lean()
      .exec();
  }

  async createUpload(partnerId: string, input: KycUploadInput) {
    if (!(await this.partnerCanManageDocuments(partnerId)))
      throw new Error('PARTNER_SCOPE_INVALID');
    if (
      !/^[a-z][a-z0-9_-]{1,79}$/u.test(input.documentType) ||
      !allowedTypes.has(input.contentType) ||
      !Number.isSafeInteger(input.size) ||
      input.size <= 0 ||
      input.size > maxFileSize
    )
      throw new Error('INVALID_DOCUMENT');
    const ownerId = new Types.ObjectId(partnerId);
    const docFileKey = `partners/${partnerId}/kyc/${randomUUID()}`;
    const uploadUrl = await this.signer.signPut(docFileKey, input.contentType, input.size);
    const document = await KycDocumentModel.create({
      ownerType: 'partner',
      ownerId,
      docFileKey,
      documentType: input.documentType,
      status: 'pending_upload',
      ...(input.expiresAt ? { expiresAt: input.expiresAt } : {}),
    });
    return {
      id: String(document._id),
      uploadUrl,
      headers: { 'content-type': input.contentType },
    };
  }

  async completeUpload(partnerId: string, documentId: string): Promise<boolean> {
    if (!(await this.partnerCanManageDocuments(partnerId))) return false;
    const key = await this.findOwnedFileKey(partnerId, documentId, 'pending_upload');
    if (!key || !(await this.signer.objectExists(key))) return false;
    const result = await KycDocumentModel.updateOne(
      {
        _id: new Types.ObjectId(documentId),
        ownerType: 'partner',
        ownerId: new Types.ObjectId(partnerId),
        status: 'pending_upload',
      },
      { $set: { status: 'uploaded' } },
    ).exec();
    return result.modifiedCount === 1;
  }

  async downloadUrl(partnerId: string, documentId: string): Promise<string | null> {
    if (!(await this.partnerCanManageDocuments(partnerId))) return null;
    const key = await this.findOwnedFileKey(partnerId, documentId, 'uploaded');
    if (!key || !(await this.signer.objectExists(key))) return null;
    return this.signer.signGet(key);
  }

  private async findOwnedFileKey(partnerId: string, documentId: string, status: string) {
    if (!Types.ObjectId.isValid(partnerId) || !Types.ObjectId.isValid(documentId)) return null;
    const document = await KycDocumentModel.findOne({
      _id: new Types.ObjectId(documentId),
      ownerType: 'partner',
      ownerId: new Types.ObjectId(partnerId),
      status,
    })
      .select('docFileKey')
      .lean()
      .exec();
    return document?.docFileKey ?? null;
  }

  private async partnerCanManageDocuments(partnerId: string): Promise<boolean> {
    if (!Types.ObjectId.isValid(partnerId)) return false;
    return Boolean(
      await PartnerModel.exists({
        _id: new Types.ObjectId(partnerId),
        status: { $in: ['pending_payment', 'active'] },
      }),
    );
  }
}
