import mongoose, { Types } from 'mongoose';
import { scopeToActor, type Actor } from '../identity/actor.js';
import { PartnerUserModel } from '../partners/models.js';
import { UserModel } from '../identity/models.js';
import { CustomerModel } from '../orders/models.js';
import { EmailOutboxModel } from '../notifications/models.js';
import { ReminderModel, ReminderNotificationModel, type Reminder } from './models.js';

function requirePartner(actor: Actor | undefined): asserts actor is Actor & { partnerId: string } {
  if (
    !actor?.userId ||
    actor.kind !== 'partner' ||
    !actor.partnerId ||
    !Types.ObjectId.isValid(actor.partnerId)
  )
    throw new Error('PARTNER_ACTOR_REQUIRED');
}

function dto(row: Reminder & { _id: Types.ObjectId; createdAt?: Date }) {
  return {
    id: String(row._id),
    customerId: String(row.customerId),
    kind: row.kind,
    dueOn: row.dueOn,
    message: row.message,
    doneAt: row.doneAt ?? null,
    notifiedAt: row.notifiedAt ?? null,
    createdAt: row.createdAt ?? null,
  };
}

export class MongooseRemindersRepository {
  async list(actor: Actor | undefined, from: Date, through: Date) {
    requirePartner(actor);
    const rows = await ReminderModel.find(
      scopeToActor({ dueOn: { $gte: from, $lt: through } }, actor),
    )
      .sort({ dueOn: 1, _id: 1 })
      .limit(500)
      .lean()
      .exec();
    const customerIds = [...new Set(rows.map((row) => String(row.customerId)))].map(
      (id) => new Types.ObjectId(id),
    );
    const customers = customerIds.length
      ? await CustomerModel.find(scopeToActor({ _id: { $in: customerIds } }, actor))
          .select('_id name')
          .lean()
          .exec()
      : [];
    const names = new Map(customers.map((customer) => [String(customer._id), customer.name]));
    return rows.map((row) => ({
      ...dto(row),
      customerName: names.get(String(row.customerId)) ?? null,
    }));
  }

  async create(
    actor: Actor | undefined,
    input: Pick<Reminder, 'customerId' | 'kind' | 'dueOn' | 'message'>,
    id = new Types.ObjectId(),
  ) {
    requirePartner(actor);
    const partnerId = new Types.ObjectId(actor.partnerId);
    const customer = await CustomerModel.findOne(
      scopeToActor({ _id: input.customerId, status: 'active' as const }, actor),
    )
      .select('_id')
      .lean()
      .exec();
    if (!customer) throw new Error('REMINDER_CUSTOMER_NOT_FOUND');
    const [row] = await ReminderModel.create([{ _id: id, partnerId, ...input }]);
    if (!row) throw new Error('REMINDER_CREATE_FAILED');
    return dto(row.toObject() as Reminder & { _id: Types.ObjectId });
  }

  async complete(actor: Actor | undefined, id: string) {
    requirePartner(actor);
    const row = await ReminderModel.findOneAndUpdate(
      scopeToActor({ _id: new Types.ObjectId(id), doneAt: { $exists: false } }, actor),
      { $set: { doneAt: new Date() } },
      { returnDocument: 'after', runValidators: true },
    )
      .lean()
      .exec();
    if (row) return dto(row);
    const existing = await ReminderModel.findOne(
      scopeToActor({ _id: new Types.ObjectId(id) }, actor),
    )
      .lean()
      .exec();
    return existing ? dto(existing) : null;
  }

  async unreadCount(actor: Actor) {
    return ReminderNotificationModel.countDocuments(
      scopeToActor(
        {
          userId: new Types.ObjectId(actor.userId),
          readAt: { $exists: false },
        },
        actor,
      ),
    );
  }

  async notifications(actor: Actor | undefined, unreadFirst = false) {
    requirePartner(actor);
    const filter = scopeToActor({ userId: new Types.ObjectId(actor.userId) }, actor);
    const rows = await ReminderNotificationModel.find(filter)
      .sort(unreadFirst ? { readAt: 1, createdAt: -1, _id: -1 } : { createdAt: -1, _id: -1 })
      .limit(100)
      .lean()
      .exec();
    return rows.map((row) => ({
      id: String(row._id),
      reminderId: String(row.reminderId),
      readAt: row.readAt ?? null,
      createdAt: row.createdAt,
      title: 'Customer reminder due',
      message: 'A customer reminder is due today.',
      href: '/partner/reminders',
    }));
  }

