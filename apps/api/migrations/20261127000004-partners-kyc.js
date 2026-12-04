async function ensureCollection(database, name) {
  const exists = await database.listCollections({ name }).hasNext();
  if (!exists) await database.createCollection(name);
}

export async function up(database) {
  const collections = [
    'applications',
    'partners',
    'partner_users',
    'kyc_documents',
    'territories',
    'partner_seats',
  ];
  for (const name of collections) await ensureCollection(database, name);

  await database
    .collection('applications')
    .createIndex(
      { email: 1, status: 1, createdAt: -1 },
      { name: 'applications_email_status_created' },
    );
  await database
    .collection('applications')
    .createIndex({ status: 1, createdAt: -1 }, { name: 'applications_status_created' });
  await database
    .collection('partners')
    .createIndex({ code: 1 }, { unique: true, name: 'partners_code_unique' });
  await database
    .collection('partners')
    .createIndex({ parentId: 1, status: 1 }, { name: 'partners_parent_status' });
  await database.collection('partners').createIndex({ path: 1 }, { name: 'partners_path' });
  await database
    .collection('partners')
    .createIndex({ territoryId: 1, status: 1 }, { name: 'partners_territory_status' });
  await database
    .collection('partner_users')
    .createIndex({ partnerId: 1, userId: 1 }, { unique: true, name: 'partner_users_pair_unique' });
  await database
    .collection('partner_users')
    .createIndex({ userId: 1 }, { name: 'partner_users_user' });
  await database
    .collection('kyc_documents')
    .createIndex({ ownerType: 1, ownerId: 1, createdAt: -1 }, { name: 'kyc_owner_created' });
  await database
    .collection('kyc_documents')
    .createIndex({ status: 1, expiresAt: 1 }, { name: 'kyc_status_expiry' });
  await database
    .collection('territories')
    .createIndex({ name: 1, state: 1 }, { unique: true, name: 'territories_name_state_unique' });
  await database
    .collection('territories')
    .createIndex(
      { state: 1, enabled: 1, pinPrefixes: 1 },
      { name: 'territories_state_enabled_pin' },
    );
  await database
    .collection('partner_seats')
    .createIndex({ ownerPartnerId: 1, status: 1 }, { name: 'partner_seats_owner_status' });
  await database
    .collection('partner_seats')
    .createIndex({ assignedPartnerId: 1 }, { name: 'partner_seats_assigned' });
}
