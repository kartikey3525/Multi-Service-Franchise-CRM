import { expect, test } from '@playwright/test';

const widths = [375, 768, 1280, 1728];

async function noHorizontalOverflow(page: import('@playwright/test').Page) {
  for (const width of widths) {
    await page.setViewportSize({ width, height: 900 });
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth > innerWidth),
      `horizontal overflow at ${width}px`,
    ).toBe(false);
    const overlaps = await page.evaluate(() => {
      const controls = [...document.querySelectorAll('a, button, input, select, textarea')].filter(
        (element) => {
          const box = element.getBoundingClientRect();
          const style = getComputedStyle(element);
          return box.width > 0 && box.height > 0 && style.visibility !== 'hidden';
        },
      );
      const found: string[] = [];
      for (let left = 0; left < controls.length; left += 1) {
        for (let right = left + 1; right < controls.length; right += 1) {
          const first = controls[left];
          const second = controls[right];
          if (!first || !second || first.contains(second) || second.contains(first)) continue;
          const a = first.getBoundingClientRect();
          const b = second.getBoundingClientRect();
          if (
            a.left < b.right - 1 &&
            a.right > b.left + 1 &&
            a.top < b.bottom - 1 &&
            a.bottom > b.top + 1
          )
            found.push(
              `${first.textContent?.trim() || first.tagName} overlaps ${second.textContent?.trim() || second.tagName}`,
            );
        }
      }
      return found;
    });
    expect(overlaps, `interactive overlap at ${width}px`).toEqual([]);
  }
}

test('partner navigation marks the current area and keeps focus and wrapping clear', async ({
  page,
}) => {
  await page.route('**/api/v1/auth/me', (route) =>
    route.fulfill({
      json: {
        user: {
          id: '507f1f77bcf86cd799439010',
          email: 'partner@example.test',
          name: 'SYNTHETIC- Partner',
          kind: 'partner',
          totpEnabled: false,
        },
        csrfToken: 'synthetic-csrf',
        permissions: ['orders.create', 'orders.view', 'customers.view', 'wallet.view'],
      },
    }),
  );
  await page.route('**/api/v1/orders', (route) => route.fulfill({ json: { items: [] } }));

  await page.goto('/partner/orders');
  const currentArea = page.locator('.partner-nav-link[href="/partner/orders"]');
  await expect(currentArea).toHaveAttribute('aria-current', 'page');
  await page.locator('.partner-nav-link[href="/partner/profile"]').focus();
  await page.keyboard.press('Tab');
  await expect(page.locator('.partner-nav-link[href="/partner/orders/new"]')).toBeFocused();
  await noHorizontalOverflow(page);
});

test('admin order queue remains clear and assignable across supported widths', async ({ page }) => {
  await page.route('**/api/v1/auth/me', (route) =>
    route.fulfill({
      json: {
        user: {
          id: '507f1f77bcf86cd799439010',
          email: 'admin@example.test',
          name: 'Synthetic Admin',
          kind: 'admin',
          totpEnabled: true,
        },
        csrfToken: 'synthetic-csrf',
        permissions: ['orders.view', 'orders.assign'],
      },
    }),
  );
  await page.route('**/api/v1/admin/orders**', (route) =>
    route.fulfill({
      json: {
        items: route.request().url().includes('status=in_process')
          ? []
          : [
              {
                id: '507f1f77bcf86cd799439011',
                number: 'ORD-SYNTHETIC-01',
                partnerId: '507f1f77bcf86cd799439012',
                serviceId: '507f1f77bcf86cd799439013',
                status: 'submitted',
                assignedTo: null,
                submittedAt: '2026-11-27T00:00:00Z',
                slaDueAt: '2026-11-29T00:00:00Z',
                slaPausedTotalSubmittedSec: 0,
                queryOpen: false,
                totalPaise: 14600,
              },
            ],
        page: 1,
        pageSize: 25,
        total: 1,
        assignmentGateOpen: true,
        processors: [{ id: '507f1f77bcf86cd799439014', name: 'Synthetic Processor' }],
      },
    }),
  );
  await page.goto('/admin/orders');
  await expect(page.getByRole('heading', { name: 'Order queue' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'ORD-SYNTHETIC-01' })).toBeVisible();
  await expect(page.getByText('Paused for query')).toHaveCount(0);
  await page.getByLabel('Status').selectOption('in_process');
  await expect(page.getByRole('heading', { name: 'No orders in this view' })).toBeVisible();
  await page.getByLabel('Status').selectOption('submitted');
  const assignee = page.getByLabel('Assigned processor ORD-SYNTHETIC-01');
  await assignee.focus();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'Assign next' })).toBeFocused();
  await noHorizontalOverflow(page);
});

