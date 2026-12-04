const url =
  process.env.MIGRATION_DATABASE_URL ??
  process.env.DATABASE_URL ??
  'mongodb://localhost:27017/franchise_crm?replicaSet=rs0';
const databaseName =
  decodeURIComponent(new URL(url).pathname.replace(/^\/+/, '')) || 'franchise_crm';

export default {
  mongodb: { url, databaseName },
  migrationsDir: 'migrations',
  changelogCollectionName: 'changelog',
  migrationFileExtension: '.js',
  useFileHash: false,
};
