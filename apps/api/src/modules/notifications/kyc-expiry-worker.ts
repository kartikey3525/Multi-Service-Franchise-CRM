import { UserModel } from '../identity/models.js';
import { KycDocumentModel, PartnerUserModel } from '../partners/models.js';
import { EmailOutboxModel } from './models.js';

const reminderWindowMs = 30 * 24 * 60 * 60_000;

/** Queue one generic reminder per uploaded document and expiry date, transactionally. */
export async function queueKycExpiryReminders(now = new Date()): Promise<number> {
  const dueBefore = new Date(now.getTime() + reminderWindowMs);
  const candidates = await KycDocumentModel.find({
    ownerType: 'partner',
    status: 'uploaded',
    expiresAt: { $gt: now, $lte: dueBefore },
    expiryReminderQueuedAt: { $exists: false },
  })
    .select('_id ownerId expiresAt')
    .limit(100)
    .lean()
    .exec();
  let queued = 0;
  for (const document of candidates) {
    const expiresAt = document.expiresAt;
    if (!expiresAt) continue;
    const session = await KycDocumentModel.startSession();
    let didQueue = false;
    try {
      await session.withTransaction(async () => {
        didQueue = false;
        const claimed = await KycDocumentModel.updateOne(
          {
            _id: document._id,
            ownerType: 'partner',
            status: 'uploaded',
            expiresAt,
            expiryReminderQueuedAt: { $exists: false },
          },
          { $set: { expiryReminderQueuedAt: now } },
          { session },
        ).exec();
        if (claimed.modifiedCount !== 1) return;
        const membership = await PartnerUserModel.findOne({
          partnerId: document.ownerId,
          role: 'owner',
        })
          .select('userId')
          .session(session)
          .lean()
          .exec();
        if (!membership) throw new Error('KYC_REMINDER_OWNER_MISSING');
        const user = await UserModel.findOne({
          _id: membership.userId,
          kind: 'partner',
          status: 'active',
        })
          .select('email')
          .session(session)
          .lean()
          .exec();
        if (!user) throw new Error('KYC_REMINDER_USER_UNAVAILABLE');
        await EmailOutboxModel.create(
          [
            {
              to: user.email,
              templateKey: 'partner_kyc_expiry',
              data: {
                documentReference: document._id.toHexString().slice(-8).toUpperCase(),
                expiryDate: expiresAt.toISOString().slice(0, 10),
              },
              status: 'pending',
              attempts: 0,
              nextAttemptAt: now,
            },
          ],
          { session },
        );
        didQueue = true;
      });
      if (didQueue) queued += 1;
    } finally {
      await session.endSession();
    }
  }
  return queued;
}