test('admin catalogue review state and archive confirmation fit every viewport', async ({
  page,
}) => {
  await page.route('**/api/v1/auth/me', (route) =>
    route.fulfill({
      json: {
        user: {
          id: '507f1f77bcf86cd799439010',
          email: 'admin@example.test',
          name: 'Synthetic Admin',
          kind: 'admin',
          totpEnabled: true,
        },
        csrfToken: 'synthetic-csrf',
        permissions: ['services.view', 'services.manage'],
      },
    }),
  );
  await page.route('**/api/v1/admin/categories', (route) =>
    route.fulfill({
      json: {
        items: [
          {
            id: '507f1f77bcf86cd799439011',
            key: 'synthetic_category',
            name: 'Synthetic category',
            sortOrder: 1,
            active: true,
          },
        ],
      },
    }),
  );
  await page.route('**/api/v1/admin/services', (route) =>
    route.fulfill({
      json: {
        items: [
          {
            id: '507f1f77bcf86cd799439012',
            categoryId: '507f1f77bcf86cd799439011',
            key: 'synthetic_service',
            name: 'Synthetic service',
            description: 'Fixture only; inactive pending owner review.',
            pricePaise: 5000,
            gstRateBp: 1800,
            tatHours: 24,
            deliverables: ['SYNTHETIC- output checklist'],
            allowedPlanIds: ['507f1f77bcf86cd799439013'],
            active: false,
            needsReview: true,
            archivedAt: null,
          },
        ],
        categories: [],
        plans: [
          {
            id: '507f1f77bcf86cd799439013',
            key: 'synthetic_plan',
            name: 'Synthetic plan',
            active: false,
            needsReview: true,
          },
        ],
      },
    }),
  );
  await page.route('**/api/v1/admin/catalogue/releases', (route) =>
    route.fulfill({ json: { items: [] } }),
  );
  await page.route('**/api/v1/admin/catalogue/review-report', (route) =>
    route.fulfill({
      json: {
        items: [
          {
            id: 'synthetic-review-service',
            key: 'synthetic_service',
            name: 'Synthetic service',
            status: 'review-required',
            needsReview: true,
            orderable: false,
            placeholders: { price: true, turnaround: true, documentList: true, deliverables: true },
          },
        ],
      },
    }),
  );
  await page.goto('/admin/catalogue');
  await expect(page.getByText('Draft only · ordering disabled')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Owner review report' })).toBeVisible();
  await expect(page.getByText('Required documents need approved review')).toBeVisible();
  await expect(page.getByText('Deliverables checklist needs approved review')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Synthetic service' })).toBeVisible();
  await page.getByRole('button', { name: 'Archive', exact: true }).click();
  await expect(page.getByRole('group', { name: 'Confirm archive' })).toBeVisible();
  await page.getByRole('button', { name: 'Cancel', exact: true }).last().click();
  await expect(page.getByRole('group', { name: 'Confirm archive' })).toHaveCount(0);
  await page.getByLabel('Category key').focus();
  await page.keyboard.press('Tab');
  await expect(page.getByLabel('Category name')).toBeFocused();
  await noHorizontalOverflow(page);
});

test('catalogue release preview is explicit, gated, and responsive', async ({ page }) => {
  let releaseApplied = false;
  await page.route('**/api/v1/auth/me', (route) =>
    route.fulfill({
      json: {
        user: {
          id: '507f1f77bcf86cd799439010',
          email: 'admin@example.test',
          name: 'Synthetic Admin',
          kind: 'admin',
          totpEnabled: true,
        },
        csrfToken: 'synthetic-csrf',
        permissions: ['services.view', 'services.manage'],
      },
    }),
  );
  await page.route('**/api/v1/admin/categories', (route) => route.fulfill({ json: { items: [] } }));
  await page.route('**/api/v1/admin/services', (route) =>
    route.fulfill({ json: { items: [], categories: [], plans: [] } }),
  );
  await page.route('**/api/v1/admin/catalogue/releases', (route) =>
    route.fulfill({
      json: {
        items: releaseApplied
          ? [
              {
                id: 'synthetic-release',
                contentHash: 'a'.repeat(64),
                categoryCount: 1,
                serviceCount: 1,
                baseHash: null,
                added: ['synthetic-service'],
                changed: [],
                removed: [],
                services: [{ key: 'synthetic-service', status: 'review-required' }],
                createdAt: '2026-12-01T00:00:00.000Z',
              },
            ]
          : [],
      },
    }),
  );
  await page.route('**/api/v1/admin/catalogue/review-report', (route) =>
    route.fulfill({ json: { items: [] } }),
  );
  await page.route('**/api/v1/admin/catalogue/releases/preview', (route) =>
    route.fulfill({
      json: {
        mode: 'dry-run',
        releaseHash: 'b'.repeat(64),
        files: 1,
        services: 1,
        diff: { baseHash: null, added: ['synthetic-service'], changed: [], removed: [] },
        applied: null,
      },
    }),
  );
  await page.route('**/api/v1/admin/catalogue/releases/apply', async (route) => {
    const submitted = route.request().postDataJSON();
    expect(submitted).toMatchObject({
      expectedReleaseHash: 'b'.repeat(64),
      expectedBaseHash: null,
    });
    releaseApplied = true;
    await route.fulfill({ json: { result: { applied: { noOp: false } } } });
  });

  await page.goto('/admin/catalogue');
  await expect(page.getByRole('heading', { name: 'Catalogue releases' })).toBeVisible();
  await expect(page.getByText(/No catalogue releases yet/)).toBeVisible();
  await page.getByLabel('Select YAML release files').setInputFiles({
    name: 'synthetic-release.yaml',
    mimeType: 'text/yaml',
    buffer: Buffer.from(
      'category:\n  key: synthetic-category\n  name: Synthetic category\n  sortOrder: 1\nservices:\n  - key: synthetic-service\n    name: Synthetic service\n    description: Test-only fixture\n    pricePaise: 100\n    gstRateBp: 0\n    tatHours: 24\n    form:\n      sections: []\n    documents: []\n',
    ),
  });
  await page.getByRole('button', { name: 'Preview release' }).click();
  await expect(page.getByRole('heading', { name: 'Review this release' })).toBeVisible();
  const apply = page.getByRole('button', { name: 'Apply release' });
  await expect(apply).toBeDisabled();
  await page.getByLabel(/I reviewed this diff/).check();
  await expect(apply).toBeEnabled();
  await page.getByLabel(/Category key/).focus();
  await page.keyboard.press('Tab');
  await expect(page.getByLabel(/Category name/)).toBeFocused();
  await noHorizontalOverflow(page);
  await apply.click();
  await expect(
    page.getByText('Release applied atomically. Imported services remain under review.'),
  ).toBeVisible();
  await expect(page.getByText('Review required')).toBeVisible();
});

test('admin form builder empty state and preview layout fit supported widths', async ({ page }) => {
  await page.route('**/api/v1/auth/me', (route) =>
    route.fulfill({
      json: {
        user: {
          id: '507f1f77bcf86cd799439010',
          email: 'admin@example.test',
          name: 'Synthetic Admin',
          kind: 'admin',
          totpEnabled: true,
        },
        csrfToken: 'synthetic-csrf',
        permissions: ['services.view', 'services.manage'],
      },
    }),
  );
  await page.route('**/api/v1/admin/services**', (route) => route.fulfill({ json: { items: [] } }));
  await page.goto('/admin/forms');
  await expect(page.getByRole('heading', { name: 'Application form builder' })).toBeVisible();
  await expect(page.getByRole('status').getByText('No service drafts to configure')).toBeVisible();
  await page.getByRole('link', { name: 'Back to catalogue' }).first().focus();
  await expect(page.getByRole('link', { name: 'Back to catalogue' }).first()).toBeFocused();
  await noHorizontalOverflow(page);
});

test('admin application detail keeps review facts and actions readable at four widths', async ({
  page,
}) => {
  await page.route('**/api/v1/auth/me', (route) =>
    route.fulfill({
      json: {
        user: {
          id: '507f1f77bcf86cd799439010',
          email: 'admin@example.test',
          name: 'Synthetic Admin',
          kind: 'admin',
          totpEnabled: true,
        },
        csrfToken: 'synthetic-csrf',
        permissions: ['applications.view', 'applications.review'],
      },
    }),
  );
  await page.route('**/api/v1/admin/applications/507f1f77bcf86cd799439011', (route) =>
    route.fulfill({
      json: {
        application: {
          id: '507f1f77bcf86cd799439011',
          applicantName: 'Synthetic Applicant',
          businessName: 'Synthetic Practice',
          email: 'applicant@example.test',
          mobile: '0000000000',
          city: 'Synthetic City',
          state: 'Test State',
          pin: '000000',
          status: 'submitted',
          emailVerifiedAt: '2026-12-01T00:00:00.000Z',
          decisionReason: null,
        },
        documents: [],
      },
    }),
  );
  await page.goto('/admin/applications/507f1f77bcf86cd799439011');
  await expect(page.getByRole('heading', { name: 'Synthetic Applicant' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Applicant details' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Supporting documents' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Review decision' })).toBeVisible();
  await page.getByRole('link', { name: 'Back to applications' }).focus();
  await expect(page.getByRole('link', { name: 'Back to applications' })).toBeFocused();
  await noHorizontalOverflow(page);
});

test('partner customer workspace confirms deactivation and stays usable on small screens', async ({
  page,
}) => {
  await page.route('**/api/v1/auth/me', (route) =>
    route.fulfill({
      json: {
        user: {
          id: '507f1f77bcf86cd799439010',
          email: 'partner@example.test',
          name: 'Synthetic Partner',
          kind: 'partner',
          totpEnabled: false,
        },
        csrfToken: 'synthetic-csrf',
        permissions: ['customers.view', 'customers.manage', 'orders.view'],
      },
    }),
  );
  await page.route('**/api/v1/customers', (route) =>
    route.fulfill({
      json: {
        items: [
          {
            id: '507f1f77bcf86cd799439011',
            name: 'Synthetic Customer',
            mobile: '+910000000000',
            email: null,
            businessName: 'Fixture business',
            gstin: null,
            businesses: [{ name: 'Fixture business', gstin: 'SYNTH-GST-1' }],
            panPresent: false,
            notes: null,
            status: 'active',
          },
        ],
      },
    }),
  );
  await page.route('**/api/v1/customers/507f1f77bcf86cd799439011', (route) =>
    route.fulfill({
      json: {
        id: '507f1f77bcf86cd799439011',
        name: 'Synthetic Customer',
        mobile: '+910000000000',
        email: null,
        businessName: 'Fixture business',
        gstin: null,
        businesses: [{ name: 'Fixture business', gstin: 'SYNTH-GST-1' }],
        panPresent: false,
        notes: 'Synthetic note',
        status: 'active',
        serviceHistory: [
          {
            orderRef: 'TEST-001',
            serviceName: 'Synthetic service',
            status: 'completed',
            createdAt: null,
            completedAt: null,
          },
        ],
      },
    }),
  );
  await page.route('**/api/v1/customers/import/preview', (route) =>
    route.fulfill({
      json: { accepted: [{ row: 2 }], issues: [{ row: 3, field: 'mobile', code: 'INVALID' }] },
    }),
  );
  await page.goto('/partner/customers');
  await expect(page.getByRole('heading', { level: 1, name: 'Customers' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Synthetic Customer' })).toBeVisible();
  await expect(page.getByLabel('Invoice billing address (optional)')).toBeVisible();
  await expect(page.getByLabel('Invoice billing state (optional)')).toBeVisible();
  await page.getByLabel('Preview CSV import').setInputFiles({
    name: 'synthetic-customers.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from('name,mobile,email,businessName,gstin,notes\nSynthetic,0000000000,,,,\n'),
  });
  await expect(page.getByRole('heading', { name: 'Import preview' })).toBeVisible();
  await expect(page.getByText('Row 3: mobile — INVALID')).toBeVisible();
  const search = page.getByLabel('Search customers');
  await search.fill('Synthetic');
  await page.getByRole('button', { name: 'Clear customer search' }).click();
  await expect(search).toHaveValue('');
  await expect(search).toBeFocused();
  await page.getByRole('button', { name: 'Deactivate' }).click();
  await expect(page.getByRole('group', { name: 'Confirm deactivation' })).toBeVisible();
  await expect(page.getByText(/Existing records remain in your account/u)).toBeVisible();
  await page.getByRole('button', { name: 'Cancel', exact: true }).last().click();
  await expect(page.getByRole('group', { name: 'Confirm deactivation' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Details' }).click();
  await expect(page.getByRole('heading', { name: 'Service history' })).toBeVisible();
  await expect(page.getByText('Synthetic service')).toBeVisible();
  await noHorizontalOverflow(page);
  await page.getByLabel('Full name').focus();
  await page.keyboard.press('Tab');
  await expect(page.getByLabel('Mobile number')).toBeFocused();
  await noHorizontalOverflow(page);
});
