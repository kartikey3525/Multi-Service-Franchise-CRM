export async function up(database) {
  // Existing catalog rows are unapproved until OA-03 is resolved explicitly.
  await database
    .collection('services')
    .updateMany({}, { $set: { active: false, needsReview: true } });
}

export async function down() {
  throw new Error('Migrations are forward-only');
}
