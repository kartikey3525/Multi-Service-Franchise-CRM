export async function up(database) {
  const releases = database.collection('catalogue_releases');
  const existing = await releases.find({}).sort({ createdAt: 1, _id: 1 }).toArray();
  let parentHash = 'ROOT';
  for (const release of existing) {
    await releases.updateOne({ _id: release._id }, { $set: { parentHash } });
    parentHash = release.contentHash;
  }
  await releases.createIndex(
    { parentHash: 1 },
    { unique: true, name: 'catalogue_releases_parent_hash_unique' },
  );
}

export async function down() {
  throw new Error('Migrations are forward-only');
}
