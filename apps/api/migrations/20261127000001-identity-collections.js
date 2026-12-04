async function ensureCollection(database, name) {
  const exists = await database.listCollections({ name }).hasNext();
  if (!exists) {
    await database.createCollection(name);
  }
}

export async function up(database, client) {
  await ensureCollection(database, 'users');
  await ensureCollection(database, 'roles');
  await database
    .collection('users')
    .createIndex({ email: 1 }, { unique: true, name: 'users_email_unique' });
  await database
    .collection('users')
    .createIndex({ kind: 1, status: 1 }, { name: 'users_kind_status' });
  await database
    .collection('roles')
    .createIndex({ key: 1 }, { unique: true, name: 'roles_key_unique' });
  await database.collection('roles').createIndex({ kind: 1 }, { name: 'roles_kind' });

  const auditDatabase = client.db('franchise_crm_audit');
  await ensureCollection(auditDatabase, 'audit_log');
  await auditDatabase
    .collection('audit_log')
    .createIndex({ actorUserId: 1, createdAt: -1 }, { name: 'audit_actor_created' });
  await auditDatabase
    .collection('audit_log')
    .createIndex({ entity: 1, entityId: 1, createdAt: -1 }, { name: 'audit_entity_created' });
}
