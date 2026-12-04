import { expect, test } from '@playwright/test';

test('partner lead pipeline handles filters, stages, activities and locale expansion responsively', async ({
  page,
}) => {
  let stage: 'new' | 'contacted' | 'qualified' | 'won' | 'lost' = 'new';
  const lead = {
    id: '507f1f77bcf86cd799439031',
    name: 'Synthetic Prospect',
    mobile: '+919000000001',
    email: null,
    source: 'manual',
    stage,
    ownerUserId: '507f1f77bcf86cd799439032',
    nextFollowupAt: '2026-12-10T12:00:00.000Z',
    notes: null,
    customerId: null,
  };
  let converted = false;
  await page.route('**/api/v1/auth/me', (route) =>
    route.fulfill({
      json: {
        user: {
          id: '507f1f77bcf86cd799439030',
          email: 'partner@example.test',
          name: 'Synthetic Partner',
          kind: 'partner',
          totpEnabled: false,
        },
        csrfToken: 'synthetic-csrf',
        permissions: ['leads.view', 'leads.manage'],
      },
    }),
  );
  await page.route('**/api/v1/leads**', async (route) => {
    const url = new URL(route.request().url());
    const method = route.request().method();
    if (url.pathname.endsWith('/leads/staff'))
      return route.fulfill({
        json: { items: [{ id: lead.ownerUserId, name: 'Synthetic Staff' }] },
      });
    if (url.pathname.endsWith('/activities')) {
      if (method === 'POST')
        return route.fulfill({
          status: 201,
          json: {
            id: 'activity-1',
            type: 'call',
            note: 'Synthetic follow-up',
            at: '2026-12-01T10:00:00.000Z',
          },
        });
      return route.fulfill({
        json: {
          items: [
            {
              id: 'activity-1',
              type: 'call',
              note: 'Synthetic follow-up',
              at: '2026-12-01T10:00:00.000Z',
            },
          ],
        },
      });
    }
    if (url.pathname.endsWith('/convert') && method === 'POST') {
      converted = true;
      stage = 'won';
      return route.fulfill({
        json: {
          leadId: lead.id,
          customer: {
            id: '507f1f77bcf86cd799439033',
            name: lead.name,
            mobile: lead.mobile,
            email: lead.email,
          },
        },
      });
    }
    if (method === 'PATCH') {
      stage = (route.request().postDataJSON() as { stage: typeof stage }).stage;
      return route.fulfill({ json: { ...lead, stage } });
    }
    if (method === 'POST') return route.fulfill({ status: 201, json: lead });
    return route.fulfill({
      json: {
        items:
          stage === 'new' || stage === 'qualified' || stage === 'won'
            ? [{ ...lead, stage, customerId: converted ? '507f1f77bcf86cd799439033' : null }]
            : [],
      },
    });
  });
  await page.goto('/partner/leads');
  await expect(page.getByRole('heading', { name: 'Leads' })).toBeVisible();
  await expect(page.getByText('Synthetic Prospect')).toBeVisible();
  await page.getByLabel('All stages: Synthetic Prospect').selectOption('qualified');
  await expect(page.getByRole('region', { name: 'Qualified (1)' })).toBeVisible();
  await page
    .getByRole('button', { name: 'Synthetic Prospect +919000000001 Synthetic Staff' })
    .click();
  await expect(page.getByRole('heading', { name: 'Activity: Synthetic Prospect' })).toBeVisible();
  await page.getByLabel('Activity type').selectOption('call');
  await page.getByLabel('Private activity note').fill('Synthetic follow-up');
  await page.getByRole('button', { name: 'Add activity' }).click();
  await expect(page.getByText('Synthetic follow-up')).toBeVisible();
  await page.getByRole('button', { name: 'Convert to customer' }).click();
  await expect(page.getByRole('status')).toHaveText('Lead converted to a customer.');
  await expect(page.getByRole('button', { name: 'Convert to customer' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Change language' }).click();
  await expect(page.getByRole('heading', { name: 'संभावित ग्राहक' })).toBeVisible();
  await expect(page.getByLabel('नाम')).toBeVisible();
  for (const width of [375, 768, 1280, 1728]) {
    await page.setViewportSize({ width, height: 900 });
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth > innerWidth),
      `overflow at ${width}px`,
    ).toBe(false);
    const title = await page.getByRole('heading', { name: 'संभावित ग्राहक' }).boundingBox();
    const language = await page.getByRole('button', { name: 'भाषा बदलें' }).boundingBox();
    expect(title).not.toBeNull();
    expect(language).not.toBeNull();
    expect(
      title!.x + title!.width <= language!.x ||
        title!.y + title!.height <= language!.y ||
        language!.y + language!.height <= title!.y,
      `overlap at ${width}px`,
    ).toBe(true);
  }
  await page.getByLabel('नाम').focus();
  await page.keyboard.press('Tab');
  await expect(page.getByLabel('मोबाइल')).toBeFocused();
});
