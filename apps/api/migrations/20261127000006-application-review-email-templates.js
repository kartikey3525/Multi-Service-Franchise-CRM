const templates = [
  {
    key: 'application_approved',
    subject: 'Your partner application was approved',
    body: '<p>Hello {{applicantName}},</p><p>Your application ({{applicationReference}}) has been approved. Further onboarding details will follow.</p>',
  },
  {
    key: 'application_rejected',
    subject: 'Update on your partner application',
    body: '<p>Hello {{applicantName}},</p><p>We cannot proceed with application {{applicationReference}}.</p><p>{{reason}}</p>',
  },
  {
    key: 'application_request_info',
    subject: 'More information is needed for your application',
    body: '<p>Hello {{applicantName}},</p><p>Please provide more information for application {{applicationReference}}.</p><p>{{reason}}</p>',
  },
];

export async function up(database) {
  for (const { key, subject, body } of templates) {
    await database.collection('email_templates').updateOne(
      { key },
      {
        $setOnInsert: {
          subject,
          body,
          enabled: true,
          createdAt: new Date(),
          updatedAt: new Date(),
        },
      },
      { upsert: true },
    );
  }
}
