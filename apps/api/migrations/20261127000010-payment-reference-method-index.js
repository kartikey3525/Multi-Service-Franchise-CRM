export async function up(database) {
  const payments = database.collection('payments');
  const indexes = await payments.indexes();
  if (indexes.some(({ name }) => name === 'payments_reference_unique')) {
    await payments.dropIndex('payments_reference_unique');
  }
  await payments.createIndex(
    { reference: 1, method: 1 },
    { unique: true, name: 'payments_reference_method_unique' },
  );
}
