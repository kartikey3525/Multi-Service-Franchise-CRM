import { expect, test } from '@playwright/test';

async function assertNoOverflowOrControlOverlap(
  page: import('@playwright/test').Page,
  width: number,
) {
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth > innerWidth),
    `horizontal overflow at ${width}px`,
  ).toBe(false);
  const overlap = await page.evaluate(() => {
    const controls = [...document.querySelectorAll('a,button,input,select,textarea')].filter(
      (item) => {
        const rect = item.getBoundingClientRect();
        return rect.width > 0 && rect.height > 0 && getComputedStyle(item).visibility !== 'hidden';
      },
    );
    for (let i = 0; i < controls.length; i += 1) {
      for (let j = i + 1; j < controls.length; j += 1) {
        const a = controls[i];
        const b = controls[j];
        if (!a || !b || a.contains(b) || b.contains(a)) continue;
        const first = a.getBoundingClientRect();
        const second = b.getBoundingClientRect();
        if (
          first.left < second.right - 1 &&
          first.right > second.left + 1 &&
          first.top < second.bottom - 1 &&
          first.bottom > second.top + 1
        )
          return `${a.tagName}/${b.tagName}`;
      }
    }
    return null;
  });
  expect(overlap, `interactive controls overlap at ${width}px`).toBeNull();
}

test('admin commission drafts and non-payable preview fit desktop, tablet and mobile in both languages', async ({
  page,
}) => {
  await page.route('**/api/v1/auth/me', (route) =>
    route.fulfill({
      json: {
        user: {
          id: '507f1f77bcf86cd799439010',
          email: 'admin@example.test',
          name: 'SYNTHETIC Admin',
          kind: 'admin',
          totpEnabled: true,
        },
        csrfToken: 'synthetic-csrf',
        permissions: ['commissions.view', 'commissions.manage'],
      },
    }),
  );
  await page.route('**/api/v1/admin/commission-rules', (route) =>
    route.fulfill({ json: { items: [] } }),
  );
  await page.route('**/api/v1/admin/commission-payout-settings', (route) =>
    route.fulfill({
      json: {
        minimumPayoutPaise: null,
        tdsPercentBps: null,
        tdsThresholdPaise: null,
        needsReview: true,
        approved: false,
      },
    }),
  );
  await page.route('**/api/v1/admin/commission-rules/preview', (route) =>
    route.fulfill({
      json: {
        payable: false,
        servicePricePaise: 20000,
        asOf: '2026-12-02T00:00:00.000Z',
        levels: [
          {
            level: 0,
            candidates: [
              {
                ruleId: 'synthetic-rule',
                type: 'percent',
                value: 1250,
                estimatedPaise: 2500,
                active: false,
              },
            ],
          },
        ],
      },
    }),
  );

  await page.goto('/admin/commissions/rules');
  await expect(page.getByRole('heading', { name: 'Commission rules' })).toBeVisible();
  await expect(page.getByText('No commission drafts yet')).toBeVisible();
  await page.getByLabel('Synthetic service amount (paise)').fill('20000');
  await page.getByRole('button', { name: 'Preview candidates' }).click();
  await expect(page.getByText('Sample estimate · not payable')).toBeVisible();
  await expect(page.getByText(/₹25\.00/)).toBeVisible();
  await page.getByRole('button', { name: 'हिन्दी' }).click();
  await expect(page.getByRole('heading', { name: 'कमीशन नियम' })).toBeVisible();
  await expect(page.getByText('केवल ड्राफ़्ट पूर्वावलोकन · भुगतान बंद')).toBeVisible();
  await page.getByRole('button', { name: 'English' }).click();
  await page.getByRole('button', { name: 'हिन्दी' }).focus();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'Refresh' })).toBeFocused();

  for (const width of [375, 768, 1280, 1728]) {
    await page.setViewportSize({ width, height: 900 });
    await assertNoOverflowOrControlOverlap(page, width);
    expect(
      await page
        .locator('.commission-grid')
        .evaluate((element) => getComputedStyle(element).display),
    ).toBe('grid');
  }
});

test('plan draft creation and invoice empty states remain readable at all supported widths', async ({
  page,
}) => {
  await page.route('**/api/v1/auth/me', (route) =>
    route.fulfill({
      json: {
        user: {
          id: '507f1f77bcf86cd799439010',
          email: 'admin@example.test',
          name: 'SYNTHETIC Admin',
          kind: 'admin',
          totpEnabled: true,
        },
        csrfToken: 'synthetic-csrf',
        permissions: ['plans.view', 'plans.manage', 'invoices.view'],
      },
    }),
  );
  await page.route('**/api/v1/admin/plans', (route) => route.fulfill({ json: { items: [] } }));
  await page.route('**/api/v1/admin/invoices', (route) =>
    route.fulfill({ json: { items: [], page: 1, pageSize: 25, total: 0 } }),
  );

  await page.goto('/admin/plans');
  await expect(page.getByText('No plan drafts are available.')).toBeVisible();
  await page.goto('/admin/invoices');
  await expect(page.getByText('No invoices are available.')).toBeVisible();
  for (const width of [375, 768, 1280, 1728]) {
    await page.setViewportSize({ width, height: 900 });
    await assertNoOverflowOrControlOverlap(page, width);
  }
});
