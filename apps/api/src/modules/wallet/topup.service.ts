import { randomUUID } from 'node:crypto';
import { Types } from 'mongoose';
import type { Actor } from '../identity/actor.js';
import type { MongooseTopupRepository } from './topup.repository.js';

const allowedTypes = new Set(['application/pdf', 'image/jpeg', 'image/png']);
const maxSize = 10 * 1024 * 1024;

export interface TopupFileSigner {
  signPut(key: string, contentType: string, size: number): Promise<string>;
  objectExists(key: string): Promise<boolean>;
}

export class PartnerTopupService {
  constructor(
    private readonly repository: MongooseTopupRepository,
    private readonly files: TopupFileSigner,
  ) {}

  async start(
    actor: Actor,
    input: Readonly<{
      amountPaise: number;
      paidOn: Date;
      reference: string;
      contentType: string;
      size: number;
    }>,
  ) {
    validate(actor, input);
    const fileKey = `topups/${actor.partnerId}/${randomUUID()}`;
    const request = await this.repository.create(actor, {
      partnerId: actor.partnerId!,
      amountPaise: input.amountPaise,
      paidOn: input.paidOn,
      reference: input.reference.trim(),
      proofFileKey: fileKey,
      proofContentType: input.contentType as 'application/pdf' | 'image/jpeg' | 'image/png',
      proofSize: input.size,
    });
    try {
      return {
        request: {
          id: String(request._id),
          amountPaise: request.amountPaise,
          paidOn: request.paidOn,
          reference: request.reference,
          status: request.status,
          proofStatus: request.proofStatus,
        },
        uploadUrl: await this.files.signPut(fileKey, input.contentType, input.size),
        headers: { 'content-type': input.contentType },
      };
    } catch {
      throw new Error('TOPUP_STORAGE_UNAVAILABLE');
    }
  }

  async complete(actor: Actor, requestId: string) {
    if (actor.kind !== 'partner' || !actor.partnerId || !Types.ObjectId.isValid(requestId))
      throw new Error('TOPUP_REQUEST_NOT_FOUND');
    const request = await this.repository.pendingUpload(actor, requestId);
    if (!request || !(await this.files.objectExists(request.proofFileKey)))
      throw new Error('TOPUP_REQUEST_NOT_FOUND');
    if (!(await this.repository.complete(actor, requestId)))
      throw new Error('TOPUP_REQUEST_NOT_FOUND');
  }

  list(actor: Actor) {
    if (actor.kind !== 'partner' || !actor.partnerId) throw new Error('FORBIDDEN');
    return this.repository.list(actor);
  }
}

function validate(
  actor: Actor,
  input: {
    amountPaise: number;
    paidOn: Date;
    reference: string;
    contentType: string;
    size: number;
  },
) {
  if (actor.kind !== 'partner' || !actor.partnerId || !actor.userId) throw new Error('FORBIDDEN');
  if (
    !Number.isSafeInteger(input.amountPaise) ||
    input.amountPaise <= 0 ||
    !Number.isFinite(input.paidOn.getTime()) ||
    input.paidOn > new Date() ||
    input.reference.trim().length < 1 ||
    input.reference.trim().length > 160 ||
    !allowedTypes.has(input.contentType) ||
    !Number.isSafeInteger(input.size) ||
    input.size < 1 ||
    input.size > maxSize
  )
    throw new Error('INVALID_TOPUP_REQUEST');
}
