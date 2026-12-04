# Settings module

Company, tax, invoice, email-template, SLA, thresholds, and calculator disclaimer settings. Unreviewed real-business values remain blank or `needs_review`; settings updates are permissioned and audited. The M3-04 invoice settings reader expects reviewed `invoice_company` and `plan_terms` records with an `approvedAt` timestamp. Neither record is seeded; real invoice issuance remains disabled until OA-01/OA-02 are resolved and approved settings are saved by the settings workflow.
