import { Types } from 'mongoose';
import { describe, expect, it } from 'vitest';
import {
  CommissionEntryModel,
  CommissionRuleModel,
  PayoutBatchModel,
  PayoutItemModel,
  PayoutRequestModel,
  commissionEntryStatuses,
  commissionScopes,
  payoutRequestStatuses,
} from './models.js';

const objectId = () => new Types.ObjectId();

describe('commission and payout model contracts', () => {
  it('validates a synthetic rule and indexes rule lookup dimensions', async () => {
    const rule = new CommissionRuleModel({
      scope: 'service',
      serviceId: objectId(),
      type: 'flat',
      value: 0,
      uplineLevel: 0,
      priority: 0,
      active: false,
    });
    await expect(rule.validate()).resolves.toBeUndefined();
    expect(commissionScopes).toEqual(['service', 'category', 'plan', 'tier']);
    expect(CommissionRuleModel.schema.indexes().map(([, options]) => options.name)).toEqual(
      expect.arrayContaining([
        'commission_rules_active_scope_validity',
        'commission_rules_resolution_candidates',
      ]),
    );
    rule.value = 1.5;
    await expect(rule.validate()).rejects.toThrow(/value/u);
  });

  it('validates integer-paise commission entries and uniqueness per order/partner/level', async () => {
    const entry = new CommissionEntryModel({
      orderId: objectId(),
      partnerId: objectId(),
      ruleId: objectId(),
      level: 0,
      amountPaise: 1250,
      status: 'earned',
    });
    await expect(entry.validate()).resolves.toBeUndefined();
    expect(commissionEntryStatuses).toEqual(['earned', 'reversed', 'paid']);
    expect(CommissionEntryModel.schema.indexes().map(([, options]) => options.name)).toEqual(
      expect.arrayContaining([
        'commission_entries_order_partner_level_unique',
        'commission_entries_partner_status_created',
      ]),
    );
    entry.amountPaise = 1.25;
    await expect(entry.validate()).rejects.toThrow(/amountPaise/u);
  });

  it('stores payout request, batch and item paise as safe integers with request states', async () => {
    const request = new PayoutRequestModel({
      partnerId: objectId(),
      amountPaise: 100,
      status: 'requested',
    });
    await expect(request.validate()).resolves.toBeUndefined();
    expect(payoutRequestStatuses).toEqual(['requested', 'batched', 'paid', 'rejected']);
    request.amountPaise = 0;
    await expect(request.validate()).rejects.toThrow(/amountPaise/u);

    const batch = new PayoutBatchModel({ totalPaise: 100 });
    await expect(batch.validate()).resolves.toBeUndefined();
    expect(batch.status).toBe('draft');
    batch.totalPaise = Number.MAX_SAFE_INTEGER + 1;
    await expect(batch.validate()).rejects.toThrow(/totalPaise/u);

    const item = new PayoutItemModel({
      batchId: objectId(),
      payoutRequestId: objectId(),
      tdsPaise: 0,
      netPaise: 100,
    });
    await expect(item.validate()).resolves.toBeUndefined();
    expect(PayoutItemModel.schema.indexes().map(([, options]) => options.name)).toEqual(
      expect.arrayContaining(['payout_items_request_unique', 'payout_items_batch_request']),
    );
    item.netPaise = 10.5;
    await expect(item.validate()).rejects.toThrow(/netPaise/u);
  });
});
