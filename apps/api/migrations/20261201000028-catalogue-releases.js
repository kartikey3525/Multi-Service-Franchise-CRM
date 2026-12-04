export async function up(database) {
  if (!(await database.listCollections({ name: 'catalogue_releases' }).hasNext()))
    await database.createCollection('catalogue_releases');

  const roles = await database.command({ rolesInfo: 'crmApplication' });
  if (roles.roles?.length) {
    await database.command({
      grantPrivilegesToRole: 'crmApplication',
      privileges: [
        {
          resource: { db: database.databaseName, collection: 'catalogue_releases' },
          actions: ['find', 'insert'],
        },
      ],
    });
  }

  await database
    .collection('catalogue_releases')
    .createIndex(
      { contentHash: 1 },
      { unique: true, name: 'catalogue_releases_content_hash_unique' },
    );
  await database
    .collection('catalogue_releases')
    .createIndex({ createdAt: -1 }, { name: 'catalogue_releases_created' });
}

export async function down() {
  throw new Error('Migrations are forward-only');
}
