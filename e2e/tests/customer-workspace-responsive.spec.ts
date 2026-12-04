import { expect, test } from '@playwright/test';

test('partner customer workspace has a clear empty state and compact responsive form', async ({
  page,
}) => {
  await page.route('**/api/v1/auth/me', (route) =>
    route.fulfill({
      json: {
        user: {
          id: '507f1f77bcf86cd799439020',
          email: 'partner@example.test',
          name: 'SYNTHETIC- Partner',
          kind: 'partner',
          totpEnabled: false,
        },
        csrfToken: 'synthetic-csrf',
        permissions: ['customers.view', 'customers.manage'],
      },
    }),
  );
  await page.route('**/api/v1/customers', (route) => route.fulfill({ json: { items: [] } }));
  await page.goto('/partner/customers');
  await expect(page.getByRole('heading', { name: 'Customers' }).first()).toBeVisible();
  await page.getByLabel('Full name').focus();
  await page.keyboard.press('Tab');
  await expect(page.getByLabel('Mobile number')).toBeFocused();
  for (const width of [375, 768, 1280, 1728]) {
    await page.setViewportSize({ width, height: 900 });
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth > innerWidth),
      `overflow at ${width}px`,
    ).toBe(false);
  }
});
