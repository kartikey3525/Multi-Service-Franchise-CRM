import { createHash, randomBytes } from 'node:crypto';
import type { ClientSession } from 'mongoose';
import argon2 from 'argon2';
import { EmailOutboxModel, PasswordResetTokenModel } from './models.js';
import { UserModel } from '../identity/models.js';

export interface EmailOutbox {
  enqueue(
    to: string,
    templateKey: string,
    data: Record<string, string>,
    session?: ClientSession,
  ): Promise<void>;
}

export class MongoEmailOutbox implements EmailOutbox {
  async enqueue(
    to: string,
    templateKey: string,
    data: Record<string, string>,
    session?: ClientSession,
  ): Promise<void> {
    await EmailOutboxModel.create(
      [{ to, templateKey, data, status: 'pending', attempts: 0 }],
      session ? { session } : {},
    );
  }
}

export class PasswordResetService {
  constructor(
    private readonly outbox: EmailOutbox,
    private readonly appBaseUrl: string,
  ) {}

  async request(email: string, kind: 'admin' | 'partner'): Promise<void> {
    const user = await UserModel.findOne({ email: email.toLowerCase(), kind, status: 'active' })
      .select('_id email')
      .lean()
      .exec();
    if (!user) return;
    const token = randomBytes(32).toString('base64url');
    await PasswordResetTokenModel.create({
      userId: user._id,
      tokenHash: hashToken(token),
      expiresAt: new Date(Date.now() + 30 * 60_000),
    });
    const path = kind === 'partner' ? '/partner/reset' : '/reset-password';
    const link = new URL(`${path}?token=${encodeURIComponent(token)}`, this.appBaseUrl).toString();
    await this.outbox.enqueue(user.email, 'password_reset', { resetLink: link });
  }

  async reset(token: string, password: string): Promise<boolean> {
    const tokenHash = hashToken(token);
    const session = await UserModel.startSession();
    try {
      let changed = false;
      await session.withTransaction(async () => {
        const reset = await PasswordResetTokenModel.findOneAndUpdate(
          { tokenHash, usedAt: { $exists: false }, expiresAt: { $gt: new Date() } },
          { $set: { usedAt: new Date() } },
          { returnDocument: 'after', session },
        ).exec();
        if (!reset) return;
        const update = await UserModel.updateOne(
          { _id: reset.userId },
          {
            $set: {
              passwordHash: await argon2.hash(password, { type: argon2.argon2id }),
              failedLogins: 0,
              lockedUntil: null,
            },
          },
          { session },
        ).exec();
        changed = update.modifiedCount === 1;
      });
      return changed;
    } finally {
      await session.endSession();
    }
  }
}

function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}
