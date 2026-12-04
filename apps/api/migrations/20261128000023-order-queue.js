export async function up(database) {
  await database
    .collection('orders')
    .createIndex({ status: 1, slaDueAt: 1, createdAt: -1 }, { name: 'orders_queue_sla' });
  await database
    .collection('orders')
    .createIndex(
      { status: 1, 'queries.answeredAt': 1, createdAt: -1 },
      { name: 'orders_queue_open_query' },
    );
  await database
    .collection('settings')
    .createIndex({ key: 1 }, { unique: true, name: 'settings_key_unique' });
}

export async function down() {
  throw new Error('Migrations are forward-only');
}
