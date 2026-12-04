export async function up(database) {
  const exists = await database.listCollections({ name: 'application_email_tokens' }).hasNext();
  if (!exists) await database.createCollection('application_email_tokens');
  await database
    .collection('application_email_tokens')
    .createIndex({ tokenHash: 1 }, { unique: true, name: 'application_email_token_unique' });
  await database
    .collection('application_email_tokens')
    .createIndex(
      { expiresAt: 1 },
      { expireAfterSeconds: 0, name: 'application_email_token_expiry' },
    );
  await database
    .collection('application_email_tokens')
    .createIndex({ applicationId: 1 }, { name: 'application_email_token_application' });
  await database.collection('email_templates').updateOne(
    { key: 'application_email_verification' },
    {
      $setOnInsert: {
        subject: 'Verify your partner application email',
        body: '<p>Confirm your email address to continue your application:</p><p><a href="{{verifyLink}}">Verify email</a></p><p>This link expires in 24 hours. If you did not submit an application, ignore this email.</p>',
        enabled: true,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    },
    { upsert: true },
  );
}
