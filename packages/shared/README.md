# Shared contracts

Permission keys, partner/application/order/top-up statuses, money primitives, and shared Zod schemas used by web and API. Money values are integer paise. GST rates use basis points; tax rounds to the nearest paisa with exact half paise away from zero. Intra-state GST splits evenly, with an odd paisa assigned to SGST; interstate GST is all IGST. Do not add rupee floating-point arithmetic.
