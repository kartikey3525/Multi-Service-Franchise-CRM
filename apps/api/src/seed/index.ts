import mongoose from 'mongoose';
import { seedRoles } from '../modules/identity/role.repository.js';
import { seedSampleTerritories } from '../modules/partners/territory.repository.js';
import { seedPlaceholderPlans } from '../modules/billing/plans.repository.js';

type Seeder = () => Promise<void>;

// Seed only synthetic reference records; no live coverage or business values.
const seeders: readonly Seeder[] = [seedRoles, seedSampleTerritories, seedPlaceholderPlans];

async function runSeeders(): Promise<void> {
  const databaseUrl =
    process.env.DATABASE_URL ?? 'mongodb://localhost:27017/franchise_crm?replicaSet=rs0';
  await mongoose.connect(databaseUrl);

  try {
    for (const seed of seeders) {
      await seed();
    }
    console.info(JSON.stringify({ event: 'seed_completed', seedersRun: seeders.length }));
  } finally {
    await mongoose.disconnect();
  }
}

runSeeders().catch((error: unknown) => {
  console.error(
    JSON.stringify({
      event: 'seed_failed',
      error: error instanceof Error ? error.name : 'UnknownError',
    }),
  );
  process.exitCode = 1;
});
