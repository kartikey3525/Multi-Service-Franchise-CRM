export async function up(database) {
  await database.collection('payout_requests').createIndex(
    { partnerId: 1, idempotencyKeyHash: 1 },
    {
      unique: true,
      partialFilterExpression: { idempotencyKeyHash: { $type: 'string' } },
      name: 'payout_requests_partner_idempotency_unique',
    },
  );

  const roles = await database.command({ rolesInfo: 'crmApplication' });
  if (roles.roles?.length) {
    await database.command({
      grantPrivilegesToRole: 'crmApplication',
      privileges: [
        {
          resource: { db: database.databaseName, collection: 'partners' },
          actions: ['find', 'update'],
        },
        { resource: { db: database.databaseName, collection: 'partner_users' }, actions: ['find'] },
        { resource: { db: database.databaseName, collection: 'users' }, actions: ['find'] },
        { resource: { db: database.databaseName, collection: 'settings' }, actions: ['find'] },
      ],
    });
  }
}

export async function down() {
  throw new Error('Migrations are forward-only');
}
