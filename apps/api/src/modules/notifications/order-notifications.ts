import mongoose, { Schema, type ClientSession, type Model } from 'mongoose';
import { PartnerUserModel } from '../partners/models.js';
import { UserModel } from '../identity/models.js';
import { scopeToActor, type Actor } from '../identity/actor.js';
import { OrderModel } from '../orders/models.js';
import { EmailOutboxModel, EmailTemplateModel } from './models.js';

export type OrderNotification = Readonly<{
  userId: mongoose.Types.ObjectId;
  partnerId: mongoose.Types.ObjectId;
  orderId: mongoose.Types.ObjectId;
  eventId: mongoose.Types.ObjectId;
  eventType: string;
  orderNumber: string;
  status: string;
  title: string;
  message: string;
  createdAt?: Date;
  readAt?: Date;
}>;

const schema = new Schema<OrderNotification>(
  {
    userId: { type: Schema.Types.ObjectId, required: true },
    partnerId: { type: Schema.Types.ObjectId, required: true },
    orderId: { type: Schema.Types.ObjectId, required: true },
    eventId: { type: Schema.Types.ObjectId, required: true },
    eventType: { type: String, required: true, maxlength: 80 },
    orderNumber: { type: String, required: true, maxlength: 80 },
    status: { type: String, required: true, maxlength: 40 },
    title: { type: String, required: true, maxlength: 160 },
    message: { type: String, required: true, maxlength: 500 },
    readAt: Date,
  },
  { timestamps: true, versionKey: false, collection: 'order_notifications' },
);
schema.index(
  { userId: 1, eventId: 1 },
  { unique: true, name: 'order_notifications_user_event_unique' },
);
schema.index({ userId: 1, readAt: 1, createdAt: -1 }, { name: 'order_notifications_inbox' });
export const OrderNotificationModel: Model<OrderNotification> = mongoose.models.OrderNotification
  ? (mongoose.models.OrderNotification as Model<OrderNotification>)
  : mongoose.model<OrderNotification>('OrderNotification', schema);

const allowedEvents = new Set([
  'submitted',
  'assigned',
  'order_start',
  'order_query_raised',
  'order_query_answered',
  'order_complete',
  'order_reject',
  'order_cancel',
  'order_refunded',
]);

export class MongooseOrderNotificationRepository {
  constructor(private readonly emailEnabled = false) {}

  async record(eventId: mongoose.Types.ObjectId, session: ClientSession): Promise<void> {
    const event = await mongoose.connection.db
      ?.collection('order_events')
      .findOne({ _id: eventId }, { session });
    if (!event || !allowedEvents.has(String(event.eventType))) return;
    const order = await OrderModel.findById(event.orderId).session(session).lean().exec();
    if (!order) return;
    const recipients = new Map<string, { id: mongoose.Types.ObjectId; email: string }>();
    const partnerUsers = await PartnerUserModel.find({ partnerId: order.partnerId, role: 'owner' })
      .session(session)
      .lean()
      .exec();
    const partnerIds = partnerUsers.map((membership) => membership.userId);
    const users = await UserModel.find({
      _id: { $in: partnerIds },
      kind: 'partner',
      status: 'active',
    })
      .select('_id email')
      .session(session)
      .lean()
      .exec();
    for (const user of users) recipients.set(String(user._id), { id: user._id, email: user.email });
    if (order.assignedTo) {
      const processor = await UserModel.findOne({
        _id: order.assignedTo,
        kind: 'admin',
        status: 'active',
      })
        .select('_id email')
        .session(session)
        .lean()
        .exec();
      if (processor)
        recipients.set(String(processor._id), { id: processor._id, email: processor.email });
    }
    const templateKey = `order_${String(event.eventType).replace(/^order_/u, '')}`;
    const template = await EmailTemplateModel.findOne({ key: templateKey })
      .session(session)
      .lean()
      .exec();
    const data = { orderNumber: order.number, status: order.status };
    const docs = [...recipients.values()].map((recipient) => ({
      userId: recipient.id,
      partnerId: order.partnerId,
      orderId: order._id,
      eventId: event._id,
      eventType: String(event.eventType),
      orderNumber: order.number,
      status: order.status,
      title: render(template?.inAppTitle ?? 'Order update', data),
      message: render(template?.inAppBody ?? 'Order {{orderNumber}} is now {{status}}.', data),
    }));
    for (const notification of docs) {
      await OrderNotificationModel.updateOne(
        { userId: notification.userId, eventId: notification.eventId },
        { $setOnInsert: notification },
        { upsert: true, session },
      ).exec();
    }
    if (!this.emailEnabled || !template?.enabled || !(await emailGateOpen(session))) return;
    for (const recipient of recipients.values()) {
      if (recipient.email) {
        const dedupeKey = `order-event:${String(event._id)}:${String(recipient.id)}`;
        await EmailOutboxModel.updateOne(
          { dedupeKey },
          {
            $setOnInsert: {
              to: recipient.email,
              templateKey,
              data,
              dedupeKey,
              status: 'pending',
              attempts: 0,
            },
          },
          { upsert: true, session },
        ).exec();
      }
    }
  }

