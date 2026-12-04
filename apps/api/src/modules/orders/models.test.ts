import { Types } from 'mongoose';
import { describe, expect, it } from 'vitest';
import { CustomerModel, OrderEventModel, OrderModel } from './models.js';
import { CustomerStatusLinkModel } from './status-links.models.js';

describe('customer and order model contracts', () => {
  it('requires partner scope and hides encrypted customer PAN by default', () => {
    expect(CustomerModel.schema.path('partnerId').isRequired).toBe(true);
    expect(CustomerModel.schema.path('panEnc').options.select).toBe(false);
    expect(CustomerModel.schema.indexes().map(([, options]) => options.name)).toContain(
      'customers_partner_mobile',
    );
    expect(CustomerModel.schema.indexes().map(([, options]) => options.name)).toContain(
      'customers_partner_source_lead_unique',
    );
  });

  it('snapshots order price and form version as safe integer values', async () => {
    const order = new OrderModel({
      number: 'SYN-0001',
      partnerId: new Types.ObjectId(),
      customerId: new Types.ObjectId(),
      serviceId: new Types.ObjectId(),
      formVersion: 1,
      formData: { syntheticField: 'synthetic value' },
      pricePaise: 10_000,
      gstPaise: 1_800,
      customerFeePaise: 0,
    });
    await expect(order.validate()).resolves.toBeUndefined();
    expect(order.status).toBe('draft');
    expect(OrderModel.schema.indexes().map(([, options]) => options.name)).toContain(
      'orders_assignee_status_created',
    );
  });

  it('has an append-only order event history with timeline indexes', () => {
    expect(OrderEventModel.schema.path('orderId').isRequired).toBe(true);
    expect(OrderEventModel.schema.indexes().map(([, options]) => options.name)).toContain(
      'order_events_order_timeline',
    );
  });

  it('stores one token hash per order, never selects it by default, and expires records', () => {
    expect(CustomerStatusLinkModel.schema.path('tokenHash').isRequired).toBe(true);
    expect(CustomerStatusLinkModel.schema.path('tokenHash').options.select).toBe(false);
    expect(CustomerStatusLinkModel.schema.path('expiresAt').isRequired).toBe(true);
    expect(CustomerStatusLinkModel.schema.indexes().map(([, options]) => options.name)).toEqual(
      expect.arrayContaining([
        'customer_status_link_order_unique',
        'customer_status_link_token_hash_unique',
        'customer_status_link_expiry',
      ]),
    );
  });

  it('keeps invoice billing address optional and exposes one order invoice index', async () => {
    expect(CustomerModel.schema.path('billingAddress').options.required).not.toBe(true);
    expect(CustomerModel.schema.path('billingState').options.required).not.toBe(true);
    const { InvoiceModel } = await import('../billing/models.js');
    expect(InvoiceModel.schema.indexes().map(([, options]) => options.name)).toContain(
      'invoices_order_unique',
    );
  });
});
