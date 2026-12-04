import mongoose, { Types } from 'mongoose';
import { scopeToActor, type Actor } from '../identity/actor.js';
import { RoleModel, UserModel, UserRoleModel } from '../identity/models.js';
import { OrderEventModel, OrderModel } from './models.js';
import { activeSlaDueAt, nextRoundRobinIndex } from './queue.logic.js';
import { MongooseOrderNotificationRepository } from '../notifications/order-notifications.js';

export type OrderQueueFilters = Readonly<{
  status?: string;
  serviceId?: string;
  partnerId?: string;
  assignedTo?: string | 'unassigned';
  page: number;
  pageSize: number;
}>;

function adminScope(filter: Record<string, unknown>, actor: Actor) {
  return scopeToActor(filter, actor);
}

export class MongooseOrderQueueRepository {
  constructor(
    private readonly assignmentEnabled = false,
    private readonly notifications = new MongooseOrderNotificationRepository(),
  ) {}

  private async gateOpen(session?: mongoose.ClientSession) {
    if (!this.assignmentEnabled) return false;
    const approval = await mongoose.connection.db
      ?.collection('settings')
      .findOne({ key: 'oa06_order_assignments', approved: true }, session ? { session } : {});
    return Boolean(
      approval?.approvedBy &&
      Types.ObjectId.isValid(String(approval.approvedBy)) &&
      approval.approvedAt instanceof Date,
    );
  }

  async list(actor: Actor, filters: OrderQueueFilters) {
    if (actor.kind !== 'admin') throw new Error('ADMIN_ACTOR_REQUIRED');
    const query: Record<string, unknown> = {};
    if (filters.status) query.status = filters.status;
    if (filters.serviceId) query.serviceId = new Types.ObjectId(filters.serviceId);
    if (filters.partnerId) query.partnerId = new Types.ObjectId(filters.partnerId);
    if (filters.assignedTo === 'unassigned') query.assignedTo = { $exists: false };
    else if (filters.assignedTo) query.assignedTo = new Types.ObjectId(filters.assignedTo);
    const scoped = adminScope(query, actor);
    const [rows, total] = await Promise.all([
      OrderModel.find(scoped)
        .select(
          'number partnerId serviceId customerId status assignedTo submittedAt slaDueAt slaPausedTotalSubmittedSec queries pricePaise gstPaise customerFeePaise',
        )
        .sort({ createdAt: -1, _id: -1 })
        .skip((filters.page - 1) * filters.pageSize)
        .limit(filters.pageSize)
        .lean()
        .exec(),
      OrderModel.countDocuments(scoped).exec(),
    ]);
    const assignmentGateOpen = await this.gateOpen();
    const processors = assignmentGateOpen ? await this.eligibleProcessors() : [];
    const names = await UserModel.find({ _id: { $in: processors.map((item) => item._id) } })
      .select('_id name')
      .lean()
      .exec();
    return {
      items: rows.map((row) => ({
        id: String(row._id),
        number: row.number,
        partnerId: String(row.partnerId),
        serviceId: String(row.serviceId),
        customerId: String(row.customerId),
        status: row.status,
        assignedTo: row.assignedTo ? String(row.assignedTo) : null,
        submittedAt: row.submittedAt?.toISOString() ?? null,
        slaDueAt: activeSlaDueAt(row)?.toISOString() ?? null,
        slaPausedTotalSubmittedSec: row.slaPausedTotalSubmittedSec,
        queryOpen: row.queries?.some((query) => !query.answeredAt) ?? false,
        totalPaise: row.pricePaise + row.gstPaise + row.customerFeePaise,
      })),
      page: filters.page,
      pageSize: filters.pageSize,
      total,
      assignmentGateOpen,
      processors: names.map(({ _id, name }) => ({ id: String(_id), name })),
    };
  }

