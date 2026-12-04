import { createHash, randomBytes, randomUUID } from 'node:crypto';
import mongoose from 'mongoose';
import {
  TerritoryModel,
  PartnerApplicationModel,
  KycDocumentModel,
  PartnerSeatModel,
} from './models.js';
import { ApplicationEmailTokenModel } from '../notifications/models.js';
import type { EmailOutbox } from '../notifications/email.service.js';

export type ApplicationInput = Readonly<{
  applicantName: string;
  email: string;
  mobile: string;
  businessName: string;
  city: string;
  state: string;
  pin: string;
  invitationToken?: string;
  documents: readonly Readonly<{ contentType: string; size: number }>[];
}>;
export interface UploadSigner {
  signPut(key: string, contentType: string, size: number): Promise<string>;
}

const allowedTypes = new Set(['application/pdf', 'image/jpeg', 'image/png']);
const maxFileSize = 10 * 1024 * 1024;
const hashToken = (token: string): string => createHash('sha256').update(token).digest('hex');

export class MongoosePartnerApplicationRepository {
  async availability(state: string, pin: string): Promise<boolean> {
    const territories = await TerritoryModel.find({ state, enabled: true, isSynthetic: false })
      .select('pinPrefixes')
      .lean()
      .exec();
    return territories.some(({ pinPrefixes }) =>
      pinPrefixes.some((prefix) => pin.startsWith(prefix)),
    );
  }

  async create(
    input: ApplicationInput,
    keys: readonly string[],
    applicationId: mongoose.Types.ObjectId,
    partnerSeatId?: mongoose.Types.ObjectId,
  ): Promise<void> {
    const session = await PartnerApplicationModel.startSession();
    try {
      await session.withTransaction(async () => {
        const [application] = await PartnerApplicationModel.create(
          [
            {
              _id: applicationId,
              applicantName: input.applicantName,
              email: input.email.toLowerCase(),
              mobile: input.mobile,
              businessName: input.businessName,
              city: input.city,
              state: input.state,
              pin: input.pin,
              status: 'submitted',
              ...(partnerSeatId ? { partnerSeatId } : {}),
            },
          ],
          { session },
        );
        if (keys.length) {
          await KycDocumentModel.insertMany(
            keys.map((key) => ({
              ownerType: 'application',
              ownerId: application!._id,
              docFileKey: key,
              status: 'pending_upload',
            })),
            { session },
          );
        }
        if (partnerSeatId) {
          const claimed = await PartnerSeatModel.updateOne(
            {
              _id: partnerSeatId,
              status: 'invited',
              expiresAt: { $gt: new Date() },
              inviteEmail: input.email.toLowerCase(),
            },
            { $set: { status: 'application_pending', applicationId } },
            { session },
          ).exec();
          if (claimed.modifiedCount !== 1) throw new Error('INVALID_INVITATION');
        }
      });
    } finally {
      await session.endSession();
    }
  }

  async resolveInvitation(token: string, email: string): Promise<mongoose.Types.ObjectId | null> {
    const invitation = await PartnerSeatModel.findOne({
      status: 'invited',
      inviteTokenHash: hashToken(token),
      inviteEmail: email.toLowerCase(),
      expiresAt: { $gt: new Date() },
    })
      .select('_id +inviteTokenHash')
      .lean()
      .exec();
    return invitation?._id ?? null;
  }

  async createVerificationToken(
    applicationId: mongoose.Types.ObjectId,
    token: string,
  ): Promise<void> {
    await ApplicationEmailTokenModel.create({
      applicationId,
      tokenHash: hashToken(token),
      expiresAt: new Date(Date.now() + 24 * 60 * 60_000),
    });
  }

  async verify(token: string): Promise<boolean> {
    const session = await PartnerApplicationModel.startSession();
    try {
      let verified = false;
      await session.withTransaction(async () => {
        const row = await ApplicationEmailTokenModel.findOneAndUpdate(
          {
            tokenHash: hashToken(token),
            usedAt: { $exists: false },
            expiresAt: { $gt: new Date() },
          },
          { $set: { usedAt: new Date() } },
          { returnDocument: 'after', session },
        ).exec();
        if (!row) return;
        const updated = await PartnerApplicationModel.updateOne(
          { _id: row.applicationId, emailVerifiedAt: { $exists: false } },
          { $set: { emailVerifiedAt: new Date() } },
          { session },
        ).exec();
        verified = updated.modifiedCount === 1;
      });
      return verified;
    } finally {
      await session.endSession();
    }
  }
}

export class PartnerApplicationService {
  constructor(
    private readonly repository: MongoosePartnerApplicationRepository,
    private readonly outbox: EmailOutbox,
    private readonly signer: UploadSigner,
    private readonly appBaseUrl: string,
  ) {}

  async availability(state: string, pin: string): Promise<boolean> {
    return this.repository.availability(state, pin);
  }

  async submit(input: ApplicationInput): Promise<
    Readonly<{
      applicationId: string;
      uploads: readonly { key: string; url: string; headers: Record<string, string> }[];
    }>
  > {
    const partnerSeatId = input.invitationToken
      ? await this.repository.resolveInvitation(input.invitationToken, input.email)
      : null;
    if (input.invitationToken && !partnerSeatId) throw new Error('INVALID_INVITATION');
    if (!(await this.availability(input.state, input.pin)))
      throw new Error('TERRITORY_UNAVAILABLE');
    if (
      input.documents.some(
        ({ contentType, size }) =>
          !allowedTypes.has(contentType) ||
          !Number.isInteger(size) ||
          size <= 0 ||
          size > maxFileSize,
      )
    )
      throw new Error('INVALID_DOCUMENT');

    const applicationId = new mongoose.Types.ObjectId();
    const keys = input.documents.map(
      () => `applications/${applicationId.toHexString()}/${randomUUID()}`,
    );
    const uploads = await Promise.all(
      input.documents.map(async ({ contentType, size }, index) => {
        const key = keys[index]!;
        return {
          key,
          url: await this.signer.signPut(key, contentType, size),
          headers: { 'content-type': contentType },
        };
      }),
    );
    await this.repository.create(input, keys, applicationId, partnerSeatId ?? undefined);
    const token = randomBytes(32).toString('base64url');
    await this.repository.createVerificationToken(applicationId, token);
    const verifyLink = new URL(
      `/apply/verify-email?token=${encodeURIComponent(token)}`,
      this.appBaseUrl,
    ).toString();
    await this.outbox.enqueue(input.email.toLowerCase(), 'application_email_verification', {
      verifyLink,
    });
    return { applicationId: applicationId.toHexString(), uploads };
  }

  async verify(token: string): Promise<boolean> {
    return this.repository.verify(token);
  }
}
