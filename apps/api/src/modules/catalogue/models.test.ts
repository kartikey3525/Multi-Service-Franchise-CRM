import { Types } from 'mongoose';
import { describe, expect, it } from 'vitest';
import {
  ServiceCategoryModel,
  ServiceDocumentModel,
  ServiceFormModel,
  ServiceModel,
} from './models.js';

describe('catalogue model contracts', () => {
  it('stores integer paise and rate basis points without floating point values', async () => {
    const valid = new ServiceModel({
      categoryId: new Types.ObjectId(),
      key: 'synthetic-service',
      name: 'Synthetic service',
      description: 'Synthetic fixture',
      pricePaise: 12_345,
      gstRateBp: 1_800,
      tatHours: 48,
      deliverables: ['SYNTHETIC- checklist item'],
      allowedPlanIds: [],
    });
    await expect(valid.validate()).resolves.toBeUndefined();
    expect(valid.deliverables).toEqual(['SYNTHETIC- checklist item']);
    const invalid = new ServiceModel({
      categoryId: new Types.ObjectId(),
      key: 'invalid-service',
      name: 'Invalid service',
      description: 'Synthetic fixture',
      pricePaise: 12.5,
      gstRateBp: 1_800,
      tatHours: 48,
    });
    await expect(invalid.validate()).rejects.toThrow();
  });

  it('keeps form schemas versioned and models document checklists', async () => {
    const serviceId = new Types.ObjectId();
    const form = new ServiceFormModel({
      serviceId,
      version: 1,
      schema: { sections: [{ key: 'synthetic' }] },
      published: false,
    });
    await expect(form.validate()).resolves.toBeUndefined();
    const document = new ServiceDocumentModel({
      serviceId,
      docType: 'synthetic-proof',
      required: true,
      helpText: 'Synthetic instructions',
    });
    await expect(document.validate()).resolves.toBeUndefined();
    expect(
      ServiceFormModel.schema.indexes().map(([keys, options]) => [keys, options.name]),
    ).toContainEqual([{ serviceId: 1, version: 1 }, 'service_forms_service_version_unique']);
  });

  it('declares unique stable keys and active category ordering', () => {
    const category = new ServiceCategoryModel({
      key: 'synthetic',
      name: 'Synthetic',
      sortOrder: 1,
    });
    expect(category.active).toBe(true);
    expect(ServiceCategoryModel.schema.indexes().map(([, options]) => options.name)).toContain(
      'service_categories_key_unique',
    );
    expect(ServiceDocumentModel.schema.indexes().map(([, options]) => options.name)).toContain(
      'service_documents_type_unique',
    );
  });
});
