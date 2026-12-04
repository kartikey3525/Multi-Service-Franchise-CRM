async function ensureCollection(database) {
  if (!(await database.listCollections({ name: 'topup_requests' }).hasNext()))
    await database.createCollection('topup_requests');
}

export async function up(database) {
  await ensureCollection(database);
  await database
    .collection('topup_requests')
    .createIndex({ reference: 1 }, { unique: true, name: 'topup_reference_unique' });
  await database
    .collection('topup_requests')
    .createIndex({ partnerId: 1, createdAt: -1 }, { name: 'topup_partner_created' });
  await database
    .collection('topup_requests')
    .createIndex({ status: 1, proofStatus: 1, createdAt: 1 }, { name: 'topup_review_queue' });
}

export async function down() {
  throw new Error('Migrations are forward-only');
}
