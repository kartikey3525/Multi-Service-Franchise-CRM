let currentStatus;
try {
  currentStatus = rs.status();
} catch {
  currentStatus = null;
}

if (currentStatus?.ok !== 1) {
  const result = rs.initiate({
    _id: 'rs0',
    members: [{ _id: 0, host: 'db:27017' }],
  });
  if (result.ok !== 1) {
    throw new Error(`Replica set initialization failed: ${JSON.stringify(result)}`);
  }
}

let isPrimary = false;
for (let attempt = 0; attempt < 30; attempt += 1) {
  try {
    if (db.hello().isWritablePrimary) {
      isPrimary = true;
      break;
    }
  } catch {
    // The node is still becoming primary after replica-set initiation.
  }
  sleep(1_000);
}
if (!isPrimary) {
  throw new Error('MongoDB replica set did not elect a primary');
}

function applyRole(database, role, privileges) {
  const existing = database.getRole(role);
  if (existing) {
    database.updateRole(role, { privileges, roles: [] });
  } else {
    database.createRole({ role, privileges, roles: [] });
  }
}

function applyUser(database, user, password, roles) {
  if (database.getUser(user)) {
    database.updateUser(user, { pwd: password, roles });
  } else {
    database.createUser({ user, pwd: password, roles });
  }
}

const crmDb = db.getSiblingDB('franchise_crm');
applyRole(crmDb, 'crmApplication', [
  {
    resource: { db: 'franchise_crm', collection: 'users' },
    actions: ['find', 'insert', 'update', 'remove', 'createIndex'],
  },
  {
    resource: { db: 'franchise_crm', collection: 'roles' },
    actions: ['find', 'insert', 'update', 'remove', 'createIndex'],
  },
  {
    resource: { db: 'franchise_crm', collection: 'user_roles' },
    actions: ['find', 'insert', 'update', 'remove', 'createIndex'],
  },
  {
    resource: { db: 'franchise_crm', collection: 'email_templates' },
    actions: ['find', 'insert', 'update', 'remove', 'createIndex'],
  },
  {
    resource: { db: 'franchise_crm', collection: 'email_outbox' },
    actions: ['find', 'insert', 'update', 'remove', 'createIndex'],
  },
  {
    resource: { db: 'franchise_crm', collection: 'tickets' },
    actions: ['find', 'insert', 'update'],
  },
  {
    resource: { db: 'franchise_crm', collection: 'ticket_messages' },
    actions: ['find', 'insert'],
  },
  ...['support_notifications', 'crm_reminder_notifications'].map((collection) => ({
    resource: { db: 'franchise_crm', collection },
    actions: ['find', 'insert', 'update'],
  })),
  {
    resource: { db: 'franchise_crm', collection: 'order_notifications' },
    actions: ['find', 'insert', 'update', 'createIndex'],
  },
  {
    resource: { db: 'franchise_crm', collection: 'password_reset_tokens' },
    actions: ['find', 'insert', 'update', 'remove', 'createIndex'],
  },
  ...['applications', 'territories', 'kyc_documents', 'application_email_tokens'].map(
    (collection) => ({
      resource: { db: 'franchise_crm', collection },
      actions: ['find', 'insert', 'update', 'remove', 'createIndex'],
    }),
  ),
  ...['partners', 'partner_users', 'partner_seats'].map((collection) => ({
    resource: { db: 'franchise_crm', collection },
    actions: ['find', 'insert', 'update', 'remove', 'createIndex'],
  })),
  ...[
    'service_categories',
    'services',
    'service_documents',
    'customers',
    'customer_imports',
    'orders',
  ].map((collection) => ({
    resource: { db: 'franchise_crm', collection },
    actions: ['find', 'insert', 'update', 'createIndex'],
  })),
  ...['crm_recurrence_settings', 'crm_recurrence_handoffs'].map((collection) => ({
    resource: { db: 'franchise_crm', collection },
    actions: ['find', 'insert', 'update', 'createIndex'],
  })),
  {
    resource: { db: 'franchise_crm', collection: 'customer_status_links' },
    actions: ['find', 'insert', 'update', 'createIndex'],
  },
  {
    resource: { db: 'franchise_crm', collection: 'service_forms' },
    actions: ['find', 'insert', 'createIndex'],
  },
  {
    resource: { db: 'franchise_crm', collection: 'order_events' },
    actions: ['find', 'insert', 'createIndex'],
  },
  {
    resource: { db: 'franchise_crm', collection: 'partner_activations' },
    actions: ['find', 'insert', 'createIndex'],
  },
  {
    resource: { db: 'franchise_crm', collection: 'plans' },
    actions: ['find', 'insert', 'update', 'createIndex'],
  },
  {
    resource: { db: 'franchise_crm', collection: 'invoices' },
    actions: ['find', 'insert', 'update', 'createIndex'],
  },
  {
    resource: { db: 'franchise_crm', collection: 'invoice_lines' },
    actions: ['find', 'insert', 'update', 'createIndex'],
  },
  {
    resource: { db: 'franchise_crm', collection: 'settings' },
    actions: ['find'],
  },
  {
    resource: { db: 'franchise_crm', collection: 'payments' },
    actions: ['find', 'insert', 'createIndex'],
  },
  {
    resource: { db: 'franchise_crm', collection: 'payment_proofs' },
    actions: ['find', 'insert', 'update', 'createIndex'],
  },
  {
    resource: { db: 'franchise_crm', collection: 'invoice_sequences' },
    actions: ['find', 'insert', 'update', 'createIndex'],
  },
  {
    resource: { db: 'franchise_crm', collection: 'wallets' },
    actions: ['find', 'insert', 'update', 'createIndex'],
  },
  {
    resource: { db: 'franchise_crm', collection: 'ledger_entries' },
    actions: ['find', 'insert', 'createIndex'],
  },
  {
    resource: { db: 'franchise_crm', collection: 'wallet_reconciliation_alerts' },
    actions: ['find', 'insert', 'update', 'createIndex'],
  },
  {
    resource: { db: 'franchise_crm', collection: 'topup_requests' },
    actions: ['find', 'insert', 'update', 'createIndex'],
  },
]);
applyUser(crmDb, process.env.MONGO_APP_USERNAME, process.env.MONGO_APP_PASSWORD, [
  { role: 'crmApplication', db: 'franchise_crm' },
]);

const auditDb = db.getSiblingDB('franchise_crm_audit');
applyRole(auditDb, 'auditAppender', [
  {
    resource: { db: 'franchise_crm_audit', collection: 'audit_log' },
    actions: ['find', 'insert'],
  },
]);
applyUser(auditDb, process.env.MONGO_AUDIT_USERNAME, process.env.MONGO_AUDIT_PASSWORD, [
  { role: 'auditAppender', db: 'franchise_crm_audit' },
]);
