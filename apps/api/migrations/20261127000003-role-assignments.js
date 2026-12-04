export async function up(database) {
  const exists = await database.listCollections({ name: 'user_roles' }).hasNext();
  if (!exists) await database.createCollection('user_roles');
  await database
    .collection('user_roles')
    .createIndex({ userId: 1, roleId: 1 }, { unique: true, name: 'user_roles_pair_unique' });
  await database.collection('user_roles').createIndex({ roleId: 1 }, { name: 'user_roles_role' });
}
