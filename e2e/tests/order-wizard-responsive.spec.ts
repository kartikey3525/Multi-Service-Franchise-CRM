import { expect, test } from '@playwright/test';

test('order wizard empty state stays clear, keyboard reachable and responsive', async ({
  page,
}) => {
  await page.route('**/api/v1/auth/me', async (route) => {
    await route.fulfill({
      json: {
        user: {
          id: 'synthetic-user',
          email: 'partner@example.test',
          name: 'Synthetic Partner',
          kind: 'partner',
          totpEnabled: false,
        },
        csrfToken: 'synthetic-csrf',
        permissions: ['orders.create', 'orders.view', 'customers.view'],
      },
    });
  });
  await page.route('**/api/v1/orders/drafts/options', async (route) => {
    await route.fulfill({ json: { services: [], customers: [] } });
  });

  await page.goto('/partner/orders/new');
  await expect(page.getByRole('heading', { name: 'Services are being reviewed' })).toBeVisible();
  await expect(page.getByText(/There are no services available for your plan yet/u)).toBeVisible();
  await expect(page.getByRole('link', { name: 'Back to your workspace' })).toBeVisible();
  await expect(page.getByRole('button', { name: /submit order|place order/iu })).toHaveCount(0);

  await page.getByLabel('Language').selectOption('hi');
  await expect(page.getByRole('heading', { name: 'सेवाओं की समीक्षा चल रही है' })).toBeVisible();
  await expect(page.getByText(/आपकी योजना के लिए अभी कोई सेवा उपलब्ध नहीं है/u)).toBeVisible();

  for (const width of [375, 768, 1280, 1728]) {
    await page.setViewportSize({ width, height: 900 });
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth,
    );
    expect(overflow, `horizontal overflow at ${width}px`).toBe(false);
    const title = await page.getByRole('heading', { name: 'सेवा ऑर्डर की तैयारी' }).boundingBox();
    const actions = await page.locator('.wizard-heading-actions').boundingBox();
    expect(title).not.toBeNull();
    expect(actions).not.toBeNull();
    expect(
      title!.x + title!.width <= actions!.x ||
        title!.y + title!.height <= actions!.y ||
        actions!.y + actions!.height <= title!.y,
      `wizard heading overlaps controls at ${width}px`,
    ).toBe(true);
  }

  await page.setViewportSize({ width: 1280, height: 900 });
  await page.locator('#wizard-locale').focus();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: 'ग्राहक प्रबंधित करें' })).toBeFocused();
});

test('order wizard explains the closed submission gate without offering a workaround', async ({
  page,
}) => {
  await page.route('**/api/v1/auth/me', async (route) => {
    await route.fulfill({
      json: {
        user: {
          id: 'synthetic-user',
          email: 'partner@example.test',
          name: 'Synthetic Partner',
          kind: 'partner',
          totpEnabled: false,
        },
        csrfToken: 'synthetic-csrf',
        permissions: ['orders.create', 'orders.view', 'customers.view'],
      },
    });
  });
  await page.route('**/api/v1/orders/drafts/options', async (route) => {
    await route.fulfill({
      json: {
        services: [
          {
            id: '507f1f77bcf86cd799439012',
            name: 'Synthetic reviewed service',
            description: 'Fixture only',
            pricePaise: 12_345,
            gstRateBp: 1_800,
            gstPaise: 2_222,
            totalPaise: 14_567,
            tatHours: 24,
            form: {
              version: 1,
              schema: { sections: [{ id: 'main', title: 'Details', fields: [] }] },
            },
            documents: [],
          },
        ],
        customers: [
          { id: '507f1f77bcf86cd799439013', name: 'Synthetic customer', businessName: null },
        ],
      },
    });
  });
  await page.route('**/api/v1/orders/drafts', async (route) => {
    if (route.request().method() !== 'POST') return route.continue();
    const body = route.request().postDataJSON() as Record<string, unknown>;
    await route.fulfill({
      json: {
        ...body,
        id: '507f1f77bcf86cd799439014',
        pricePaise: 12_345,
        gstPaise: 2_222,
        totalPaise: 14_567,
        documents: [],
      },
    });
  });
  await page.route('**/api/v1/orders/drafts/*', async (route) => {
    if (route.request().method() !== 'PUT') return route.fallback();
    const body = route.request().postDataJSON() as Record<string, unknown>;
    await route.fulfill({
      json: {
        ...body,
        id: '507f1f77bcf86cd799439014',
        pricePaise: 12_345,
        gstPaise: 2_222,
        totalPaise: 14_567,
        documents: [],
      },
    });
  });
  let submitIntercepted = false;
  await page.route('**/submit', async (route) => {
    submitIntercepted = true;
    await route.fulfill({ status: 423, json: { code: 'ORDER_SUBMISSION_CLOSED' } });
  });

  await page.goto('/partner/orders/new');
  await page.getByRole('button', { name: /Synthetic reviewed service/u }).click();
  await page.getByLabel('Customer').selectOption('507f1f77bcf86cd799439013');
  await expect(page.getByText('Saved just now', { exact: true })).toBeVisible();
  for (let index = 0; index < 3; index += 1) {
    await page.locator('.wizard-actions').getByRole('button', { name: 'Continue' }).click();
  }
  const submitButton = page.getByRole('button', { name: 'Submit request' });
  await expect(submitButton).toBeVisible();
  await submitButton.click();
  await expect.poll(() => submitIntercepted).toBe(true);
  await expect(page.getByText(/Submission isn't open yet/u)).toBeVisible();
  await expect(
    page.getByRole('link', { name: /purchase|contact support|request access/iu }),
  ).toHaveCount(0);

  for (const width of [375, 768, 1280, 1728]) {
    await page.setViewportSize({ width, height: 900 });
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth),
      `horizontal overflow at ${width}px`,
    ).toBe(false);
  }

  await page.getByLabel('Language').selectOption('hi');
  await expect(page.getByText(/अभी अनुरोध जमा करने की सुविधा उपलब्ध नहीं है/u)).toBeVisible();
});
