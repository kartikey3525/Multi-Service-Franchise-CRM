export async function up(database) {
  if (!(await database.listCollections({ name: 'customers' }).hasNext())) {
    await database.createCollection('customers');
  }
  await database.collection('customers').createIndex(
    { partnerId: 1, sourceLeadId: 1 },
    {
      unique: true,
      partialFilterExpression: { sourceLeadId: { $type: 'objectId' } },
      name: 'customers_partner_source_lead_unique',
    },
  );
}

export async function down() {
  throw new Error('Migrations are forward-only');
}
