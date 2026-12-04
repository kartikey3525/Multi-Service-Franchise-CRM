export async function up(database) {
  await database.collection('payments').createIndex(
    { recordedBy: 1, idempotencyKeyHash: 1 },
    {
      unique: true,
      partialFilterExpression: { idempotencyKeyHash: { $type: 'string' } },
      name: 'payments_actor_idempotency_unique',
    },
  );
  await database
    .collection('payment_proofs')
    .createIndex({ fileKey: 1 }, { unique: true, name: 'payment_proofs_file_unique' });
  await database.collection('payment_proofs').createIndex(
    { invoiceId: 1, uploadedBy: 1, createdAt: -1 },
    {
      name: 'payment_proofs_invoice_actor',
    },
  );
}
