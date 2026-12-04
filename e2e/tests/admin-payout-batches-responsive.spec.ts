import { expect, test } from '@playwright/test';

test('admin payout batch gate is responsive, private and localized', async ({ page }) => {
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
        permissions: ['payouts.view', 'payouts.manage'],
      },
    }),
  );
  await page.route('**/api/v1/admin/payout-batches/requests', (route) =>
    route.fulfill({ status: 423, json: { code: 'PAYOUT_BATCHES_CLOSED' } }),
  );
  await page.goto('/admin/payouts');
  await expect(page.getByRole('heading', { name: 'Payout batches', exact: true })).toBeVisible();
  await expect(
    page
      .getByText(
        'OA-04 accountant terms and the OA-06 finance assignment must be approved before payout operations can run.',
      )
      .first(),
  ).toBeVisible();
  await page.getByRole('button', { name: 'हिन्दी' }).click();
  await expect(page.getByRole('heading', { name: 'भुगतान बैच', exact: true })).toBeVisible();
  await expect(page.getByText(/OA-04 लेखाकार शर्तें/).first()).toBeVisible();
  const languageToggle = page.getByRole('button', { name: 'English' });
  await languageToggle.focus();
  await page.keyboard.press('Shift+Tab');
  await expect(page.locator(':focus')).toBeVisible();
  expect(await page.locator(':focus').evaluate((element) => element.tagName)).not.toBe('BODY');
  for (const width of [375, 768, 1280, 1728]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(
      false,
    );
  }
});

test('synthetic payout batch requires export before the paid action', async ({ page }) => {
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
        permissions: ['payouts.view', 'payouts.manage'],
      },
    }),
  );
  await page.route('**/api/v1/admin/payout-batches/requests', (route) =>
    route.fulfill({ json: { items: [] } }),
  );
  await page.route('**/api/v1/admin/payout-batches', async (route) => {
    if (route.request().method() === 'POST') {
      await route.fulfill({
        status: 201,
        json: {
          batch: {
            id: 'synthetic-batch',
            status: 'draft',
            totalPaise: 10_000,
            itemCount: 1,
            tdsPaise: 500,
            netPaise: 9_500,
          },
        },
      });
    } else await route.fulfill({ json: { items: [] } });
  });
  await page.route('**/api/v1/admin/payout-batches/synthetic-batch/export.csv', (route) =>
    route.fulfill({ contentType: 'text/csv', body: 'request_id,partner_code\n' }),
  );
  await page.route('**/api/v1/admin/payout-batches/synthetic-batch/paid', (route) =>
    route.fulfill({ json: { batchId: 'synthetic-batch', status: 'paid' } }),
  );

  await page.goto('/admin/payouts');
  await expect(page.getByRole('heading', { name: 'Payout batches' })).toBeVisible();
  await page.route('**/api/v1/admin/payout-batches/requests', (route) =>
    route.fulfill({
      json: {
        items: [
          {
            id: '507f1f77bcf86cd799439099',
            partnerCode: 'SYN-PARTNER',
            amountPaise: 10_000,
            createdAt: '2026-12-02T00:00:00.000Z',
          },
        ],
      },
    }),
  );
  await page.reload();
  for (const width of [375, 768, 1280, 1728]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(
      false,
    );
  }
  await page.getByRole('checkbox').check();
  await page.getByRole('button', { name: 'Create draft batch' }).click();
  const paid = page.getByRole('button', { name: 'Record as paid' });
  await expect(paid).toBeDisabled();
  await page.getByRole('button', { name: 'Export private CSV' }).click();
  await expect(paid).toBeEnabled();
  await page.getByLabel('Bank payment reference').fill('SYN-REFERENCE-001');
  await expect(paid).toBeEnabled();
  await paid.focus();
  await expect(page.locator(':focus')).toHaveText('Record as paid');
});