  private async eligibleProcessors(session?: mongoose.ClientSession) {
    const roleIds = await RoleModel.find({ kind: 'admin', permissions: 'orders.process' })
      .select('_id')
      .session(session ?? null)
      .lean()
      .exec();
    if (!roleIds.length) return [];
    const assignments = await UserRoleModel.find({
      roleId: { $in: roleIds.map((role) => role._id) },
    })
      .select('userId')
      .session(session ?? null)
      .lean()
      .exec();
    const ids = [...new Set(assignments.map((assignment) => String(assignment.userId)))].sort();
    return UserModel.find({
      _id: { $in: ids.map((id) => new Types.ObjectId(id)) },
      kind: 'admin',
      status: 'active',
    })
      .select('_id')
      .sort({ _id: 1 })
      .session(session ?? null)
      .lean()
      .exec();
  }

  async assign(
    actor: Actor,
    orderId: string,
    requestedUserId: string | undefined,
    mode: 'manual' | 'round_robin',
  ) {
    if (actor.kind !== 'admin' || !Types.ObjectId.isValid(actor.userId))
      throw new Error('ADMIN_ACTOR_REQUIRED');
    if (
      !Types.ObjectId.isValid(orderId) ||
      (mode === 'manual' && (!requestedUserId || !Types.ObjectId.isValid(requestedUserId)))
    )
      return { kind: 'invalid' as const };
    const session = await mongoose.startSession();
    let result: {
      kind: 'assigned' | 'replay' | 'closed' | 'not_found' | 'ineligible' | 'invalid';
      item?: Record<string, unknown>;
    } = { kind: 'not_found' };
    try {
      await session.withTransaction(async () => {
        if (!(await this.gateOpen(session))) {
          result = { kind: 'closed' };
          return;
        }
        const scoped = adminScope(
          {
            _id: new Types.ObjectId(orderId),
            status: { $in: ['submitted', 'assigned', 'processing'] },
          },
          actor,
        );
        const order = await OrderModel.findOne(scoped).session(session).lean().exec();
        if (!order) return;
        const eligible = await this.eligibleProcessors(session);
        if (!eligible.length) {
          result = { kind: 'ineligible' };
          return;
        }
        let userId = requestedUserId;
        if (mode === 'round_robin') {
          const db = mongoose.connection.db;
          const cursor = await db
            ?.collection('settings')
            .findOneAndUpdate(
              { key: 'order_assignment_cursor' },
              { $inc: { value: 1 }, $setOnInsert: { key: 'order_assignment_cursor' } },
              { upsert: true, returnDocument: 'after', session },
            );
          const index = nextRoundRobinIndex(Number(cursor?.value ?? 1) - 1, eligible.length);
          const selected = index === null ? undefined : eligible[index];
          if (!selected) return;
          userId = String(selected._id);
        }
        if (!userId || !eligible.some((user) => String(user._id) === userId)) {
          result = { kind: 'ineligible' };
          return;
        }
        if (order.assignedTo && String(order.assignedTo) === userId) {
          result = { kind: 'replay', item: { id: String(order._id), assignedTo: userId } };
          return;
        }
        const before = order.assignedTo ? String(order.assignedTo) : null;
        const nextStatus = order.status === 'submitted' ? 'assigned' : order.status;
        await OrderModel.updateOne(
          scoped,
          {
            $set: {
              assignedTo: new Types.ObjectId(userId),
              ...(nextStatus !== order.status ? { status: nextStatus } : {}),
            },
          },
          { session },
        ).exec();
        const [orderEvent] = await OrderEventModel.create(
          [
            {
              orderId: order._id,
              partnerId: order.partnerId,
              actorId: new Types.ObjectId(actor.userId),
              actorKind: 'admin',
              eventType: 'assigned',
              fromStatus: order.status,
              toStatus: nextStatus,
              details: { fromUserId: before, toUserId: userId, mode },
            },
          ],
          { session },
        );
        await this.notifications.record(orderEvent!._id, session);
        result = { kind: 'assigned', item: { id: String(order._id), assignedTo: userId } };
      });
      return result;
    } finally {
      await session.endSession();
    }
  }

  async assignRoundRobin(actor: Actor, orderId: string) {
    if (actor.kind !== 'admin') throw new Error('ADMIN_ACTOR_REQUIRED');
    return this.assign(actor, orderId, undefined, 'round_robin');
  }
}
