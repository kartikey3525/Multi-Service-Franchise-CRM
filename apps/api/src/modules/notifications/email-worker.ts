import { emailOptedOut } from './preferences.js';
import nodemailer from 'nodemailer';
import { EmailOutboxModel, EmailTemplateModel } from './models.js';

const maxAttempts = 8;

function render(template: string, data: Record<string, unknown>): string {
  return template.replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/gu, (_match, key: string) => {
    const value = data[key];
    return typeof value === 'string'
      ? value.replace(
          /[&<>"']/gu,
          (char) =>
            ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]!,
        )
      : '';
  });
}

export async function deliverPendingEmail(
  smtpUrl: string,
  from: string,
  now = new Date(),
): Promise<boolean> {
  const stale = new Date(now.getTime() - 5 * 60_000);
  const item = await EmailOutboxModel.findOneAndUpdate(
    {
      $or: [
        { status: 'pending', nextAttemptAt: { $lte: now } },
        { status: 'sending', lockedAt: { $lte: stale } },
      ],
    },
    { $set: { status: 'sending', lockedAt: now }, $inc: { attempts: 1 } },
    { returnDocument: 'after', sort: { createdAt: 1 } },
  )
    .lean()
    .exec();
  if (!item) return false;
  try {
    if (await emailOptedOut(item.templateKey, item.to)) {
      await EmailOutboxModel.updateOne(
        { _id: item._id },
        {
          $set: { status: 'suppressed', data: {} },
          $unset: { lockedAt: 1, lastError: 1 },
        },
      ).exec();
      return true;
    }
    const template = await EmailTemplateModel.findOne({ key: item.templateKey, enabled: true })
      .lean()
      .exec();
    if (!template) throw new Error('Email template unavailable');
    const transporter = nodemailer.createTransport(smtpUrl);
    await transporter.sendMail({
      from,
      to: item.to,
      subject: render(template.subject, item.data ?? {}),
      text: render(template.body, item.data ?? {}).replace(/<[^>]*>/gu, ''),
      html: render(template.body, item.data ?? {}),
    });
    await EmailOutboxModel.updateOne(
      { _id: item._id },
      {
        $set: { status: 'sent', sentAt: new Date(), data: {} },
        $unset: { lockedAt: 1, lastError: 1 },
      },
    ).exec();
  } catch (error) {
    const attempts = item.attempts;
    const delay = Math.min(60 * 60_000, 1_000 * 2 ** Math.min(attempts, 12));
    await EmailOutboxModel.updateOne(
      { _id: item._id },
      {
        $set: {
          status: attempts >= maxAttempts ? 'failed' : 'pending',
          nextAttemptAt: new Date(Date.now() + delay),
          lastError: error instanceof Error ? error.name.slice(0, 100) : 'DeliveryError',
        },
        $unset: { lockedAt: 1 },
      },
    ).exec();
  }
  return true;
}
