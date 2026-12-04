import { Types } from 'mongoose';
import argon2 from 'argon2';
import type { LoginUser, LoginUserRepository } from './auth.js';
import { UserModel, type UserKind } from './models.js';

export class MongooseLoginUserRepository implements LoginUserRepository {
  async findByEmailAndKind(email: string, kind: UserKind): Promise<LoginUser | null> {
    const user = await UserModel.findOne({ email, kind })
      .select('+passwordHash +totpSecretEnc +recoveryCodeHashes')
      .lean()
      .exec();
    if (!user) return null;
    return {
      id: String(user._id),
      email: user.email,
      name: user.name,
      kind: user.kind,
      status: user.status,
      passwordHash: user.passwordHash,
      failedLogins: user.failedLogins,
      lockedUntil: user.lockedUntil ?? null,
      totpEnabled: user.totpEnabled,
      ...(user.totpSecretEnc ? { totpSecretEnc: user.totpSecretEnc } : {}),
      recoveryCodeHashes: user.recoveryCodeHashes ?? [],
      authVersion: user.authVersion ?? 0,
    };
  }

  async findById(userId: string): Promise<LoginUser | null> {
    const user = await UserModel.findById(new Types.ObjectId(userId))
      .select('+passwordHash +totpSecretEnc +recoveryCodeHashes')
      .lean()
      .exec();
    if (!user) return null;
    return {
      id: String(user._id),
      email: user.email,
      name: user.name,
      kind: user.kind,
      status: user.status,
      passwordHash: user.passwordHash,
      failedLogins: user.failedLogins,
      lockedUntil: user.lockedUntil ?? null,
      totpEnabled: user.totpEnabled,
      ...(user.totpSecretEnc ? { totpSecretEnc: user.totpSecretEnc } : {}),
      recoveryCodeHashes: user.recoveryCodeHashes ?? [],
      authVersion: user.authVersion ?? 0,
    };
  }

  async recordFailure(userId: string, attempts: number, lockedUntil: Date): Promise<void> {
    const count = { $add: [{ $ifNull: ['$failedLogins', 0] }, 1] };
    await UserModel.collection.updateOne({ _id: new Types.ObjectId(userId) }, [
      {
        $set: {
          failedLogins: count,
          lockedUntil: {
            $cond: [{ $gte: [count, attempts] }, lockedUntil, { $ifNull: ['$lockedUntil', null] }],
          },
          updatedAt: new Date(),
        },
      },
    ]);
  }

  async recordSuccess(userId: string, at: Date): Promise<void> {
    await UserModel.updateOne(
      { _id: new Types.ObjectId(userId) },
      { $set: { failedLogins: 0, lockedUntil: null, lastLoginAt: at } },
    ).exec();
  }

  async setTotpSecret(userId: string, secret: string, kind: UserKind): Promise<void> {
    await UserModel.updateOne(
      { _id: new Types.ObjectId(userId), kind, totpEnabled: { $ne: true } },
      { $set: { totpSecretEnc: secret } },
    ).exec();
  }

  async enableTotp(userId: string, hashes: string[], kind: UserKind): Promise<void> {
    await UserModel.updateOne(
      { _id: new Types.ObjectId(userId), kind, totpEnabled: { $ne: true } },
      { $set: { totpEnabled: true, recoveryCodeHashes: hashes } },
    ).exec();
  }

  async consumeRecoveryCode(userId: string, hash: string): Promise<boolean> {
    const result = await UserModel.updateOne(
      { _id: new Types.ObjectId(userId), kind: 'admin', recoveryCodeHashes: hash },
      { $pull: { recoveryCodeHashes: hash } },
    ).exec();
    return result.modifiedCount === 1;
  }

  async updatePassword(userId: string, passwordHash: string): Promise<void> {
    await UserModel.updateOne(
      { _id: new Types.ObjectId(userId) },
      { $set: { passwordHash } },
    ).exec();
  }
}

export class MongoosePartnerProfileRepository {
  async find(userId: string) {
    const user = await UserModel.findOne({ _id: userId, kind: 'partner', status: 'active' })
      .select('email name mobile totpEnabled')
      .lean()
      .exec();
    return user
      ? {
          id: String(user._id),
          email: user.email,
          name: user.name,
          mobile: user.mobile ?? null,
          totpEnabled: user.totpEnabled,
        }
      : null;
  }

  async update(userId: string, data: { name?: string; mobile?: string | null }) {
    const user = await UserModel.findOneAndUpdate(
      { _id: userId, kind: 'partner', status: 'active' },
      { $set: data },
      { returnDocument: 'after', runValidators: true },
    )
      .select('email name mobile totpEnabled')
      .lean()
      .exec();
    return user
      ? {
          id: String(user._id),
          email: user.email,
          name: user.name,
          mobile: user.mobile ?? null,
          totpEnabled: user.totpEnabled,
        }
      : null;
  }

  async changePassword(
    userId: string,
    currentPassword: string,
    newPassword: string,
  ): Promise<boolean> {
    const user = await UserModel.findOne({ _id: userId, kind: 'partner', status: 'active' })
      .select('+passwordHash')
      .lean()
      .exec();
    if (!user || !(await argon2.verify(user.passwordHash, currentPassword).catch(() => false)))
      return false;
    const passwordHash = await argon2.hash(newPassword, { type: argon2.argon2id });
    const changed = await UserModel.updateOne(
      { _id: user._id, kind: 'partner', passwordHash: user.passwordHash },
      { $set: { passwordHash, failedLogins: 0, lockedUntil: null } },
    ).exec();
    return changed.modifiedCount === 1;
  }
}
