const invitationTemplate = {
  key: 'partner_invitation',
  subject: 'You are invited to join the partner network',
  body: '<p>You have been invited to apply as a {{tier}} partner.</p><p><a href="{{inviteLink}}">Continue your application</a>. This link expires in seven days.</p>',
};

export async function up(database) {
  await database.collection('applications').createIndex(
    { partnerSeatId: 1 },
    {
      unique: true,
      partialFilterExpression: { partnerSeatId: { $type: 'objectId' } },
      name: 'applications_partner_seat_unique',
    },
  );
  await database
    .collection('partners')
    .updateMany({ seatsReserved: { $exists: false } }, { $set: { seatsReserved: 0 } });
  await database.collection('partner_seats').createIndex(
    { ownerPartnerId: 1, idempotencyKeyHash: 1 },
    {
      unique: true,
      partialFilterExpression: { idempotencyKeyHash: { $type: 'string' } },
      name: 'partner_seats_idempotency_unique',
    },
  );
  await database.collection('partner_seats').createIndex(
    { inviteTokenHash: 1 },
    {
      unique: true,
      partialFilterExpression: { inviteTokenHash: { $type: 'string' } },
      name: 'partner_seats_invite_token_unique',
    },
  );
  await database.collection('email_templates').updateOne(
    { key: invitationTemplate.key },
    {
      $setOnInsert: {
        subject: invitationTemplate.subject,
        body: invitationTemplate.body,
        enabled: true,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    },
    { upsert: true },
  );
}
