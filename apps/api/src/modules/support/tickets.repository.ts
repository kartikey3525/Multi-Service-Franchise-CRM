import { createHash, randomUUID } from 'node:crypto';
import mongoose, { type ClientSession } from 'mongoose';
import { scopeToActor, type Actor } from '../identity/actor.js';
import type { PermissionResolver } from '../identity/permissions.js';
import { UserModel } from '../identity/models.js';
import { OrderModel } from '../orders/models.js';
import { PartnerUserModel } from '../partners/models.js';
import type { S3UploadSigner } from '../files/s3-upload-signer.js';
import { EmailOutboxModel } from '../notifications/models.js';
import { supportPolicy, ticketStatuses } from './policy.js';

type Status = (typeof ticketStatuses)[number];
export type Upload = { contentType: string; size: number };
type Attachment = Upload & { id: string; key: string; expiresAt: Date };
type Ticket = {
  _id: string;
  number: string;
  partnerId: string;
  orderId?: string;
  category: string;
  subject: string;
  status: Status;
  priority: 'normal';
  assignedTo?: string;
  slaDueAt: Date;
  createdAt: Date;
  updatedAt: Date;
};
type Message = {
  _id: string;
  ticketId: string;
  authorUserId: string;
  authorKind: Actor['kind'];
  body: string;
  digest: string;
  attachments: Attachment[];
  createdAt: Date;
};
type Notice = { _id: string; userId: string; ticketId: string; createdAt: Date; readAt?: Date };
type Policy = NonNullable<ReturnType<typeof supportPolicy>>;
export class TicketError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
  ) {
    super(code);
  }
}
const hash = (...parts: unknown[]) =>
  createHash('sha256').update(JSON.stringify(parts)).digest('hex');
const missing = () => new TicketError(404, 'TICKET_NOT_FOUND');
const summary = (t: Ticket) => ({
  id: t._id,
  number: t.number,
  category: t.category,
  status: t.status,
  slaDueAt: t.slaDueAt,
  updatedAt: t.updatedAt,
  assigned: Boolean(t.assignedTo),
});
const transitions: Record<Status, Status[]> = {
  open: ['in_progress'],
  in_progress: ['open', 'resolved'],
  resolved: ['in_progress'],
};

export class TicketsRepository {
  constructor(
    private readonly permissions: PermissionResolver,
    private readonly signer: Pick<S3UploadSigner, 'signPut' | 'signGet' | 'objectExists'>,
    private readonly enabled = false,
    private readonly emailEnabled = false,
  ) {}

  private get db() {
    const db = mongoose.connection.db;
    if (!db) throw new Error('Support database unavailable');
    return db;
  }
  private get tickets() {
    return this.db.collection<Ticket>('tickets');
  }
  private get messages() {
    return this.db.collection<Message>('ticket_messages');
  }
  private get notices() {
    return this.db.collection<Notice>('support_notifications');
  }

  private async gate(actor: Actor, session?: ClientSession) {
    if (this.enabled) {
      const policy = supportPolicy(
        await this.db
          .collection('settings')
          .findOne({ key: 'support_ticket_policy' }, session ? { session } : {}),
        new Date(),
      );
      if (
        policy &&
        (actor.kind === 'partner' ? actor.partnerId : policy.agents.includes(actor.userId))
      )
        return policy;
    }
    throw new TicketError(423, 'SUPPORT_CLOSED');
  }

  async inbox(actor: Actor, countOnly = false) {
    try {
      await this.gate(actor);
    } catch (error) {
      if (error instanceof TicketError && error.status === 423) return { items: [], unread: 0 };
      throw error;
    }
    const filter = { userId: actor.userId };
    const [items, unread] = await Promise.all([
      countOnly
        ? []
        : this.notices.find(filter).sort({ readAt: 1, createdAt: -1, _id: -1 }).limit(50).toArray(),
      this.notices.countDocuments({ ...filter, readAt: { $exists: false } }),
    ]);
    return { items, unread };
  }

  async markInboxRead(actor: Actor, ids: string[]) {
    try {
      await this.gate(actor);
    } catch (error) {
      if (error instanceof TicketError && error.status === 423) return;
      throw error;
    }
    await this.notices.updateMany(
      { userId: actor.userId, _id: { $in: ids }, readAt: { $exists: false } },
      { $set: { readAt: new Date() } },
    );
  }

  private async ticket(actor: Actor, id: string, session?: ClientSession) {
    const ticket = await this.tickets.findOne(
      scopeToActor({ _id: id }, actor),
      session ? { session } : {},
    );
    if (!ticket) throw missing();
    return ticket;
  }

