export async function up(database) {
  await database.collection('email_templates').updateOne(
    { key: 'payout_paid' },
    {
      $setOnInsert: {
        subject: 'Payout recorded',
        body: '<p>Your payout has been recorded in the partner portal.</p>',
        enabled: false,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    },
    { upsert: true },
  );
}

export async function down() {
  throw new Error('Migrations are forward-only');
}
