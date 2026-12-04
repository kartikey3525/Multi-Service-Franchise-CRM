export async function up(database) {
  await database.collection('invoices').createIndex(
    { orderId: 1 },
    {
      unique: true,
      partialFilterExpression: { kind: 'order', orderId: { $type: 'objectId' } },
      name: 'invoices_order_unique',
    },
  );
}

export async function down() {
  throw new Error('Migrations are forward-only');
}