  async list(actor: Actor, status?: Status, page = 1) {
    const policy = await this.gate(actor);
    const items = await this.tickets
      .find(scopeToActor(status ? { status } : {}, actor))
      .sort(actor.kind === 'admin' ? { slaDueAt: 1, _id: 1 } : { createdAt: -1, _id: -1 })
      .skip((page - 1) * 50)
      .limit(50)
      .toArray();
    const agents = [];
    if (actor.kind === 'admin') {
      for (const [index, id] of policy.agents.entries()) {
        if (await this.activeAgent(id)) agents.push({ id, position: index + 1 });
      }
    }
    const orders =
      actor.kind === 'partner' &&
      (await this.permissions.permissionsForUser(actor.userId, 'partner')).has('orders.view')
        ? await OrderModel.find(scopeToActor({ status: { $ne: 'draft' as const } }, actor))
            .select('_id number')
            .sort({ createdAt: -1 })
            .limit(100)
            .lean()
        : [];
    const notices = await this.notices
      .find({ userId: actor.userId })
      .sort({ createdAt: -1 })
      .limit(20)
      .toArray();
    return {
      items: items.map(summary),
      categories: policy.categories.map(({ key }) => key),
      agents,
      orders: orders.map((order) => ({ id: String(order._id), number: order.number })),
      notices: notices.map(({ ticketId, createdAt }) => ({ ticketId, createdAt })),
    };
  }

  async detail(actor: Actor, id: string, page = 1) {
    await this.gate(actor);
    const ticket = await this.ticket(actor, id);
    const orderId = ticket.orderId;
    const canSeeOrder =
      orderId &&
      (await this.permissions.permissionsForUser(actor.userId, actor.kind)).has('orders.view');
    const order = canSeeOrder
      ? await OrderModel.findOne(scopeToActor({ _id: orderId, partnerId: ticket.partnerId }, actor))
          .select('number')
          .lean()
      : null;
    const messages = await this.messages
      .find({ ticketId: id })
      .sort({ createdAt: -1, _id: -1 })
      .skip((page - 1) * 50)
      .limit(50)
      .toArray();
    return {
      ...summary(ticket),
      subject: ticket.subject,
      order: order ? { number: order.number } : null,
      messages: messages.map(({ _id, authorKind, body, createdAt, attachments }) => ({
        id: _id,
        authorKind,
        body,
        createdAt,
        attachments: attachments.map(({ id, contentType }) => ({ id, contentType })),
      })),
    };
  }

  async write(
    actor: Actor,
    key: string,
    input: {
      ticketId?: string;
      category?: string;
      subject?: string;
      orderId?: string | undefined;
      body: string;
      files: Upload[];
    },
  ) {
    const ticketId = input.ticketId ?? hash('ticket', actor.partnerId, actor.userId, key);
    const messageId = hash('message', ticketId, actor.userId, key);
    const digest = hash(input);
    const saved = await mongoose.connection
      .transaction(async (session) => {
        const policy = await this.gate(actor, session);
        const previous = await this.messages.findOne({ _id: messageId }, { session });
        if (previous) {
          await this.ticket(actor, ticketId, session);
          if (previous.digest !== digest) throw new TicketError(409, 'SUPPORT_RETRY_CONFLICT');
          return { message: previous, replayed: true };
        }
        const now = new Date();
        let ticket: Ticket;
        if (input.ticketId) {
          ticket = await this.ticket(actor, ticketId, session);
          if (ticket.status === 'resolved') throw new TicketError(409, 'TICKET_RESOLVED');
          await this.tickets.updateOne(
            { _id: ticketId },
            { $set: { updatedAt: now } },
            { session },
          );
        } else {
          const category = policy.categories.find(({ key }) => key === input.category);
          if (actor.kind !== 'partner' || !actor.partnerId || !category || !input.subject)
            throw new TicketError(400, 'INVALID_TICKET');
          if (input.orderId) {
            const canReadOrders = (
              await this.permissions.permissionsForUser(actor.userId, 'partner')
            ).has('orders.view');
            const order =
              canReadOrders &&
              (await OrderModel.exists(
                scopeToActor({ _id: input.orderId, status: { $ne: 'draft' as const } }, actor),
              ).session(session));
            if (!order) throw missing();
          }
          ticket = {
            _id: ticketId,
            number: 'TKT-' + randomUUID(),
            partnerId: actor.partnerId,
            category: category.key,
            subject: input.subject,
            status: 'open',
            priority: 'normal',
            slaDueAt: new Date(+now + category.slaMinutes * 60000),
            createdAt: now,
            updatedAt: now,
            ...(input.orderId ? { orderId: input.orderId } : {}),
          };
          await this.tickets.insertOne(ticket, { session });
        }
        const message: Message = {
          _id: messageId,
          ticketId,
          authorUserId: actor.userId,
          authorKind: actor.kind,
          body: input.body,
          digest,
          createdAt: now,
          attachments: input.files.map((file) => ({
            ...file,
            id: randomUUID(),
            key: 'support/' + randomUUID(),
            expiresAt: new Date(+now + 15 * 60000),
          })),
        };
        await this.messages.insertOne(message, { session });
        await this.notify(actor, policy, ticket, messageId, session, now);
        return { message, replayed: false };
      })
      .catch(async (error: unknown) => {
        // A concurrent first insert can lose the unique-key race instead of being retried by Mongo.
        if (!(error instanceof Error && 'code' in error && error.code === 11000)) throw error;
        await this.gate(actor);
        await this.ticket(actor, ticketId);
        const message = await this.messages.findOne({ _id: messageId });
        if (!message || message.digest !== digest)
          throw new TicketError(409, 'SUPPORT_RETRY_CONFLICT');
        return { message, replayed: true };
      });
    const uploads = [];
    let expiredUpload = false;
    for (const [slot, item] of saved.message.attachments.entries()) {
      if (await this.signer.objectExists(item.key)) continue;
      if (+item.expiresAt > Date.now() + 600000) {
        uploads.push({
          slot,
          id: item.id,
          url: await this.signer.signPut(item.key, item.contentType, item.size, true),
          contentType: item.contentType,
          size: item.size,
        });
      } else expiredUpload = true;
    }
    return { id: ticketId, messageId, replayed: saved.replayed, uploads, expiredUpload };
  }