  async markNotificationsRead(actor: Actor | undefined, ids: string[]) {
    requirePartner(actor);
    const objectIds = ids.map((id) => new Types.ObjectId(id));
    if (!objectIds.length) return;
    await ReminderNotificationModel.updateMany(
      scopeToActor(
        {
          _id: { $in: objectIds },
          userId: new Types.ObjectId(actor.userId),
          readAt: { $exists: false },
        },
        actor,
      ),
      { $set: { readAt: new Date() } },
    ).exec();
  }
}

/** One transaction claims a due reminder and creates inbox/email rows, so retries are harmless. */
export async function dispatchCustomerReminders(
  now = new Date(),
  emailEnabled = false,
): Promise<number> {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);
  const part = (type: string) => parts.find((item) => item.type === type)?.value ?? '';
  const dayEnd = new Date(`${part('year')}-${part('month')}-${part('day')}T23:59:59.999+05:30`);
  const candidates = await ReminderModel.find({
    dueOn: { $lte: dayEnd },
    doneAt: { $exists: false },
    notifiedAt: { $exists: false },
  })
    .select('_id partnerId customerId kind dueOn message')
    .sort({ dueOn: 1, _id: 1 })
    .limit(100)
    .lean()
    .exec();
  let sent = 0;
  for (const reminder of candidates) {
    const session = await mongoose.startSession();
    let delivered = false;
    try {
      await session.withTransaction(async () => {
        delivered = false;
        const claimed = await ReminderModel.updateOne(
          { _id: reminder._id, doneAt: { $exists: false }, notifiedAt: { $exists: false } },
          { $set: { notifiedAt: now } },
          { session },
        ).exec();
        if (claimed.modifiedCount !== 1) return;
        const customer = await CustomerModel.findOne({
          _id: reminder.customerId,
          partnerId: reminder.partnerId,
          status: 'active',
        })
          .select('_id name email')
          .session(session)
          .lean()
          .exec();
        if (!customer) throw new Error('CRM_REMINDER_CUSTOMER_UNAVAILABLE');
        const memberships = await PartnerUserModel.find({
          partnerId: reminder.partnerId,
          role: { $in: ['owner', 'staff'] },
        })
          .select('userId')
          .session(session)
          .lean()
          .exec();
        const ids = [...new Set(memberships.map(({ userId }) => String(userId)))].map(
          (id) => new Types.ObjectId(id),
        );
        const users = ids.length
          ? await UserModel.find({ _id: { $in: ids }, kind: 'partner', status: 'active' })
              .select('_id')
              .session(session)
              .lean()
              .exec()
          : [];
        if (!users.length) throw new Error('CRM_REMINDER_RECIPIENT_UNAVAILABLE');
        await ReminderNotificationModel.bulkWrite(
          users.map((user) => ({
            updateOne: {
              filter: { userId: user._id, reminderId: reminder._id },
              update: {
                $setOnInsert: {
                  userId: user._id,
                  partnerId: reminder.partnerId,
                  reminderId: reminder._id,
                },
              },
              upsert: true,
            },
          })),
          { session, ordered: true },
        );
        if (emailEnabled && customer.email) {
          const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(
            reminder.dueOn,
          );
          const dedupeKey = `crm-reminder:${String(reminder._id)}:${customer._id.toHexString()}`;
          await EmailOutboxModel.updateOne(
            { dedupeKey },
            {
              $setOnInsert: {
                to: customer.email,
                templateKey: 'crm_customer_reminder',
                data: { customerName: customer.name, reminder: reminder.message, dueDate: day },
                dedupeKey,
                status: 'pending',
                attempts: 0,
                nextAttemptAt: now,
              },
            },
            { upsert: true, session },
          ).exec();
        }
        delivered = true;
      });
      if (delivered) sent += 1;
    } finally {
      await session.endSession();
    }
  }
  return sent;
}
