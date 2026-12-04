async function ensureCollection(database, name) {
  if (!(await database.listCollections({ name }).hasNext())) await database.createCollection(name);
}

export async function up(database) {
  await ensureCollection(database, 'customer_status_links');
  await database
    .collection('customer_status_links')
    .createIndex({ orderId: 1 }, { unique: true, name: 'customer_status_link_order_unique' });
  await database
    .collection('customer_status_links')
    .createIndex(
      { tokenHash: 1 },
      { unique: true, name: 'customer_status_link_token_hash_unique' },
    );
  await database
    .collection('customer_status_links')
    .createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0, name: 'customer_status_link_expiry' });
  await database
    .collection('customer_status_links')
    .createIndex({ partnerId: 1, createdAt: -1 }, { name: 'customer_status_link_partner_created' });
}

export async function down() {
  throw new Error('Migrations are forward-only');
}
