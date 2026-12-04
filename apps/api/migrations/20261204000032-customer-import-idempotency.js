export async function up(database) {
  if (!(await database.listCollections({ name: 'customer_imports' }).hasNext())) {
    await database.createCollection('customer_imports');
  }
  await database
    .collection('customer_imports')
    .createIndex(
      { partnerId: 1, csvHash: 1 },
      { unique: true, name: 'customer_import_partner_hash_unique' },
    );
}

export async function down() {
  throw new Error('Migrations are forward-only');
}
