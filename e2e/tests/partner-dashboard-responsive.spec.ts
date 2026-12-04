import { expect, test } from '@playwright/test';

test('partner dashboard presents scoped funnel and due counts across four widths and locales', async ({
  page,
}) => {
  let dashboardCalls = 0;
  await page.route('**/api/v1/auth/me', (route) =>
    route.fulfill({
      json: {
        user: {
          id: '507f1f77bcf86cd799439030',
          email: 'partner@example.test',
          name: 'SYNTHETIC- Partner',
          kind: 'partner',
          totpEnabled: false,
        },
        csrfToken: 'synthetic-csrf',
        permissions: ['customers.view', 'leads.view'],
      },
    }),
  );
  await page.route('**/api/v1/crm/dashboard', (route) => {
    dashboardCalls += 1;
    if (dashboardCalls === 1)
      return route.fulfill({ status: 503, json: { code: 'SYNTHETIC_UNAVAILABLE' } });
    return route.fulfill({
      json: {
        leadFunnel: [
          { stage: 'new', count: 2 },
          { stage: 'contacted', count: 1 },
          { stage: 'qualified', count: 1 },
          { stage: 'won', count: 0 },
          { stage: 'lost', count: 0 },
        ],
        dueThisWeek: {
          reminderCount: 2,
          followUpCount: 1,
          total: 3,
          from: '2026-11-29T18:30:00.000Z',
          through: '2026-12-06T18:30:00.000Z',
        },
      },
    });
  });
  await page.goto('/partner/overview');
  await expect(page.getByRole('heading', { name: 'Dashboard unavailable' })).toBeVisible();
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByRole('heading', { name: 'Your activity at a glance' })).toBeVisible();
  await expect(page.getByText('Customer reminders')).toBeVisible();
  await page.getByRole('button', { name: 'Change language' }).click();
  await expect(page.getByRole('heading', { name: 'आपकी गतिविधि एक नज़र में' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'चरण के अनुसार लीड' })).toBeVisible();
  for (const width of [375, 768, 1280, 1728]) {
    await page.setViewportSize({ width, height: 900 });
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth > innerWidth),
      `overflow at ${width}px`,
    ).toBe(false);
    const heading = await page
      .getByRole('heading', { name: 'आपकी गतिविधि एक नज़र में' })
      .boundingBox();
    const language = await page.getByRole('button', { name: 'भाषा बदलें' }).boundingBox();
    expect(heading).not.toBeNull();
    expect(language).not.toBeNull();
    expect(
      heading!.x + heading!.width <= language!.x ||
        heading!.y + heading!.height <= language!.y ||
        language!.y + language!.height <= heading!.y,
      `overlap at ${width}px`,
    ).toBe(true);
  }
  await page.locator('.partner-nav-link[href="/partner/overview"]').focus();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: 'Profile' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: 'Customers' })).toBeFocused();
});
