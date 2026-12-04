export async function up(db) {
  await db.collection('support_notifications').createIndex({ userId: 1, readAt: 1, createdAt: -1 });
  await db
    .collection('crm_reminder_notifications')
    .createIndex({ userId: 1, partnerId: 1, readAt: 1 });
  const roles = await db.command({ rolesInfo: 'crmApplication' });
  if (roles.roles?.length)
    await db.command({
      grantPrivilegesToRole: 'crmApplication',
      privileges: [
        {
          resource: { db: db.databaseName, collection: 'support_notifications' },
          actions: ['update'],
        },
        {
          resource: { db: db.databaseName, collection: 'crm_reminder_notifications' },
          actions: ['find', 'insert', 'update'],
        },
      ],
    });
}
export async function down() {
  throw new Error('Migrations are forward-only');
}
