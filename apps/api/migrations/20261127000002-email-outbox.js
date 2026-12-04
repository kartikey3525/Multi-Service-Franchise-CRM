export async function up(database) {
  const collections = new Set(
    (await database.listCollections({}, { nameOnly: true }).toArray()).map((item) => item.name),
  );
  for (const name of ['email_templates', 'email_outbox', 'password_reset_tokens']) {
    if (!collections.has(name)) await database.createCollection(name);
  }
  await database
    .collection('email_templates')
    .createIndex({ key: 1 }, { unique: true, name: 'email_templates_key_unique' });
  await database
    .collection('email_outbox')
    .createIndex({ status: 1, nextAttemptAt: 1, createdAt: 1 }, { name: 'email_outbox_due' });
  await database
    .collection('email_outbox')
    .createIndex({ status: 1, lockedAt: 1 }, { name: 'email_outbox_stale_lock' });
  await database
    .collection('password_reset_tokens')
    .createIndex({ tokenHash: 1 }, { unique: true, name: 'password_reset_token_unique' });
  await database
    .collection('password_reset_tokens')
    .createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0, name: 'password_reset_expiry' });
  await database.collection('email_templates').updateOne(
    { key: 'password_reset' },
    {
      $setOnInsert: {
        subject: 'Reset your Franchise CRM password',
        body: '<p>Use this link to reset your password:</p><p><a href="{{resetLink}}">Reset password</a></p><p>This link expires in 30 minutes. If you did not request it, ignore this email.</p>',
        enabled: true,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    },
    { upsert: true },
  );
}
