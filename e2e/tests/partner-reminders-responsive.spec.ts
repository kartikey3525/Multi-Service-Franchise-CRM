import { expect, test } from '@playwright/test';

test('partner reminders calendar is bilingual, keyboard accessible and responsive', async ({
  page,
}) => {
  const customer = { id: '507f1f77bcf86cd799439041', name: 'Synthetic Calendar Customer' };
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
  const reminder = {
    id: '507f1f77bcf86cd799439042',
    customerId: customer.id,
    customerName: customer.name,
    kind: 'return_due',
    dueOn: `${today}T00:00:00+05:30`,
    message: 'Synthetic filing follow-up',
    doneAt: null,
    notifiedAt: null,
  };
  await page.route('**/api/v1/auth/me', (route) =>
    route.fulfill({
      json: {
        user: {
          id: '507f1f77bcf86cd799439040',
          email: 'partner@example.test',
          name: 'Synthetic Partner',
          kind: 'partner',
          totpEnabled: false,
        },
        csrfToken: 'synthetic-csrf',
        permissions: ['customers.view', 'customers.manage'],
      },
    }),
  );
  await page.route('**/api/v1/customers', (route) =>
    route.fulfill({ json: { items: [customer] } }),
  );
  await page.route('**/api/v1/reminders**', async (route) => {
    if (
      route.request().method() === 'POST' &&
      new URL(route.request().url()).pathname.endsWith('/complete')
    )
      return route.fulfill({ json: { ...reminder, doneAt: '2026-12-01T10:00:00.000Z' } });
    if (route.request().method() === 'POST') return route.fulfill({ status: 201, json: reminder });
    return route.fulfill({ json: { items: [reminder] } });
  });
  await page.goto('/partner/reminders');
  await expect(page.getByRole('heading', { name: 'Reminders' })).toBeVisible();
  await expect(page.getByRole('listitem').getByText(customer.name)).toBeVisible();
  await page.getByLabel('Reminder type').fill('return_due');
  await page.getByLabel('Reminder note').fill('Synthetic filing follow-up');
  await page.getByRole('button', { name: 'Save reminder' }).click();
  await expect(page.getByRole('status')).toHaveText('Reminder saved.');
  await page.getByRole('button', { name: 'Change language' }).click();
  await expect(page.getByRole('heading', { name: 'रिमाइंडर', exact: true })).toBeVisible();
  await expect(page.getByLabel('ग्राहक')).toBeVisible();
  for (const width of [375, 768, 1280, 1728]) {
    await page.setViewportSize({ width, height: 900 });
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth > innerWidth),
      `overflow at ${width}px`,
    ).toBe(false);
    const heading = await page.getByRole('heading', { name: 'रिमाइंडर', exact: true }).boundingBox();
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
  await page.getByLabel('ग्राहक').focus();
  await page.keyboard.press('Tab');
  await expect(page.getByLabel('रिमाइंडर का प्रकार')).toBeFocused();
});
