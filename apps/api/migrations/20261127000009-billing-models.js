export async function up(database) {
  await database
    .collection('plans')
    .createIndex({ key: 1 }, { unique: true, name: 'plans_key_unique' });
  await database
    .collection('plans')
    .createIndex({ active: 1, needsReview: 1, tier: 1 }, { name: 'plans_active_review_tier' });
  const invoiceIndexes = await database.collection('invoices').indexes();
  if (!invoiceIndexes.some(({ name }) => name === 'invoices_fy_number_unique'))
    await database
      .collection('invoices')
      .createIndex(
        { financialYear: 1, invoiceNumber: 1 },
        { unique: true, name: 'invoices_fy_number_unique' },
      );
  await database
    .collection('invoices')
    .createIndex({ partnerId: 1, createdAt: -1 }, { name: 'invoices_partner_created' });
  await database
    .collection('invoices')
    .createIndex({ status: 1, createdAt: -1 }, { name: 'invoices_status_created' });
  await database
    .collection('invoice_lines')
    .createIndex({ invoiceId: 1, _id: 1 }, { name: 'invoice_lines_invoice' });
  await database
    .collection('payments')
    .createIndex(
      { reference: 1, method: 1 },
      { unique: true, name: 'payments_reference_method_unique' },
    );
  await database
    .collection('payments')
    .createIndex({ invoiceId: 1, paidAt: -1 }, { name: 'payments_invoice_paid' });
  await database
    .collection('invoice_sequences')
    .createIndex({ financialYear: 1 }, { unique: true, name: 'invoice_sequences_fy_unique' });
}
