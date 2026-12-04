import { TerritoryModel } from './models.js';

const sampleTerritories = [
  {
    name: 'Synthetic Sample North',
    state: 'XX',
    pinPrefixes: ['000'],
    exclusive: false,
  },
  {
    name: 'Synthetic Sample South',
    state: 'YY',
    pinPrefixes: ['999'],
    exclusive: false,
  },
] as const;

/** Seed disabled territory placeholders. These never represent live coverage. */
export async function seedSampleTerritories(): Promise<void> {
  for (const territory of sampleTerritories) {
    await TerritoryModel.updateOne(
      { name: territory.name, state: territory.state },
      {
        $set: { ...territory, enabled: false, isSynthetic: true },
      },
      { upsert: true },
    ).exec();
  }
}
