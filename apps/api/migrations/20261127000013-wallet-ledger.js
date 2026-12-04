async function ensureCollection(database, name) {
  if (!(await database.listCollections({ name }).hasNext())) await database.createCollection(name);
}

export async function up(database) {
  await ensureCollection(database, 'wallets');
  await ensureCollection(database, 'ledger_entries');
  await database
    .collection('wallets')
    .createIndex({ partnerId: 1 }, { unique: true, name: 'wallets_partner_unique' });
  await database
    .collection('ledger_entries')
    .createIndex(
      { walletId: 1, sequence: 1 },
      { unique: true, name: 'ledger_wallet_sequence_unique' },
    );
  await database
    .collection('ledger_entries')
    .createIndex(
      { walletId: 1, idempotencyKeyHash: 1 },
      { unique: true, name: 'ledger_wallet_idempotency_unique' },
    );
  await database
    .collection('ledger_entries')
    .createIndex({ partnerId: 1, walletId: 1, sequence: -1 }, { name: 'ledger_partner_wallet' });
}
