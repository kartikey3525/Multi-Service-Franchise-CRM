const reminderTemplate = {
  key: 'partner_kyc_expiry',
  subject: 'A partner document is nearing expiry',
  body: '<p>Partner document {{documentReference}} expires on {{expiryDate}}. Sign in to the partner portal to review it.</p>',
};

export async function up(database) {
  await database
    .collection('kyc_documents')
    .createIndex(
      { ownerType: 1, status: 1, expiresAt: 1, expiryReminderQueuedAt: 1 },
      { name: 'kyc_expiry_reminder_due' },
    );
  await database.collection('email_templates').updateOne(
    { key: reminderTemplate.key },
    {
      $setOnInsert: {
        subject: reminderTemplate.subject,
        body: reminderTemplate.body,
        enabled: true,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    },
    { upsert: true },
  );
}
