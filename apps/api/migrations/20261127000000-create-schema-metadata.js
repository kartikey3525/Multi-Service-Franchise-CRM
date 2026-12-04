export async function up(db) {
  const collection = await db.createCollection('schema_metadata');
  await collection.createIndex({ key: 1 }, { unique: true, name: 'schema_metadata_key_unique' });
  await collection.insertOne({
    key: 'schema',
    version: 1,
    createdAt: new Date(),
    description: 'Initial CRM schema marker',
  });
}

export async function down(db) {
  const collection = db.collection('schema_metadata');
  await collection.deleteOne({ key: 'schema', version: 1 });
  const remaining = await collection.countDocuments();
  if (remaining === 0) {
    await collection.drop();
  }
}
