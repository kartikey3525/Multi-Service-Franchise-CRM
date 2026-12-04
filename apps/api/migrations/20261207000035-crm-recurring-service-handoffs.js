export async function up(database) {
  for (const collection of ['crm_recurrence_settings', 'crm_recurrence_handoffs', 'reminders']) {
    await database.createCollection(collection).catch((error) => {
      if (error?.codeName !== 'NamespaceExists') throw error;
    });
  }
  await database
    .collection('crm_recurrence_settings')
    .createIndex({ serviceId: 1 }, { unique: true, name: 'crm_recurrence_service_unique' });
  await database
    .collection('crm_recurrence_handoffs')
    .createIndex({ sourceOrderId: 1 }, { unique: true, name: 'crm_recurrence_source_unique' });
  await database
    .collection('crm_recurrence_handoffs')
    .createIndex({ state: 1, nextAttemptAt: 1, _id: 1 }, { name: 'crm_recurrence_pending' });
  const reminders = database.collection('reminders');
  const reminderIndexes = await reminders.indexes();
  if (reminderIndexes.some((item) => item.name === 'reminders_customer_kind_due_unique'))
    await reminders.dropIndex('reminders_customer_kind_due_unique');
  await reminders.createIndex(
    { partnerId: 1, customerId: 1, kind: 1, dueOn: 1, sourceOrderId: 1 },
    { unique: true, name: 'reminders_customer_kind_due_unique' },
  );
  await database.collection('orders').createIndex(
    { recurrenceSourceOrderId: 1 },
    {
      unique: true,
      partialFilterExpression: { recurrenceSourceOrderId: { $type: 'objectId' } },
      name: 'orders_recurrence_source_unique',
    },
  );
  const roles = await database.command({ rolesInfo: 'crmApplication' });
  if (roles.roles?.length)
    await database.command({
      grantPrivilegesToRole: 'crmApplication',
      privileges: ['crm_recurrence_settings', 'crm_recurrence_handoffs'].map((collection) => ({
        resource: { db: database.databaseName, collection },
        actions: ['find', 'insert', 'update', 'createIndex'],
      })),
    });
}

export async function down() {
  throw new Error('Migrations are forward-only');
}
