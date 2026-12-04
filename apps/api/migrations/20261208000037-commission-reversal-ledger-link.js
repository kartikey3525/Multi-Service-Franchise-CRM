export async function up(database) {
  const collection = database.collection('commission_entries');
  await collection.createIndex(
    { reversalLedgerEntryId: 1 },
    {
      unique: true,
      sparse: true,
      name: 'commission_entries_reversal_ledger_unique',
    },
  );
}

export async function down() {
  throw new Error('Migrations are forward-only');
}
