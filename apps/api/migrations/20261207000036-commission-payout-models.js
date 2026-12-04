const collections = [
  'commission_rules',
  'commission_entries',
  'payout_requests',
  'payout_batches',
  'payout_items',
];

export async function up(database) {
  for (const name of collections) {
    await database.createCollection(name).catch((error) => {
      if (error?.codeName !== 'NamespaceExists') throw error;
    });
  }

  await database
    .collection('commission_rules')
    .createIndex(
      { active: 1, scope: 1, validFrom: 1, validTo: 1, priority: -1 },
      { name: 'commission_rules_active_scope_validity' },
    );
  await database
    .collection('commission_rules')
    .createIndex(
      { serviceId: 1, categoryId: 1, planId: 1, tier: 1, uplineLevel: 1 },
      { name: 'commission_rules_resolution_candidates' },
    );
  await database
    .collection('commission_entries')
    .createIndex(
      { orderId: 1, partnerId: 1, level: 1 },
      { unique: true, name: 'commission_entries_order_partner_level_unique' },
    );
  await database
    .collection('commission_entries')
    .createIndex(
      { partnerId: 1, status: 1, createdAt: -1 },
      { name: 'commission_entries_partner_status_created' },
    );
  await database
    .collection('payout_requests')
    .createIndex(
      { partnerId: 1, status: 1, createdAt: -1 },
      { name: 'payout_requests_partner_status_created' },
    );
  await database
    .collection('payout_batches')
    .createIndex({ status: 1, createdAt: -1 }, { name: 'payout_batches_status_created' });
  await database
    .collection('payout_items')
    .createIndex({ payoutRequestId: 1 }, { unique: true, name: 'payout_items_request_unique' });
  await database
    .collection('payout_items')
    .createIndex({ batchId: 1, payoutRequestId: 1 }, { name: 'payout_items_batch_request' });

  const roles = await database.command({ rolesInfo: 'crmApplication' });
  if (roles.roles?.length) {
    await database.command({
      grantPrivilegesToRole: 'crmApplication',
      privileges: collections.map((collection) => ({
        resource: { db: database.databaseName, collection },
        actions: ['find', 'insert', 'update', 'createIndex'],
      })),
    });
  }
}

export async function down() {
  throw new Error('Migrations are forward-only');
}
