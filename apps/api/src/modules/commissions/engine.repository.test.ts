import { describe, expect, it } from 'vitest';
import { Types, type ClientSession } from 'mongoose';
import { createActor } from '../identity/actor.js';
import type { Order } from '../orders/models.js';
import { MongooseCommissionEngineRepository } from './engine.repository.js';

describe('commission engine default gate', () => {
  it('does not read or write commission state when disabled', async () => {
    const repository = new MongooseCommissionEngineRepository(false);
    const actor = createActor({ userId: new Types.ObjectId().toHexString(), kind: 'admin' });
    const order = {
      _id: new Types.ObjectId(),
      partnerId: new Types.ObjectId(),
      serviceId: new Types.ObjectId(),
      pricePaise: 10_000,
    } as Order & { _id: Types.ObjectId };
    await expect(
      repository.creditForCompletedOrder(actor, order, {} as ClientSession),
    ).resolves.toEqual({ count: 0 });
  });
});
