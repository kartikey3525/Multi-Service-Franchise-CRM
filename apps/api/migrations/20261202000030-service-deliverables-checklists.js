export async function up(database) {
  await database
    .collection('services')
    .updateMany({ deliverables: { $exists: false } }, { $set: { deliverables: [] } });
}

export async function down() {
  throw new Error('Migrations are forward-only');
}
