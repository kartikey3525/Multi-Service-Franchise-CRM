export async function up(database) {
  if (!(await database.listCollections({ name: 'ledger_entries' }).hasNext())) {
    throw new Error('wallet-ledger migration must run before wallet-holds');
  }
  await database
    .collection('ledger_entries')
    .updateMany({ heldDeltaPaise: { $exists: false } }, { $set: { heldDeltaPaise: 0 } });
  await database
    .collection('ledger_entries')
    .createIndex(
      { walletId: 1, referenceType: 1, referenceId: 1, sequence: 1 },
      { name: 'ledger_wallet_reference_sequence' },
    );
}

export async function down() {
  throw new Error('Migrations are forward-only');
}
