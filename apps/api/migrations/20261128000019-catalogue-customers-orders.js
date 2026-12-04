async function ensureCollection(database, name) {
  if (!(await database.listCollections({ name }).hasNext())) await database.createCollection(name);
}

export async function up(database) {
  for (const collection of [
    'service_categories',
    'services',
    'service_forms',
    'service_documents',
    'customers',
    'orders',
    'order_events',
  ])
    await ensureCollection(database, collection);

  await database
    .collection('service_categories')
    .createIndex({ key: 1 }, { unique: true, name: 'service_categories_key_unique' });
  await database
    .collection('service_categories')
    .createIndex({ active: 1, sortOrder: 1 }, { name: 'service_categories_active_order' });
  await database
    .collection('services')
    .createIndex({ key: 1 }, { unique: true, name: 'services_key_unique' });
  await database
    .collection('services')
    .createIndex({ categoryId: 1, active: 1 }, { name: 'services_category_active' });
  await database
    .collection('services')
    .createIndex({ allowedPlanIds: 1, active: 1 }, { name: 'services_plan_active' });
  await database
    .collection('service_forms')
    .createIndex(
      { serviceId: 1, version: 1 },
      { unique: true, name: 'service_forms_service_version_unique' },
    );
  await database
    .collection('service_forms')
    .createIndex(
      { serviceId: 1, published: 1, version: -1 },
      { name: 'service_forms_published_version' },
    );
  await database
    .collection('service_documents')
    .createIndex(
      { serviceId: 1, docType: 1 },
      { unique: true, name: 'service_documents_type_unique' },
    );
  await database
    .collection('customers')
    .createIndex({ partnerId: 1, createdAt: -1 }, { name: 'customers_partner_created' });
  await database
    .collection('customers')
    .createIndex({ partnerId: 1, mobile: 1 }, { name: 'customers_partner_mobile' });
  await database
    .collection('customers')
    .createIndex({ partnerId: 1, gstin: 1 }, { name: 'customers_partner_gstin' });
  await database
    .collection('orders')
    .createIndex({ number: 1 }, { unique: true, name: 'orders_number_unique' });
  await database
    .collection('orders')
    .createIndex({ partnerId: 1, createdAt: -1 }, { name: 'orders_partner_created' });
  await database
    .collection('orders')
    .createIndex(
      { partnerId: 1, status: 1, createdAt: -1 },
      { name: 'orders_partner_status_created' },
    );
  await database
    .collection('orders')
    .createIndex({ status: 1, createdAt: -1 }, { name: 'orders_status_created' });
  await database
    .collection('orders')
    .createIndex(
      { assignedTo: 1, status: 1, createdAt: -1 },
      { name: 'orders_assignee_status_created' },
    );
  await database
    .collection('orders')
    .createIndex({ customerId: 1, createdAt: -1 }, { name: 'orders_customer_created' });
  await database
    .collection('order_events')
    .createIndex({ orderId: 1, createdAt: 1, _id: 1 }, { name: 'order_events_order_timeline' });
  await database
    .collection('order_events')
    .createIndex({ partnerId: 1, createdAt: -1 }, { name: 'order_events_partner_created' });
}

export async function down() {
  throw new Error('Migrations are forward-only');
}
