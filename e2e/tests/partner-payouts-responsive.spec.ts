import { expect, test } from '@playwright/test';

async function assertLayout(page: import('@playwright/test').Page, width: number) {
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth > innerWidth),
    `overflow at ${width}`,
  ).toBe(false);
  const overlap = await page.evaluate(() => {
    const nodes = [...document.querySelectorAll('button,input,a')].filter(
      (node) => node.getBoundingClientRect().width > 0,
    );
    for (let i = 0; i < nodes.length; i += 1)
      for (let j = i + 1; j < nodes.length; j += 1) {
        const a = nodes[i]?.getBoundingClientRect();
        const b = nodes[j]?.getBoundingClientRect();
        if (
          a &&
          b &&
          a.left < b.right - 1 &&
          a.right > b.left + 1 &&
          a.top < b.bottom - 1 &&
          a.bottom > b.top + 1
        )
          return true;
      }
    return false;
  });
  expect(overlap, `interactive overlap at ${width}`).toBe(false);
}

test('partner payout request view is responsive, localized and default-deny', async ({ page }) => {
  await page.route('**/api/v1/auth/me', (route) =>
    route.fulfill({
      json: {
        user: {
          id: '507f1f77bcf86cd799439052',
          email: 'partner@example.test',
          name: 'Synthetic partner',
          kind: 'partner',
          totpEnabled: true,
        },
        csrfToken: 'synthetic-csrf',
        permissions: ['payouts.view', 'payouts.manage'],
      },
    }),
  );
  await page.route('**/api/v1/payout-requests', (route) =>
    route.fulfill({ status: 423, json: { code: 'PAYOUT_REQUESTS_CLOSED' } }),
  );
  await page.goto('/partner/payouts');
  await expect(page.getByRole('heading', { name: 'Payout requests' })).toBeVisible();
  await expect(
    page.getByText(
      'Approved commission and payout terms are required before requests can be submitted.',
    ),
  ).toBeVisible();
  await page.getByRole('button', { name: 'हिन्दी' }).click();
  await expect(page.getByRole('heading', { name: 'भुगतान अनुरोध' })).toBeVisible();
  await page.getByRole('link', { name: 'Northstar Franchise Desk' }).focus();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: 'Plans' })).toBeFocused();
  for (const width of [375, 768, 1280, 1728]) {
    await page.setViewportSize({ width, height: 900 });
    await assertLayout(page, width);
  }
});
