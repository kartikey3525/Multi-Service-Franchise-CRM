import { describe, expect, it, vi } from 'vitest';
import { CatalogueImportService, parseCatalogueImport } from './import.service.js';

const validYaml = `category:
  key: synthetic-category
  name: Synthetic category
  sortOrder: 1
services:
  - key: synthetic-service
    name: Synthetic service
    description: Test-only fixture
    pricePaise: 12345
    gstRateBp: 1800
    tatHours: 24
    form:
      sections:
        - id: details
          title: Details
          fields:
            - id: applicant_name
              type: text
              label: Applicant name
              required: true
    documents:
      - docType: synthetic-proof
        required: true
        helpText: Test-only document
`;

describe('catalogue import service', () => {
  it('accepts the M6-06 web and design group with per-service deliverables checklists', () => {
    const services = [
      'one-page-site',
      'multi-page-site',
      'e-commerce-site',
      'logo',
      'brochure',
      'seo',
      'social-pages',
      'ads-setup',
      'ssl',
    ];
    const yamlServices = services
      .map(
        (serviceKey) =>
          `  - key: synthetic-web-${serviceKey}\n    name: SYNTHETIC- ${serviceKey}\n    description: SYNTHETIC- parser fixture only\n    pricePaise: 12345\n    gstRateBp: 1800\n    tatHours: 24\n    form:\n      sections:\n        - id: synthetic_brief\n          title: SYNTHETIC- brief\n          fields:\n            - id: synthetic_goal\n              type: text\n              label: SYNTHETIC- project goal\n    documents: []\n    deliverables:\n      - SYNTHETIC- ${serviceKey} checklist item one\n      - SYNTHETIC- ${serviceKey} checklist item two`,
      )
      .join('\n');
    const parsed = parseCatalogueImport(
      `category:\n  key: synthetic-web-design\n  name: SYNTHETIC- web and design test group\n  sortOrder: 999\nservices:\n${yamlServices}\n`,
    );

    expect(parsed.services.map((service) => service.key)).toEqual(
      services.map((serviceKey) => `synthetic-web-${serviceKey}`),
    );
    expect(parsed.services.every((service) => service.deliverables.length === 2)).toBe(true);
    expect(parsed.services.every((service) => service.name.startsWith('SYNTHETIC-'))).toBe(true);
  });

  it('rejects empty, duplicate, and oversized deliverables checklist entries', () => {
    expect(() =>
      parseCatalogueImport(
        validYaml.replace('    documents:', '    deliverables: [""]\n    documents:'),
      ),
    ).toThrow('CATALOGUE_SCHEMA_INVALID');
    expect(() =>
      parseCatalogueImport(
        validYaml.replace(
          '    documents:',
          '    deliverables: ["SYNTHETIC- output", "SYNTHETIC- output"]\n    documents:',
        ),
      ),
    ).toThrow('CATALOGUE_SCHEMA_INVALID');
    expect(() =>
      parseCatalogueImport(
        validYaml.replace(
          '    documents:',
          `    deliverables: ["${'x'.repeat(501)}"]\n    documents:`,
        ),
      ),
    ).toThrow('CATALOGUE_SCHEMA_INVALID');
  });

  it('accepts both M6-05 accounting packages only as synthetic fixtures', () => {
    const packages = ['monthly', 'yearly'];
    const services = packages
      .map(
        (period, index) =>
          `  - key: synthetic-accounting-${period}\n    name: SYNTHETIC- accounting ${period} package\n    description: SYNTHETIC- parser fixture only\n    pricePaise: 12345\n    gstRateBp: 1800\n    tatHours: 24\n    form:\n      sections:\n        - id: synthetic_details\n          title: SYNTHETIC- accounting details\n          fields:\n            - id: synthetic_request\n              type: text\n              label: SYNTHETIC- accounting request ${index + 1}\n    documents: []`,
      )
      .join('\n');
    const parsed = parseCatalogueImport(
      `category:\n  key: synthetic-accounting-category\n  name: SYNTHETIC- accounting test group\n  sortOrder: 999\nservices:\n${services}\n`,
    );

    expect(parsed.services.map((service) => service.key)).toEqual(
      packages.map((period) => `synthetic-accounting-${period}`),
    );
    expect(parsed.services.every((service) => service.name.startsWith('SYNTHETIC-'))).toBe(true);
  });

  it('accepts all M6-04 registration groups only as synthetic fixtures', () => {
    const groups = [
      'udyam',
      'fssai',
      'shop-and-establishment',
      'iec',
      'trademark',
      'llp',
      'opc',
      'nidhi',
      'private-limited',
      'partnership',
    ];
    const services = groups
      .map(
        (group, index) =>
          `  - key: synthetic-registration-${group}\n    name: SYNTHETIC- registration ${group}\n    description: SYNTHETIC- parser fixture only\n    pricePaise: 12345\n    gstRateBp: 1800\n    tatHours: 24\n    form:\n      sections:\n        - id: synthetic_details\n          title: SYNTHETIC- registration details\n          fields:\n            - id: synthetic_request\n              type: text\n              label: SYNTHETIC- request description ${index + 1}\n    documents: []`,
      )
      .join('\n');
    const parsed = parseCatalogueImport(
      `category:\n  key: synthetic-registration-category\n  name: SYNTHETIC- registrations test group\n  sortOrder: 999\nservices:\n${services}\n`,
    );

    expect(parsed.services.map((service) => service.key)).toEqual(
      groups.map((group) => `synthetic-registration-${group}`),
    );
    expect(parsed.services.every((service) => service.name.startsWith('SYNTHETIC-'))).toBe(true);
  });

  it('accepts all four M6-03 income-tax cases only as synthetic fixtures', () => {
    const cases = ['salaried', 'business', 'professional', 'firm'];
    const services = cases
      .map(
        (caseName, index) =>
          `  - key: synthetic-itr-${caseName}\n    name: SYNTHETIC- ITR ${caseName}\n    description: SYNTHETIC- parser fixture only\n    pricePaise: 12345\n    gstRateBp: 1800\n    tatHours: 24\n    form:\n      sections:\n        - id: synthetic_details\n          title: SYNTHETIC- intake details\n          fields:\n            - id: synthetic_request\n              type: text\n              label: SYNTHETIC- request description ${index + 1}\n    documents: []`,
      )
      .join('\n');
    const parsed = parseCatalogueImport(
      `category:\n  key: synthetic-income-tax-category\n  name: SYNTHETIC- income tax test group\n  sortOrder: 999\nservices:\n${services}\n`,
    );

    expect(parsed.services.map((service) => service.key)).toEqual(
      cases.map((caseName) => `synthetic-itr-${caseName}`),
    );
    expect(parsed.services.every((service) => service.name.startsWith('SYNTHETIC-'))).toBe(true);
  });

  it('accepts the M6-02 GST service group as conspicuously synthetic importer fixtures', () => {
    const names = [
      'registration',
      'amendment or migration',
      'monthly return',
      'quarterly return',
      'annual return',
      'bookkeeping',
      'reconciliation',
      'cancellation',
      'notice reply',
    ];
    const services = names
      .map(
        (label, index) =>
          `  - key: synthetic-gst-${index + 1}\n    name: SYNTHETIC-GST ${label}\n    description: SYNTHETIC- parser fixture only\n    pricePaise: 12345\n    gstRateBp: 1800\n    tatHours: 24\n    form:\n      sections:\n        - id: synthetic_details\n          title: SYNTHETIC- details\n          fields:\n            - id: synthetic_request\n              type: text\n              label: SYNTHETIC- request text\n    documents: []`,
      )
      .join('\n');
    const parsed = parseCatalogueImport(
      `category:\n  key: synthetic-gst-category\n  name: SYNTHETIC-GST test group\n  sortOrder: 999\nservices:\n${services}\n`,
    );

    expect(parsed.services.map((service) => service.name)).toEqual(
      names.map((name) => `SYNTHETIC-GST ${name}`),
    );
    expect(parsed.services.every((service) => service.pricePaise === 12_345)).toBe(true);
  });

  it('parses a typed YAML catalogue using integer paise, GST basis points, form and documents', () => {
    expect(parseCatalogueImport(validYaml)).toMatchObject({
      category: { key: 'synthetic-category' },
      services: [
        {
          key: 'synthetic-service',
          pricePaise: 12_345,
          gstRateBp: 1_800,
          tatHours: 24,
          documents: [{ docType: 'synthetic-proof', required: true }],
        },
      ],
    });
  });

  it('rejects duplicate YAML keys, duplicate service keys and invalid non-integer money', () => {
    expect(() =>
      parseCatalogueImport(
        validYaml.replace(
          '  key: synthetic-category',
          '  key: synthetic-category\n  key: duplicate',
        ),
      ),
    ).toThrow('CATALOGUE_YAML_INVALID');
    const serviceDefinition = validYaml.slice(validYaml.indexOf('  - key:'));
    expect(() => parseCatalogueImport(`${validYaml.trimEnd()}\n${serviceDefinition}`)).toThrow(
      'CATALOGUE_SCHEMA_INVALID',
    );
    expect(() =>
      parseCatalogueImport(validYaml.replace('pricePaise: 12345', 'pricePaise: 12.5')),
    ).toThrow('CATALOGUE_SCHEMA_INVALID');
    expect(() =>
      parseCatalogueImport(
        validYaml.replace('pricePaise: 12345', 'pricePaise: 12.5'),
        'release.yml',
      ),
    ).toThrow('release.yml: line 9');
    expect(() =>
      parseCatalogueImport(validYaml.replace('    documents:', '    active: true\n    documents:')),
    ).toThrow('CATALOGUE_SCHEMA_INVALID');
    expect(() =>
      parseCatalogueImport(
        validYaml
          .replace('pricePaise: 12345', 'pricePaise: 9007199254740000')
          .replace('gstRateBp: 1800', 'gstRateBp: 100000'),
      ),
    ).toThrow('CATALOGUE_SCHEMA_INVALID');
  });

  it('passes only validated documents to its repository', async () => {
    const previewRelease = vi
      .fn()
      .mockResolvedValue({ baseHash: null, added: [], changed: [], removed: [] });
    const applyRelease = vi
      .fn()
      .mockResolvedValue({ id: 'synthetic-release', applied: true, noOp: false });
    const service = new CatalogueImportService({ previewRelease, applyRelease });
    const result = await service.importFile(validYaml);
    expect(result.mode).toBe('apply');
    expect(previewRelease).toHaveBeenCalledOnce();
    expect(applyRelease).toHaveBeenCalledOnce();
    expect(applyRelease.mock.calls[0]?.[0].documents).toMatchObject([
      { category: { key: 'synthetic-category' }, services: [{ key: 'synthetic-service' }] },
    ]);
  });

  it('validates all files and rejects duplicate keys before its first repository write', async () => {
    const previewRelease = vi
      .fn()
      .mockResolvedValue({ baseHash: null, added: [], changed: [], removed: [] });
    const applyRelease = vi.fn();
    const service = new CatalogueImportService({ previewRelease, applyRelease });
    await expect(
      service.importFiles([validYaml, validYaml.replace('synthetic-service', 'other-service')]),
    ).rejects.toThrow('CATALOGUE_DUPLICATE_CATEGORY');
    await expect(service.importFiles([validYaml, validYaml])).rejects.toThrow(
      'CATALOGUE_DUPLICATE_CATEGORY',
    );
    await expect(
      service.importFiles([
        validYaml,
        validYaml
          .replace('synthetic-category', 'another-category')
          .replace('Synthetic category', 'Another category'),
      ]),
    ).rejects.toThrow('CATALOGUE_DUPLICATE_SERVICE');
    expect(previewRelease).not.toHaveBeenCalled();
    expect(applyRelease).not.toHaveBeenCalled();
  });

  it('defaults release runs to dry-run, produces a stable hash and does not write', async () => {
    const previewRelease = vi.fn().mockResolvedValue({
      baseHash: null,
      added: ['synthetic-service'],
      changed: [],
      removed: [],
    });
    const applyRelease = vi.fn();
    const service = new CatalogueImportService({ previewRelease, applyRelease });

    const first = await service.runFiles([{ fileName: 'synthetic.yml', source: validYaml }]);
    const second = await service.runFiles([{ fileName: 'synthetic.yml', source: validYaml }]);

    expect(first.mode).toBe('dry-run');
    expect(first.releaseHash).toMatch(/^[a-f0-9]{64}$/u);
    expect(second.releaseHash).toBe(first.releaseHash);
    expect(first.diff).toEqual({
      baseHash: null,
      added: ['synthetic-service'],
      changed: [],
      removed: [],
    });
    expect(previewRelease).toHaveBeenCalledTimes(2);
    expect(applyRelease).not.toHaveBeenCalled();
  });

  it('submits the entire validated release to one atomic apply boundary', async () => {
    const release = { id: 'synthetic-release', applied: true, noOp: false };
    const previewRelease = vi.fn().mockResolvedValue({
      baseHash: null,
      added: ['synthetic-service'],
      changed: [],
      removed: [],
    });
    const applyRelease = vi.fn().mockResolvedValue(release);
    const service = new CatalogueImportService({ previewRelease, applyRelease });

    await expect(
      service.runFiles([{ fileName: 'synthetic.yml', source: validYaml }], { mode: 'apply' }),
    ).resolves.toMatchObject({ mode: 'apply', applied: release, releaseHash: expect.any(String) });
    expect(applyRelease).toHaveBeenCalledOnce();
    expect(applyRelease.mock.calls[0]?.[0].documents).toHaveLength(1);
  });

  it('rejects approved markers because approval must be recorded in the OA-03 settings envelope', () => {
    expect(() =>
      parseCatalogueImport(
        validYaml.replace(
          '    name: Synthetic service',
          '    approved: true\n    name: Synthetic service',
        ),
      ),
    ).toThrow('CATALOGUE_SCHEMA_INVALID');
  });
});
