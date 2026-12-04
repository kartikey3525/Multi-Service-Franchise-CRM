export async function up(database) {
  await database
    .collection('reminders')
    .createIndex(
      { partnerId: 1, dueOn: 1, doneAt: 1, notifiedAt: 1 },
      { name: 'reminders_partner_calendar_delivery' },
    );
  await database.createCollection('crm_reminder_notifications').catch((error) => {
    if (error?.codeName !== 'NamespaceExists') throw error;
  });
  await database
    .collection('crm_reminder_notifications')
    .createIndex(
      { userId: 1, reminderId: 1 },
      { unique: true, name: 'crm_reminder_notifications_user_reminder_unique' },
    );
  await database
    .collection('crm_reminder_notifications')
    .createIndex(
      { userId: 1, readAt: 1, createdAt: -1 },
      { name: 'crm_reminder_notifications_inbox' },
    );
  await database.collection('email_templates').updateOne(
    { key: 'crm_customer_reminder' },
    {
      $setOnInsert: {
        key: 'crm_customer_reminder',
        subject: 'Reminder from {{customerName}}’s service partner',
        body: '<p>Hello {{customerName}},</p><p>{{reminder}}</p><p>Due date: {{dueDate}}</p>',
        enabled: true,
      },
    },
    { upsert: true },
  );
}

export async function down() {
  throw new Error('Migrations are forward-only');
}
