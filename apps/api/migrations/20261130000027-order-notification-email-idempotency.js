export async function up(database) {
  await database.collection('email_outbox').createIndex(
    { dedupeKey: 1 },
    {
      unique: true,
      partialFilterExpression: { dedupeKey: { $type: 'string' } },
      name: 'email_outbox_dedupe_unique',
    },
  );
}

export async function down() {
  throw new Error('Migrations are forward-only');
}
