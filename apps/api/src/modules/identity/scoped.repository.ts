import type { Model } from 'mongoose';
import type { Actor } from './actor.js';
import { scopeToActor } from './actor.js';

/**
 * Base repository for collections that belong to a partner. Partner filters are
 * always intersected with the Actor's partner ID before reaching MongoDB.
 */
export class MongooseActorScopedRepository<T extends { partnerId: unknown }> {
  constructor(private readonly model: Model<T>) {}

  async findMany(actor: Actor | undefined, filter: Record<string, unknown> = {}): Promise<T[]> {
    const safeFilter = scopeToActor(filter as Record<string, unknown>, actor);
    return (await this.model
      .find(safeFilter as never)
      .lean()
      .exec()) as T[];
  }

  async findOne(actor: Actor | undefined, filter: Record<string, unknown> = {}): Promise<T | null> {
    const safeFilter = scopeToActor(filter as Record<string, unknown>, actor);
    return (await this.model
      .findOne(safeFilter as never)
      .lean()
      .exec()) as T | null;
  }
}
