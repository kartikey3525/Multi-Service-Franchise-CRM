export async function up(db) {
  await db.collection('tickets').createIndex({ partnerId: 1, createdAt: -1 });
  await db.collection('tickets').createIndex({ status: 1, slaDueAt: 1, _id: 1 });
  await db.collection('tickets').createIndex({ number: 1 }, { unique: true });
  await db.collection('ticket_messages').createIndex({ ticketId: 1, createdAt: 1, _id: 1 });
  await db.collection('support_notifications').createIndex({ userId: 1, createdAt: -1 });
  const roles = await db.command({ rolesInfo: 'crmApplication' });
  if (roles.roles?.length)
    await db.command({
      grantPrivilegesToRole: 'crmApplication',
      privileges: ['tickets', 'ticket_messages', 'support_notifications'].map((collection) => ({
        resource: { db: db.databaseName, collection },
        actions: collection === 'tickets' ? ['find', 'insert', 'update'] : ['find', 'insert'],
      })),
    });
  await db.collection('email_templates').updateOne(
    { key: 'support_ticket_update' },
    {
      $setOnInsert: {
        subject: 'Support ticket update',
        body: '<p>Open your portal to view the update.</p>',
        enabled: false,
      },
    },
    { upsert: true },
  );
}

export async function down() {
  throw new Error('Migrations are forward-only');
}
