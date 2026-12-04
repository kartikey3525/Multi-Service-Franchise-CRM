const events = [
  'submitted',
  'assigned',
  'start',
  'query_raised',
  'query_answered',
  'complete',
  'reject',
  'cancel',
  'refunded',
];

export async function up(database) {
  const roleInfo = await database.command({ rolesInfo: 'crmApplication' });
  if (roleInfo.roles?.length) {
    await database.command({
      grantPrivilegesToRole: 'crmApplication',
      privileges: [
        {
          resource: { db: database.databaseName, collection: 'order_notifications' },
          actions: ['find', 'insert', 'update', 'createIndex'],
        },
      ],
    });
  }
  if (!(await database.listCollections({ name: 'order_notifications' }).hasNext())) {
    await database.createCollection('order_notifications');
  }
  await database
    .collection('order_notifications')
    .createIndex(
      { userId: 1, eventId: 1 },
      { unique: true, name: 'order_notifications_user_event_unique' },
    );
  await database
    .collection('order_notifications')
    .createIndex({ userId: 1, readAt: 1, createdAt: -1 }, { name: 'order_notifications_inbox' });
  const labels = {
    submitted: ['Order submitted', 'Order {{orderNumber}} was submitted.'],
    assigned: ['Order assigned', 'Order {{orderNumber}} was assigned.'],
    start: ['Work started', 'Work on order {{orderNumber}} has started.'],
    query_raised: [
      'Information requested',
      'More information is needed for order {{orderNumber}}.',
    ],
    query_answered: [
      'Information received',
      'The information request for order {{orderNumber}} was answered.',
    ],
    complete: ['Order completed', 'Order {{orderNumber}} is complete.'],
    reject: ['Order rejected', 'Order {{orderNumber}} was rejected.'],
    cancel: ['Order cancelled', 'Order {{orderNumber}} was cancelled.'],
    refunded: ['Refund recorded', 'The refund for order {{orderNumber}} was recorded.'],
  };
  for (const event of events) {
    const [inAppTitle, inAppBody] = labels[event];
    await database.collection('email_templates').updateOne(
      { key: `order_${event}` },
      {
        $setOnInsert: {
          subject: `Order update: {{orderNumber}}`,
          body: `<p>Order {{orderNumber}} is now {{status}}.</p>`,
          inAppTitle,
          inAppBody,
          enabled: false,
          createdAt: new Date(),
          updatedAt: new Date(),
        },
      },
      { upsert: true },
    );
  }
}

export async function down() {
  throw new Error('Migrations are forward-only');
}
