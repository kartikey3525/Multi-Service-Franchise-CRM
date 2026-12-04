import { expect, test } from '@playwright/test';

test('partner notification inbox is localized, readable and responsive', async ({ page }) => {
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
        permissions: ['orders.view'],
      },
    }),
  );
  let read = false;
  let enabled = true;
  await page.route('**/api/v1/notification-centre/unread', (route) =>
    route.fulfill({ json: { unread: read ? 0 : 1 } }),
  );
  await page.route('**/api/v1/notification-centre/preferences', (route) =>
    route.fulfill({ json: { orders: enabled, support: true, kyc: true, payouts: true } }),
  );
  await page.route('**/api/v1/notification-centre/preferences/orders', async (route) => {
    enabled = route.request().postDataJSON().enabled;
    await route.fulfill({ status: 204 });
  });
  await page.route('**/api/v1/notification-centre', (route) =>
    route.fulfill({
      json: {
        unread: read ? 0 : 1,
        items: [
          {
            source: 'orders',
            id: '507f1f77bcf86cd799439020',
            orderId: '507f1f77bcf86cd799439021',
            orderNumber: 'SYN-ORDER-01',
            eventType: 'order_complete',
            status: 'completed',
            title: 'Order completed',
            message: 'Order SYN-ORDER-01 is complete.',
            readAt: read ? '2026-11-30T09:00:00.000Z' : null,
            createdAt: '2026-11-30T08:00:00.000Z',
            href: '/orders/507f1f77bcf86cd799439021',
          },
        ],
      },
    }),
  );
  await page.route('**/api/v1/notification-centre/read', async (route) => {
    read = true;
    await route.fulfill({ status: 204 });
  });
  await page.goto('/partner/notifications');
  await expect(page.getByRole('heading', { name: 'Notifications', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Order completed' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Notifications · 1 unread' })).toBeVisible();
  await page.getByRole('checkbox', { name: 'Order updates' }).uncheck();
  await expect(page.getByText('Email preference saved')).toBeVisible();
  await page.reload();
  await expect(page.getByRole('checkbox', { name: 'Order updates' })).not.toBeChecked();
  await page.getByLabel('Language').selectOption('hi');
  await expect(page.getByRole('heading', { name: 'सूचनाएँ', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'ऑर्डर पूरा हुआ' })).toBeVisible();
  await page.getByRole('button', { name: 'दिख रही सूचनाओं को पढ़ा हुआ चिह्नित करें' }).click();
  await expect(page.getByText('नई')).toHaveCount(0);
  for (const width of [375, 768, 1280, 1728]) {
    await page.setViewportSize({ width, height: 900 });
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth > innerWidth),
      `overflow at ${width}px`,
    ).toBe(false);
    const title = await page.getByRole('heading', { name: 'ऑर्डर पूरा हुआ' }).boundingBox();
    const action = await page.getByRole('link', { name: 'ऑर्डर देखें' }).boundingBox();
    expect(title).not.toBeNull();
    expect(action).not.toBeNull();
    expect(
      title!.x + title!.width <= action!.x ||
        title!.y + title!.height <= action!.y ||
        action!.y + action!.height <= title!.y,
      `overlap at ${width}px`,
    ).toBe(true);
  }
  await page.getByLabel('भाषा').focus();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: 'ऑर्डर देखें' })).toBeFocused();
});

test('admin order notification template editor supports an empty safe state', async ({ page }) => {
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
        permissions: ['settings.manage'],
      },
    }),
  );
  await page.route('**/api/v1/admin/order-notification-templates', (route) =>
    route.fulfill({
      json: {
        items: [
          {
            key: 'order_complete',
            subject: 'Order {{orderNumber}}',
            body: 'Status {{status}}',
            inAppTitle: 'Complete',
            inAppBody: '{{orderNumber}} done',
            enabled: false,
          },
        ],
      },
    }),
  );
  await page.goto('/admin/notification-templates');
  await expect(page.getByRole('heading', { name: 'Order notification templates' })).toBeVisible();
  await expect(page.getByLabel('Email subject')).toHaveValue('Order {{orderNumber}}');
  for (const width of [375, 768, 1280, 1728]) {
    await page.setViewportSize({ width, height: 900 });
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth > innerWidth),
      `overflow at ${width}px`,
    ).toBe(false);
  }
});
