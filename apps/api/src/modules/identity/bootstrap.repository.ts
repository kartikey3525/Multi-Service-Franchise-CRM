import argon2 from 'argon2';
import { RoleModel, UserModel, UserRoleModel } from './models.js';

/** Create the environment-defined bootstrap account once; never rotate its password on restart. */
export async function seedBootstrapAdmin(email: string, password: string): Promise<string> {
  const normalizedEmail = email.trim().toLowerCase();
  const passwordHash = await argon2.hash(password, { type: argon2.argon2id });
  const user = await UserModel.findOneAndUpdate(
    { email: normalizedEmail, kind: 'admin' },
    {
      $setOnInsert: {
        email: normalizedEmail,
        passwordHash,
        name: 'Bootstrap admin',
        kind: 'admin',
        status: 'active',
        totpEnabled: false,
        failedLogins: 0,
        recoveryCodeHashes: [],
      },
    },
    { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true },
  )
    .select('_id')
    .lean()
    .exec();
  if (!user) throw new Error('Bootstrap admin could not be created');
  const role = await RoleModel.findOne({ key: 'super_admin', kind: 'admin' })
    .select('_id')
    .lean()
    .exec();
  if (!role) throw new Error('Seeded super-admin role is unavailable');
  await UserRoleModel.updateOne(
    { userId: user._id, roleId: role._id },
    { $setOnInsert: { userId: user._id, roleId: role._id } },
    { upsert: true },
  ).exec();
  return String(user._id);
}
