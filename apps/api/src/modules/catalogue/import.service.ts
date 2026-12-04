import { createHash } from 'node:crypto';
import { parseDocument } from 'yaml';
import { catalogueImportSchema, type CatalogueImport } from './import.schema.js';

export type CatalogueImportMode = 'dry-run' | 'apply';
export type CatalogueImportSource = Readonly<{ fileName: string; source: string }>;
export type CatalogueImportDiff = Readonly<{
  baseHash: string | null;
  added: string[];
  changed: string[];
  removed: string[];
}>;
export type CatalogueReleaseApplyResult = Readonly<{
  id: string;
  applied: boolean;
  noOp: boolean;
}>;

export class CatalogueImportError extends Error {
  constructor(
    readonly code: string,
    readonly fileName: string,
    readonly line: number | null,
    readonly field?: string,
    detail?: string,
  ) {
    super(
      [code, fileName, line === null ? null : `line ${line}`, field, detail]
        .filter(Boolean)
        .join(': '),
    );
    this.name = 'CatalogueImportError';
  }
}

function lineAt(source: string, offset: number | undefined): number | null {
  if (offset === undefined || offset < 0) return null;
  let line = 1;
  for (let index = 0; index < offset && index < source.length; index += 1)
    if (source.charCodeAt(index) === 10) line += 1;
  return line;
}

function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object') {
    const row = value as Record<string, unknown>;
    return `{${Object.keys(row)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${canonical(row[key])}`)
      .join(',')}}`;
  }
  return JSON.stringify(value);
}

export function parseCatalogueImport(source: string, fileName = '<input>'): CatalogueImport {
  const document = parseDocument(source, { uniqueKeys: true, prettyErrors: false });
  const yamlError = document.errors[0];
  if (yamlError) {
    throw new CatalogueImportError(
      'CATALOGUE_YAML_INVALID',
      fileName,
      yamlError.linePos?.[0]?.line ?? null,
      undefined,
      yamlError.code,
    );
  }
  const parsed = catalogueImportSchema.safeParse(document.toJS());
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const node = issue ? document.getIn(issue.path, true) : undefined;
    const offset =
      node && typeof node === 'object' && 'range' in node
        ? (node as { range?: number[] }).range?.[0]
        : undefined;
    throw new CatalogueImportError(
      'CATALOGUE_SCHEMA_INVALID',
      fileName,
      lineAt(source, offset),
      issue?.path.join('.') || undefined,
      issue?.message,
    );
  }
  return parsed.data;
}

export type CatalogueImportRepository = Readonly<{
  previewRelease(documents: readonly CatalogueImport[]): Promise<CatalogueImportDiff>;
  applyRelease(
    input: Readonly<{
      documents: readonly CatalogueImport[];
      releaseHash: string;
      diff: CatalogueImportDiff;
    }>,
  ): Promise<CatalogueReleaseApplyResult>;
}>;

export class CatalogueImportService {
  constructor(private readonly repository: CatalogueImportRepository) {}

  async importFile(source: string) {
    return this.runFiles([{ fileName: '<input>', source }], { mode: 'apply' });
  }

  async importFiles(sources: readonly string[]) {
    return this.runFiles(
      sources.map((source, index) => ({ fileName: `${index + 1}.yaml`, source })),
      {
        mode: 'apply',
      },
    );
  }

  async runFiles(
    sources: readonly CatalogueImportSource[],
    options: Readonly<{
      mode?: CatalogueImportMode;
      expectedReleaseHash?: string;
      expectedBaseHash?: string | null;
    }> = {},
  ) {
    const mode = options.mode ?? 'dry-run';
    const parsedFiles = sources.map(({ fileName, source }) => ({
      fileName,
      document: parseCatalogueImport(source, fileName),
    }));
    const documents = parsedFiles.map(({ document }) => document);
    const categoryKeys = new Set<string>();
    const serviceKeys = new Set<string>();
    for (const { fileName, document } of parsedFiles) {
      if (categoryKeys.has(document.category.key))
        throw new CatalogueImportError(
          'CATALOGUE_DUPLICATE_CATEGORY',
          fileName,
          null,
          'category.key',
          document.category.key,
        );
      categoryKeys.add(document.category.key);
      for (const service of document.services) {
        if (serviceKeys.has(service.key))
          throw new CatalogueImportError(
            'CATALOGUE_DUPLICATE_SERVICE',
            fileName,
            null,
            'services.key',
            service.key,
          );
        serviceKeys.add(service.key);
      }
    }

    const normalized = documents
      .map((document) => canonical(document))
      .sort((left, right) => left.localeCompare(right))
      .join('\n');
    const releaseHash = createHash('sha256').update(normalized).digest('hex');
    if (options.expectedReleaseHash && options.expectedReleaseHash !== releaseHash)
      throw new Error('CATALOGUE_PREVIEW_MISMATCH');
    const diff = await this.repository.previewRelease(documents);
    if (mode === 'dry-run')
      return {
        mode,
        releaseHash,
        files: sources.length,
        services: documents.reduce((count, document) => count + document.services.length, 0),
        diff,
        applied: null,
      } as const;

    if (options.expectedBaseHash !== undefined && options.expectedBaseHash !== diff.baseHash)
      throw new Error('CATALOGUE_RELEASE_CONFLICT');
    const applied = await this.repository.applyRelease({ documents, releaseHash, diff });
    return {
      mode,
      releaseHash,
      files: sources.length,
      services: documents.reduce((count, document) => count + document.services.length, 0),
      diff,
      applied,
    } as const;
  }
}
