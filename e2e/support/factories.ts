export type PartnerFixture = Readonly<{
  id: string;
  code: string;
  businessName: string;
  status: 'pending_payment' | 'active' | 'suspended' | 'closed';
}>;

export type OrderFixture = Readonly<{
  id: string;
  partnerId: string;
  serviceKey: string;
  status: 'draft' | 'submitted' | 'assigned' | 'in_process' | 'query' | 'completed';
  amountPaise: number;
}>;

let sequence = 0;

function nextId(prefix: string): string {
  sequence += 1;
  return `${prefix}-test-${sequence.toString().padStart(4, '0')}`;
}

export function partnerFactory(overrides: Partial<PartnerFixture> = {}): PartnerFixture {
  const id = nextId('partner');
  return {
    id,
    code: `TEST-${id.slice(-4)}`,
    businessName: `Synthetic Test Partner ${id.slice(-4)}`,
    status: 'pending_payment',
    ...overrides,
  };
}

export function orderFactory(
  partnerId: string,
  overrides: Partial<OrderFixture> = {},
): OrderFixture {
  return {
    id: nextId('order'),
    partnerId,
    serviceKey: 'test.synthetic_service',
    status: 'draft',
    amountPaise: 0,
    ...overrides,
  };
}
