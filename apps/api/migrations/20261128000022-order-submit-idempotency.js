export async function up(database) {
  await database.collection('orders').createIndex(
    { partnerId: 1, submissionIdempotencyHash: 1 },
    {
      unique: true,
      partialFilterExpression: { submissionIdempotencyHash: { $type: 'string' } },
      name: 'orders_partner_submit_idempotency_unique',
    },
  );
}

export async function down() {
  throw new Error('Migrations are forward-only');
}
