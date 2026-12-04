import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import mongoose from 'mongoose';
import { loadConfig } from './config.js';
import {
  CatalogueImportError,
  CatalogueImportService,
  parseCatalogueImport,
} from './modules/catalogue/import.service.js';
import { MongooseCatalogueImportRepository } from './modules/catalogue/import.repository.js';

async function main() {
  const config = loadConfig();
  const args = process.argv.slice(2);
  if (args.some((argument) => argument !== '--apply') || args.length > 1)
    throw new Error('CATALOGUE_IMPORT_USAGE: use no arguments for dry-run or --apply explicitly');
  const mode = args.includes('--apply') ? 'apply' : 'dry-run';
  const directory = process.env.CATALOGUE_DIR ?? path.resolve(process.cwd(), '../../ops/catalogue');
  await mongoose.connect(config.DATABASE_URL);
  try {
    const files = (await readdir(directory))
      .filter((file) => /\.ya?ml$/iu.test(file))
      .sort((left, right) => left.localeCompare(right));
    if (files.length === 0) {
      process.stdout.write(
        JSON.stringify({
          mode,
          files: 0,
          validFiles: 0,
          invalidFiles: 0,
          changes: 0,
          applied: false,
        }) + '\n',
      );
      return;
    }
    const service = new CatalogueImportService(new MongooseCatalogueImportRepository());
    const sources = await Promise.all(
      files.map(async (fileName) => ({
        fileName,
        source: await readFile(path.join(directory, fileName), 'utf8'),
      })),
    );
    const invalid = sources.flatMap(({ fileName, source }) => {
      try {
        parseCatalogueImport(source, fileName);
        return [];
      } catch (error) {
        return [{ fileName, error: error instanceof Error ? error.message : 'CATALOGUE_INVALID' }];
      }
    });
    if (invalid.length) {
      process.stdout.write(
        JSON.stringify({
          mode,
          files: files.length,
          validFiles: files.length - invalid.length,
          invalidFiles: invalid.length,
          changes: 0,
          errors: invalid,
        }) + '\n',
      );
      process.exitCode = 1;
      return;
    }
    try {
      const result = await service.runFiles(sources, { mode });
      process.stdout.write(
        JSON.stringify({
          mode: result.mode,
          files: result.files,
          validFiles: result.files,
          invalidFiles: 0,
          services: result.services,
          changes:
            result.diff.added.length + result.diff.changed.length + result.diff.removed.length,
          releaseHash: result.releaseHash,
          diff: result.diff,
          applied: result.applied,
          status: 'all imported services remain inactive and review-required',
        }) + '\n',
      );
    } catch (error) {
      const detail = error instanceof Error ? error.message : 'CATALOGUE_IMPORT_FAILED';
      const isCatalogueError =
        error instanceof CatalogueImportError || detail === 'CATALOGUE_PLAN_VISIBILITY_INVALID';
      process.stdout.write(
        JSON.stringify({
          mode,
          files: files.length,
          validFiles: files.length,
          invalidFiles: isCatalogueError ? 1 : 0,
          changes: 0,
          errors: [detail],
        }) + '\n',
      );
      process.exitCode = 1;
    }
  } finally {
    await mongoose.disconnect();
  }
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : 'CATALOGUE_IMPORT_FAILED';
  process.stderr.write(`${message}\n`);
  process.exitCode = 1;
});
