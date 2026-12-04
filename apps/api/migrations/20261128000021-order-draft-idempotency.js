export async function up(database) {
  await database.collection('orders').createIndex(
    { partnerId: 1, clientDraftKey: 1 },
    {
      unique: true,
      partialFilterExpression: { clientDraftKey: { $type: 'string' } },
      name: 'orders_partner_draft_key_unique',
    },
  );
}

export async function down() {
  throw new Error('Migrations are forward-only');
}
