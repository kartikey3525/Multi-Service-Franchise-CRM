import mongoose, { Types } from 'mongoose';
import { createAuditLogModel, type AuditLogEntry } from '../identity/models.js';

export type AuditFilters = Readonly<{
  actorUserId?: string;
  action?: string;
  entity?: string;
  entityId?: string;
  from?: Date;
  to?: Date;
  page: number;
  pageSize: number;
}>;

export type AuditPage = Readonly<{
  items: AuditLogEntry[];
  page: number;
  pageSize: number;
  total: number;
}>;

export interface AuditRepository {
  append(entry: AuditLogEntry): Promise<void>;
  find(filters: AuditFilters): Promise<AuditPage>;
}

export class MongooseAuditRepository implements AuditRepository {
  private readonly model;

  constructor(connection: mongoose.Connection) {
    this.model = createAuditLogModel(connection);
  }

  async append(entry: AuditLogEntry): Promise<void> {
    await this.model.create(entry);
  }

  async find(filters: AuditFilters): Promise<AuditPage> {
    const query: Record<string, unknown> = {};
    if (filters.actorUserId) query.actorUserId = new Types.ObjectId(filters.actorUserId);
    if (filters.action) query.action = filters.action;
    if (filters.entity) query.entity = filters.entity;
    if (filters.entityId) query.entityId = filters.entityId;
    if (filters.from || filters.to) {
      query.createdAt = {
        ...(filters.from ? { $gte: filters.from } : {}),
        ...(filters.to ? { $lte: filters.to } : {}),
      };
    }

    const [items, total] = await Promise.all([
      this.model
        .find(query)
        .sort({ createdAt: -1, _id: -1 })
        .skip((filters.page - 1) * filters.pageSize)
        .limit(filters.pageSize)
        .lean()
        .exec(),
      this.model.countDocuments(query).exec(),
    ]);
    return {
      items: items as AuditLogEntry[],
      page: filters.page,
      pageSize: filters.pageSize,
      total,
    };
  }
}
