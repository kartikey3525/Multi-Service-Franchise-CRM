const templates = [
  {
    key: 'wallet_topup_approved',
    subject: 'Wallet request updated',
    body: '<p>Your wallet request has been approved. View your wallet at <a href="{{portalUrl}}">the partner portal</a>.</p>',
  },
  {
    key: 'wallet_topup_rejected',
    subject: 'Wallet request updated',
    body: '<p>Your wallet request was not approved. Review your wallet at <a href="{{portalUrl}}">the partner portal</a>.</p>',
  },
];

export async function up(database) {
  if (!(await database.listCollections({ name: 'email_templates' }).hasNext()))
    await database.createCollection('email_templates');
  for (const template of templates) {
    await database
      .collection('email_templates')
      .updateOne(
        { key: template.key },
        { $setOnInsert: { ...template, enabled: true } },
        { upsert: true },
      );
  }
}

export async function down() {
  throw new Error('Migrations are forward-only');
}
