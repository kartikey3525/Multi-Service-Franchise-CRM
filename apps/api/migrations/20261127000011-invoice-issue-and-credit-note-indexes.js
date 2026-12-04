export async function up(database) {
  const invoices = database.collection('invoices');
  const invoiceIndexes = await invoices.indexes();
  if (invoiceIndexes.some(({ name }) => name === 'invoices_fy_number_unique'))
    await invoices.dropIndex('invoices_fy_number_unique');
  await invoices.createIndex(
    { financialYear: 1, invoiceNumber: 1 },
    {
      unique: true,
      partialFilterExpression: {
        financialYear: { $type: 'string' },
        invoiceNumber: { $type: 'number' },
      },
      name: 'invoices_fy_number_unique',
    },
  );
  await invoices.createIndex(
    { creditNoteForId: 1 },
    {
      unique: true,
      partialFilterExpression: { creditNoteForId: { $type: 'objectId' } },
      name: 'invoices_credit_note_origin_unique',
    },
  );
}
