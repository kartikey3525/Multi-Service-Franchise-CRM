import { expect, test } from '@playwright/test';

const widths = [375, 768, 1280, 1728];

test('recurrence settings stay default-closed, bilingual and usable at every width', async ({
  page,
}) => {
  const serviceId = '507f1f77bcf86cd799439011';
  await page.route('**/api/v1/auth/me', (route) =>
    route.fulfill({
      json: {
        user: {
          id: '507f1f77bcf86cd799439010',
          email: 'admin@example.test',
          name: 'SYNTHETIC- Admin',
          kind: 'admin',
          totpEnabled: true,
        },
        csrfToken: 'synthetic-csrf',
        permissions: ['settings.manage'],
      },
    }),
  );
  await page.route('**/api/v1/admin/crm/recurrence**', (route) =>
    route.fulfill({
      json: {
        items: [
          {
            serviceId,
            key: 'synthetic_service',
            name: 'SYNTHETIC- Service',
            serviceActive: false,
            recurring: false,
            cadence: null,
            handoffMode: 'reminder',
            leadTimeDays: 0,
            approved: false,
            approvedAt: null,
          },
        ],
      },
    }),
  );
  await page.goto('/admin/crm/recurrence');
  await expect(page.getByRole('heading', { name: 'Recurring service handoffs' })).toBeVisible();
  await expect(page.getByText('Recurrence is closed by default')).toBeVisible();
  await expect(page.getByText('This service is not orderable.')).toBeVisible();
  await page.getByLabel('Change language').click();
  await expect(page.getByRole('heading', { name: 'दोहराई जाने वाली सेवा' })).toBeVisible();
  await expect(page.getByRole('spinbutton', { name: 'हर' })).toBeVisible();
  for (const width of widths) {
    await page.setViewportSize({ width, height: 900 });
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth > innerWidth),
      `overflow at ${width}px`,
    ).toBe(false);
    const heading = await page.getByRole('heading', { name: 'दोहराई जाने वाली सेवा' }).boundingBox();
    const language = await page.getByRole('button', { name: 'भाषा बदलें' }).boundingBox();
    expect(heading).not.toBeNull();
    expect(language).not.toBeNull();
    expect(
      heading!.x + heading!.width <= language!.x ||
        heading!.y + heading!.height <= language!.y ||
        language!.y + language!.height <= heading!.y,
      `header overlap at ${width}px`,
    ).toBe(true);
  }
  await page.getByRole('spinbutton', { name: 'हर' }).focus();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('combobox', { name: 'इकाई' })).toBeFocused();
});