  private async activeAgent(id: string, session?: ClientSession) {
    const active = await UserModel.exists({
      _id: id,
      kind: 'admin',
      status: 'active',
      totpEnabled: true,
    }).session(session ?? null);
    return Boolean(
      active && (await this.permissions.permissionsForUser(id, 'admin')).has('support.manage'),
    );
  }

  async update(
    actor: Actor,
    id: string,
    input: { status: Status; assignedTo?: string | undefined },
  ) {
    return mongoose.connection.transaction(async (session) => {
      const policy = await this.gate(actor, session);
      const ticket = await this.ticket(actor, id, session);
      if (
        input.assignedTo &&
        (!policy.agents.includes(input.assignedTo) ||
          !(await this.activeAgent(input.assignedTo, session)))
      )
        throw new TicketError(400, 'INVALID_SUPPORT_AGENT');
      if (ticket.status !== input.status && !transitions[ticket.status].includes(input.status))
        throw new TicketError(409, 'INVALID_TICKET_STATUS');
      const assignedTo = input.assignedTo ?? ticket.assignedTo;
      if (
        input.status === 'in_progress' &&
        (!assignedTo ||
          !policy.agents.includes(assignedTo) ||
          !(await this.activeAgent(assignedTo, session)))
      )
        throw new TicketError(409, 'SUPPORT_ASSIGNMENT_REQUIRED');
      if (ticket.status === input.status && assignedTo === ticket.assignedTo)
        return { ...summary(ticket), replayed: true };
      const now = new Date();
      await this.tickets.updateOne(
        { _id: id },
        { $set: { status: input.status, ...(assignedTo ? { assignedTo } : {}), updatedAt: now } },
        { session },
      );
      const updated = {
        ...ticket,
        status: input.status,
        ...(assignedTo ? { assignedTo } : {}),
        updatedAt: now,
      };
      await this.notify(actor, policy, updated, randomUUID(), session, now);
      return { ...summary(updated), replayed: false };
    });
  }

  async download(actor: Actor, id: string, messageId: string, attachmentId: string) {
    await this.gate(actor);
    await this.ticket(actor, id);
    const message = await this.messages.findOne({ _id: messageId, ticketId: id });
    const attachment = message?.attachments.find((item) => item.id === attachmentId);
    if (!attachment || !(await this.signer.objectExists(attachment.key))) throw missing();
    return { url: await this.signer.signGet(attachment.key) };
  }

  private async notify(
    actor: Actor,
    policy: Policy,
    ticket: Ticket,
    event: string,
    session: ClientSession,
    now: Date,
  ) {
    const recipients =
      actor.kind === 'partner'
        ? ticket.assignedTo
          ? [ticket.assignedTo]
          : policy.agents
        : (
            await PartnerUserModel.find({ partnerId: ticket.partnerId, role: 'owner' })
              .select('userId')
              .session(session)
              .lean()
          ).map((row) => String(row.userId));
    for (const id of new Set(recipients)) {
      if (
        actor.kind === 'partner' &&
        (!policy.agents.includes(id) || !(await this.activeAgent(id, session)))
      )
        continue;
      const user = await UserModel.findOne({
        _id: id,
        kind: actor.kind === 'partner' ? 'admin' : 'partner',
        status: 'active',
      })
        .select('_id email')
        .session(session)
        .lean();
      if (!user) continue;
      const dedupeKey = 'support:' + hash(event, id);
      await this.notices.insertOne(
        { _id: dedupeKey, userId: id, ticketId: ticket._id, createdAt: now },
        { session },
      );
      if (this.emailEnabled && policy.email)
        await EmailOutboxModel.create(
          [
            {
              to: user.email,
              templateKey: 'support_ticket_update',
              dedupeKey,
              data: {},
              status: 'pending',
              attempts: 0,
              nextAttemptAt: now,
            },
          ],
          { session },
        );
    }
  }
}
