const definitions = [
  {
    name: 'leads',
    indexes: [
      { key: { partnerId: 1, createdAt: -1, _id: -1 }, name: 'leads_partner_created' },
      { key: { partnerId: 1, stage: 1, createdAt: -1 }, name: 'leads_partner_stage' },
      { key: { partnerId: 1, ownerUserId: 1, stage: 1 }, name: 'leads_partner_owner_stage' },
      {
        key: { partnerId: 1, nextFollowupAt: 1 },
        name: 'leads_partner_followup',
      },
    ],
  },
  {
    name: 'lead_activities',
    indexes: [
      {
        key: { partnerId: 1, leadId: 1, at: -1, _id: -1 },
        name: 'lead_activities_partner_lead_timeline',
      },
    ],
  },
  {
    name: 'reminders',
    indexes: [
      {
        key: { partnerId: 1, customerId: 1, kind: 1, dueOn: 1 },
        unique: true,
        name: 'reminders_customer_kind_due_unique',
      },
      {
        key: { dueOn: 1, _id: 1 },
        name: 'reminders_due_pending',
      },
      { key: { partnerId: 1, dueOn: 1, doneAt: 1 }, name: 'reminders_partner_due' },
    ],
  },
];

export async function up(database) {
  for (const definition of definitions) {
    if (!(await database.listCollections({ name: definition.name }).hasNext())) {
      await database.createCollection(definition.name);
    }
    const collection = database.collection(definition.name);
    for (const { key, ...options } of definition.indexes) {
      await collection.createIndex(key, options);
    }
  }
}

export async function down() {
  throw new Error('Migrations are forward-only');
}