  async unreadCount(actor: Actor) {
    return OrderNotificationModel.countDocuments(
      scopeToActor(
        {
          userId: new mongoose.Types.ObjectId(actor.userId),
          readAt: { $exists: false },
        },
        actor,
      ),
    );
  }

  async list(actor: Actor, limit = 50, unreadFirst = false) {
    const filter = scopeToActor({ userId: new mongoose.Types.ObjectId(actor.userId) }, actor);
    const items = await OrderNotificationModel.find(filter)
      .sort(unreadFirst ? { readAt: 1, createdAt: -1, _id: -1 } : { createdAt: -1, _id: -1 })
      .limit(Math.min(Math.max(limit, 1), 100))
      .lean()
      .exec();
    return items.map((item) => ({
      id: String(item._id),
      orderId: String(item.orderId),
      orderNumber: item.orderNumber,
      eventType: item.eventType,
      status: item.status,
      readAt: item.readAt ?? null,
      createdAt: item.createdAt,
      title: item.title,
      message: item.message,
      href: `${actor.kind === 'admin' ? '/admin' : ''}/orders/${String(item.orderId)}`,
    }));
  }

  async markRead(actor: Actor, ids: string[]) {
    const objectIds = ids
      .filter((id) => mongoose.Types.ObjectId.isValid(id))
      .map((id) => new mongoose.Types.ObjectId(id));
    const filter = scopeToActor(
      {
        userId: new mongoose.Types.ObjectId(actor.userId),
        _id: { $in: objectIds },
        readAt: { $exists: false },
      },
      actor,
    );
    if (objectIds.length)
      await OrderNotificationModel.updateMany(filter, { $set: { readAt: new Date() } }).exec();
  }

  async templates() {
    return EmailTemplateModel.find({ key: /^order_/u })
      .select('key subject body inAppTitle inAppBody enabled')
      .sort({ key: 1 })
      .lean()
      .exec();
  }

  async updateTemplate(
    key: string,
    patch: {
      subject: string;
      body: string;
      inAppTitle: string;
      inAppBody: string;
      enabled: boolean;
    },
  ) {
    return EmailTemplateModel.findOneAndUpdate(
      { key },
      { $set: patch },
      { new: true, runValidators: true },
    )
      .select('key subject body inAppTitle inAppBody enabled')
      .lean()
      .exec();
  }
}

function render(template: string, data: Record<string, string>) {
  return template.replace(
    /\{\{\s*(orderNumber|status)\s*\}\}/gu,
    (_match, key: string) => data[key] ?? '',
  );
}

async function emailGateOpen(session: ClientSession) {
  const db = mongoose.connection.db;
  if (!db) return false;
  const keys = ['oa03_service_terms', 'oa06_order_assignments', 'oa08_order_operations'];
  const rows = await db
    .collection('settings')
    .find({ key: { $in: keys }, approved: true }, { session })
    .toArray();
  return keys.every((key) =>
    rows.some((row) => row.key === key && row.approvedBy && row.approvedAt instanceof Date),
  );
}
