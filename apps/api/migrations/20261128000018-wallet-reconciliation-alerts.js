async function ensureCollection(database, name) {
  if (!(await database.listCollections({ name }).hasNext())) await database.createCollection(name);
}

export async function up(database) {
  await ensureCollection(database, 'wallet_reconciliation_alerts');
  await database
    .collection('wallet_reconciliation_alerts')
    .createIndex({ walletId: 1 }, { unique: true, name: 'wallet_reconciliation_wallet_unique' });
  await database
    .collection('wallet_reconciliation_alerts')
    .createIndex({ status: 1, detectedAt: -1 }, { name: 'wallet_reconciliation_open_queue' });
}

export async function down() {
  throw new Error('Migrations are forward-only');
}
