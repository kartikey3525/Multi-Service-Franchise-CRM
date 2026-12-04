# Catalogue configuration

Place one owner-reviewed YAML file per service category here. Each file must satisfy the schema enforced by `apps/api/src/modules/catalogue/import.schema.ts`; it contains a category and its service entries, shared form schema, and document checklist.

Do not add synthetic placeholders as operational catalogue data. OA-03 remains open, so price, GST treatment, eligibility, required documents, turnaround, deliverables, cancellation/refund terms, and sale terms must come from the owner. Until complete approved files are supplied, `make catalogue` reports an empty-directory no-op. Imported services remain inactive, review-required, and invisible to plans; import does not publish forms or enable orders.
