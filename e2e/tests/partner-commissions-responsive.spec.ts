import { expect, test } from '@playwright/test';

async function assertResponsive(page: import('@playwright/test').Page, width: number) {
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
        const first = controls[i];
        const second = controls[j];
        if (!first || !second || first.contains(second) || second.contains(first)) continue;
        const a = first.getBoundingClientRect();
        const b = second.getBoundingClientRect();
        if (
          a.left < b.right - 1 &&
          a.right > b.left + 1 &&
          a.top < b.bottom - 1 &&
          a.bottom > b.top + 1
        )
          return `${first.tagName}/${second.tagName}`;
      }
    }
    return null;
  });
  expect(overlap, `interactive controls overlap at ${width}px`).toBeNull();
}

test('partner commission statement stays private, responsive and readable in English and Hindi', async ({
  page,
}) => {
  await page.route('**/api/v1/auth/me', (route) =>
    route.fulfill({
      json: {
        user: {
          id: '507f1f77bcf86cd799439050',
          email: 'partner@example.test',
          name: 'SYNTHETIC Distributor',
          kind: 'partner',
          totpEnabled: false,
        },
        csrfToken: 'synthetic-csrf',
        permissions: ['commissions.view'],
      },
    }),
  );
  await page.route('**/api/v1/commissions?*', (route) =>
    route.fulfill({
      json: {
        month: '2026-12',
        creditTotalPaise: 12500,
        reversalTotalPaise: 2500,
        netPaise: 10000,
        canViewDownline: true,
        rows: [
          {
            orderNumber: 'SYN-ORDER-0001',
            orderStatus: 'completed',
            level: 0,
            amountPaise: 12500,
            entryStatus: 'earned',
            ledgerType: 'commission',
            postedAt: '2026-12-01T12:00:00.000Z',
          },
          {
            orderNumber: 'SYN-ORDER-0002',
            orderStatus: 'refunded',
            level: 0,
            amountPaise: -2500,
            entryStatus: 'reversed',
            ledgerType: 'commission_reversal',
            postedAt: '2026-12-02T12:00:00.000Z',
          },
        ],
      },
    }),
  );
  await page.route('**/api/v1/commissions/downline?*', (route) =>
    route.fulfill({
      json: {
        month: '2026-12',
        items: [
          {
            partnerCode: 'SYN-CHILD-01',
            tier: 'retailer',
            orderNumber: 'SYN-ORDER-0003',
            orderStatus: 'completed',
            amountPaise: 7000,
            status: 'earned',
            ruleScope: 'service',
            hasScopedOverride: true,
            createdAt: '2026-12-02T12:00:00.000Z',
          },
        ],
      },
    }),
  );
  await page.route('**/api/v1/commissions/statement?*', (route) =>
    route.fulfill({ status: 200, contentType: 'application/pdf', body: '%PDF-synthetic' }),
  );
  await page.route('**/api/v1/commissions/annual.csv?*', (route) =>
    route.fulfill({ status: 200, contentType: 'text/csv', body: 'financial_year,month\r\n' }),
  );

  await page.goto('/partner/commissions');
  await expect(page.getByRole('heading', { name: 'Commissions' })).toBeVisible();
  await expect(page.getByText('SYN-ORDER-0001')).toBeVisible();
  await expect(page.getByText('SYN-CHILD-01 · retailer')).toBeVisible();
  await expect(page.getByText(/₹100\.00/u)).toBeVisible();

  await page.getByRole('button', { name: 'Download PDF' }).click();
  await expect(page.getByText('Your statement download has started.')).toBeVisible();
  const [annualDownload] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Download annual CSV' }).click(),
  ]);
  expect(annualDownload.suggestedFilename()).toMatch(/^commission-summary-\d{4}-\d{2}\.csv$/u);
  await expect(page.getByText('Your annual summary download has started.')).toBeVisible();
  await page.getByRole('button', { name: 'Change language' }).click();
  await expect(page.getByRole('heading', { name: 'कमीशन', exact: true })).toBeVisible();
  await expect(page.getByText('SYN-ORDER-0001')).toBeVisible();
  await page.getByRole('button', { name: 'भाषा बदलें' }).focus();
  await page.keyboard.press('Tab');
  await expect(page.getByLabel('विवरण का महीना')).toBeFocused();

  for (const width of [375, 768, 1280, 1728]) await assertResponsive(page, width);
});

test('partner commission page uses a generic closed state when OA-04 is not enabled', async ({
  page,
}) => {
  await page.route('**/api/v1/auth/me', (route) =>
    route.fulfill({
      json: {
        user: {
          id: '507f1f77bcf86cd799439051',
          email: 'partner@example.test',
          name: 'SYNTHETIC Partner',
          kind: 'partner',
          totpEnabled: false,
        },
        csrfToken: 'synthetic-csrf',
        permissions: ['commissions.view'],
      },
    }),
  );
  await page.route('**/api/v1/commissions?*', (route) =>
    route.fulfill({
      status: 423,
      json: { code: 'COMMISSION_STATEMENT_CLOSED', message: 'closed' },
    }),
  );
  await page.goto('/partner/commissions');
  await expect(
    page.getByRole('heading', { name: 'Commission statements are not available yet' }),
  ).toBeVisible();
  await expect(page.getByText('commission_entries')).toHaveCount(0);
  for (const width of [375, 768, 1280, 1728]) await assertResponsive(page, width);
});
