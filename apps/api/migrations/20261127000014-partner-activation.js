async function ensureCollection(database, name) {
  if (!(await database.listCollections({ name }).hasNext())) await database.createCollection(name);
}

export async function up(database) {
  await ensureCollection(database, 'email_templates');
  await ensureCollection(database, 'partner_activations');
  await ensureCollection(database, 'partner_seats');
  await database.collection('email_templates').updateOne(
    { key: 'partner_activation_welcome' },
    {
      $setOnInsert: {
        key: 'partner_activation_welcome',
        subject: 'Partner account activated',
        body: '<p>Your partner account is active. Sign in at <a href="{{loginUrl}}">the partner portal</a>.</p>',
        enabled: true,
      },
    },
    { upsert: true },
  );
  await database.collection('email_templates').updateOne(
    { key: 'partner_activation_login' },
    {
      $setOnInsert: {
        key: 'partner_activation_login',
        subject: 'Set your partner password',
        body: '<p>Use Forgot password on <a href="{{loginUrl}}">the partner portal</a> to set your password.</p>',
        enabled: true,
      },
    },
    { upsert: true },
  );
  await database
    .collection('partner_activations')
    .createIndex({ invoiceId: 1 }, { unique: true, name: 'partner_activations_invoice_unique' });
  await database
    .collection('partner_activations')
    .createIndex({ partnerId: 1 }, { unique: true, name: 'partner_activations_partner_unique' });
  await database.collection('partner_seats').createIndex(
    { activationId: 1, quotaSlot: 1 },
    {
      unique: true,
      partialFilterExpression: {
        activationId: { $type: 'objectId' },
        quotaSlot: { $type: 'number' },
      },
      name: 'partner_seats_activation_slot_unique',
    },
  );
}
