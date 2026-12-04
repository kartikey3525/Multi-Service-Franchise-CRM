import { expect, test } from '@playwright/test';

for (const area of ['admin', 'partner'] as const) {
  test(`${area} ticket workspace handles approval gates and responsive layouts`, async ({
    page,
  }) => {
    await page.route('**/api/v1/auth/me', (route) =>
      route.fulfill({
        json: {
          user: { id: '507f1f77bcf86cd799439011', kind: area, totpEnabled: true },
          csrfToken: 'synthetic-csrf',
          permissions: ['support.view', 'support.manage'],
        },
      }),
    );
    let closed = true;
    await page.route(/\/api\/v1\/(?:admin\/)?tickets\?/u, (route) =>
      route.fulfill(
        closed
          ? { status: 423, json: { code: 'SUPPORT_CLOSED' } }
          : { json: { items: [], categories: ['synthetic'], orders: [], agents: [], notices: [] } },
      ),
    );
    await page.goto('/' + area + '/tickets');
    await expect(page.getByRole('heading', { name: 'Support is unavailable' })).toBeVisible();
    await expect(page.getByLabel('Subject')).toHaveCount(0);
    closed = false;
    await page.reload();
    await expect(page.getByText('No tickets match this view.')).toBeVisible();
    const toggle = page.getByRole('button', { name: 'Change language' });
    await toggle.focus();
    await page.keyboard.press('Tab');
    await expect(page.getByLabel('Status', { exact: true })).toBeFocused();
    for (const locale of ['en', 'hi']) {
      if (locale === 'hi') {
        await toggle.click();
        await expect(
          page.getByRole('heading', { name: area === 'partner' ? 'सहायता टिकट' : 'सहायता कतार' }),
        ).toBeVisible();
      }
      for (const width of [375, 768, 1280, 1728]) {
        await page.setViewportSize({ width, height: 900 });
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
          width,
        );
        const panels = await page.locator('.support-panel').all();
        const [left, right] = await Promise.all(panels.map((panel) => panel.boundingBox()));
        expect(
          left && right && (left.x + left.width <= right.x || left.y + left.height <= right.y),
        ).toBeTruthy();
      }
    }
  });
}

test('partner can file a ticket and view its linked order and message', async ({ page }) => {
  const id = 'a'.repeat(64);
  await page.route('**/api/v1/auth/me', (route) =>
    route.fulfill({
      json: {
        user: { id: '507f1f77bcf86cd799439011', kind: 'partner' },
        csrfToken: 'synthetic-csrf',
        permissions: ['support.view', 'support.manage'],
      },
    }),
  );
  await page.route(/\/api\/v1\/tickets(?:\?|$)/u, async (route) => {
    if (route.request().method() === 'POST') {
      expect(route.request().headers()['idempotency-key']).toBeTruthy();
      expect(route.request().postDataJSON()).toMatchObject({
        category: 'synthetic',
        orderId: '507f1f77bcf86cd799439012',
        body: 'Synthetic support request',
      });
      await route.fulfill({ json: { id, uploads: [], expiredUpload: false } });
    } else
      await route.fulfill({
        json: {
          items: [],
          categories: ['synthetic'],
          agents: [],
          notices: [],
          orders: [{ id: '507f1f77bcf86cd799439012', number: 'SYN-ORDER-01' }],
        },
      });
  });
  await page.route('**/api/v1/tickets/' + id + '?*', (route) =>
    route.fulfill({
      json: {
        id,
        subject: 'Synthetic ticket',
        status: 'open',
        slaDueAt: '2026-12-03T10:00:00Z',
        order: { number: 'SYN-ORDER-01' },
        messages: [
          {
            id: 'b'.repeat(64),
            authorKind: 'partner',
            body: 'Synthetic support request',
            createdAt: '2026-12-03T09:00:00Z',
            attachments: [],
          },
        ],
      },
    }),
  );
  await page.goto('/partner/tickets');
  await page.getByLabel('Category').selectOption('synthetic');
  await page.getByLabel('Subject').fill('Synthetic ticket');
  await page.getByLabel('Linked order (optional)').selectOption({ label: 'SYN-ORDER-01' });
  await page.getByLabel('Message', { exact: true }).fill('Synthetic support request');
  await page.getByRole('button', { name: 'Send' }).click();
  await expect(page.getByRole('heading', { name: 'Synthetic ticket' })).toBeVisible();
  await expect(page.getByText('Synthetic support request')).toBeVisible();
});
