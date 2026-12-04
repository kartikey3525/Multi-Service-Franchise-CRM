import { expect, test } from '@playwright/test';

const widths = [375, 768, 1280, 1728];

async function assertNoOverflow(page: import('@playwright/test').Page) {
  for (const width of widths) {
    await page.setViewportSize({ width, height: 900 });
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth > innerWidth),
      `horizontal overflow at ${width}px`,
    ).toBe(false);
    const overlaps = await page.evaluate(() => {
      const controls = [...document.querySelectorAll('a, button, input, select, textarea')].filter(
        (element) => {
          const box = element.getBoundingClientRect();
          return (
            box.width > 0 && box.height > 0 && getComputedStyle(element).visibility !== 'hidden'
          );
        },
      );
      return controls.flatMap((first, index) =>
        controls.slice(index + 1).flatMap((second) => {
          if (first.contains(second) || second.contains(first)) return [];
          const a = first.getBoundingClientRect();
          const b = second.getBoundingClientRect();
          return a.left < b.right - 1 &&
            a.right > b.left + 1 &&
            a.top < b.bottom - 1 &&
            a.bottom > b.top + 1
            ? [`${first.tagName} overlaps ${second.tagName}`]
            : [];
        }),
      );
    });
    expect(overlaps, `interactive overlap at ${width}px`).toEqual([]);
  }
}

test('public homepage and discovery pages stay clear and responsive', async ({ page }) => {
  await page.route('**/api/v1/plans', (route) => route.fulfill({ json: { items: [] } }));
  await page.goto('/');
  await expect(page).toHaveTitle('Northstar Franchise Desk — Partner operations');
  await expect(
    page.getByRole('heading', { name: 'Build your local business service network' }),
  ).toBeVisible();
  await expect(page.getByRole('link', { name: 'Apply to become a partner' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Explore service availability' })).toBeVisible();
  await expect(
    page
      .getByRole('complementary', { name: 'How the workspace is organized' })
      .getByRole('list')
      .getByRole('listitem'),
  ).toHaveCount(3);
  await assertNoOverflow(page);

  await page.setViewportSize({ width: 1280, height: 900 });
  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: 'Northstar Franchise Desk' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: 'Plans', exact: true })).toBeFocused();
  await page.getByRole('link', { name: 'Services', exact: true }).click();
  await expect(
    page.getByRole('heading', { name: 'Services for your partner workspace' }),
  ).toBeVisible();
  await expect(page).toHaveTitle('Services — Northstar Franchise Desk');
  await expect(page.getByRole('note', { name: 'Catalogue review in progress' })).toBeVisible();
  await expect(page.getByText('Not published', { exact: true })).toBeVisible();
  await expect(page.getByText(/The catalogue is being reviewed/u)).toBeVisible();
  await assertNoOverflow(page);
  await page.getByRole('link', { name: 'Plans', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Partner plans' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Plans are being reviewed' })).toBeVisible();
  await expect(page).toHaveTitle('Partner plans — Northstar Franchise Desk');
  await assertNoOverflow(page);
});

test('partner order detail keeps the timeline and private document action readable', async ({
  page,
}) => {
  await page.route('**/api/v1/auth/me', (route) =>
    route.fulfill({
      json: {
        user: {
          id: 'synthetic-user',
          email: 'partner@example.test',
          name: 'Synthetic Partner',
          kind: 'partner',
          totpEnabled: false,
        },
        csrfToken: 'synthetic-csrf',
        permissions: ['orders.view', 'orders.create'],
      },
    }),
  );
  await page.route('**/api/v1/orders/507f1f77bcf86cd799439011', (route) =>
    route.fulfill({
      json: {
        order: {
          id: '507f1f77bcf86cd799439011',
          number: 'SYN-ORDER-1',
          status: 'query',
          partnerRef: '00000001',
          customerRef: '00000002',
          serviceRef: '00000003',
          pricePaise: 10000,
          gstPaise: 1800,
          customerFeePaise: 0,
          submittedAt: '2026-11-28T10:00:00.000Z',
          completedAt: null,
          slaDueAt: '2026-11-29T10:00:00.000Z',
          slaPausedTotalSubmittedSec: 0,
          documents: [
            {
              id: '507f1f77bcf86cd799439012',
              purpose: 'input',
              documentType: 'Synthetic attachment',
              contentType: 'application/pdf',
              size: 1024,
              status: 'uploaded',
            },
          ],
          queries: [
            {
              id: '507f1f77bcf86cd799439013',
              reason: 'Synthetic clarification',
              dueAt: '2026-11-29T10:00:00.000Z',
              openedAt: '2026-11-28T11:00:00.000Z',
              answeredAt: null,
              answer: null,
              documentIds: [],
            },
          ],
        },
        timeline: [
          {
            id: 'event-1',
            actorKind: 'partner',
            eventType: 'submitted',
            fromStatus: null,
            toStatus: 'submitted',
            occurredAt: '2026-11-28T10:00:00.000Z',
          },
        ],
      },
    }),
  );
  await page.goto('/partner/orders/507f1f77bcf86cd799439011');
  await expect(page.getByRole('heading', { name: 'SYN-ORDER-1' })).toBeVisible();
  await expect(page).toHaveTitle('Order details — Northstar Franchise Desk');
  await expect(page.getByRole('heading', { name: 'Timeline' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Questions' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Download' })).toBeVisible();
  await assertNoOverflow(page);
});

test('approved synthetic order detail exposes a gated private upload and confirms completion', async ({
  page,
}) => {
  const id = '507f1f77bcf86cd799439021';
  await page.route('**/api/v1/auth/me', (route) =>
    route.fulfill({
      json: {
        user: {
          id: 'synthetic-user',
          email: 'partner@example.test',
          name: 'Synthetic Partner',
          kind: 'partner',
          totpEnabled: false,
        },
        csrfToken: 'synthetic-csrf',
        permissions: ['orders.view', 'orders.create'],
      },
    }),
  );
  const detail = () => ({
    order: {
      id,
      number: 'SYN-ORDER-2',
      status: 'query',
      uploadPurpose: 'query_answer',
      partnerRef: '00000001',
      customerRef: '00000002',
      serviceRef: '00000003',
      pricePaise: 10000,
      gstPaise: 1800,
      customerFeePaise: 0,
      submittedAt: '2026-11-28T10:00:00.000Z',
      completedAt: null,
      slaDueAt: '2026-11-29T10:00:00.000Z',
      slaPausedTotalSubmittedSec: 0,
      documents: [],
      queries: [
        {
          id: 'query-1',
          reason: 'Synthetic clarification',
          dueAt: '2026-11-29T10:00:00.000Z',
          openedAt: '2026-11-28T11:00:00.000Z',
          answeredAt: null,
          answer: null,
          documentIds: [],
        },
      ],
    },
    timeline: [
      {
        id: 'event-1',
        actorKind: 'admin',
        eventType: 'order_query_raised',
        fromStatus: 'in_process',
        toStatus: 'query',
        occurredAt: '2026-11-28T11:00:00.000Z',
      },
    ],
  });
  await page.route(`**/api/v1/orders/${id}`, (route) => route.fulfill({ json: detail() }));
  await page.route(`**/api/v1/orders/${id}/documents`, (route) =>
    route.fulfill({
      status: 201,
      json: {
        id: '507f1f77bcf86cd799439022',
        url: 'http://storage.test/private-upload?signature=synthetic',
      },
    }),
  );
  await page.route('http://storage.test/private-upload**', (route) =>
    route.fulfill({ status: 200 }),
  );
  await page.route(`**/api/v1/orders/${id}/documents/507f1f77bcf86cd799439022/complete`, (route) =>
    route.fulfill({ json: { completed: true } }),
  );

  await page.goto(`/partner/orders/${id}`);
  await expect(page.getByRole('heading', { name: 'SYN-ORDER-2' })).toBeVisible();
  await page.getByLabel('Document type').fill('Synthetic reply attachment');
  await page.getByLabel(/Choose a PDF/u).setInputFiles({
    name: 'synthetic.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from('%PDF-1.4 synthetic fixture'),
  });
  await page.getByLabel('Document type').focus();
  await page.keyboard.press('Tab');
  await expect(page.getByLabel(/Choose a PDF/u)).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'Upload document' })).toBeFocused();
  await page.getByRole('button', { name: 'Upload document' }).click();
  await expect(
    page.getByRole('status').filter({ hasText: 'Private document uploaded.' }),
  ).toBeVisible();
  await assertNoOverflow(page);
});

test('customer status page is private, localized, and responsive', async ({ page }) => {
  const token = 'S'.repeat(43);
  const requestBodies: unknown[] = [];
  await page.route('**/api/v1/public/order-status/view', async (route) => {
    requestBodies.push(route.request().postDataJSON());
    await route.fulfill({
      json: {
        order: { reference: 'SYN-ORDER-STATUS-1', status: 'in_process' },
        timeline: [
          { event: 'submitted', occurredAt: '2026-11-28T10:00:00.000Z' },
          { event: 'order_start', occurredAt: '2026-11-28T11:00:00.000Z' },
        ],
        outputs: [
          {
            id: '507f1f77bcf86cd799439012',
            type: 'Synthetic deliverable',
            contentType: 'application/pdf',
            size: 2048,
          },
        ],
      },
    });
  });
  await page.route('**/api/v1/public/order-status/documents/**/url', async (route) => {
    requestBodies.push(route.request().postDataJSON());
    await route.fulfill({
      json: { url: 'http://127.0.0.1:8080/synthetic-output?signature=short' },
    });
  });
  await page.route('**/synthetic-output?signature=short', (route) =>
    route.fulfill({ contentType: 'application/pdf', body: '%PDF synthetic fixture' }),
  );

  await page.goto(`/status#${token}`);
  await expect(page).toHaveTitle('Customer order status — Northstar Franchise Desk');
  await expect(page.getByRole('heading', { name: 'Your service request' })).toBeVisible();
  await expect(page.getByText('SYN-ORDER-STATUS-1')).toBeVisible();
  await expect(page.getByText('In progress')).toBeVisible();
  await expect(page.getByText('Synthetic deliverable')).toBeVisible();
  await expect(page).toHaveURL(/\/status$/u);
  expect(requestBodies).toEqual([{ token }]);

  await page.keyboard.press('Tab');
  await expect(page.getByLabel('Language')).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'Download' })).toBeFocused();
  for (const width of widths) {
    await page.setViewportSize({ width, height: 900 });
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth > innerWidth),
      `customer page horizontal overflow at ${width}px`,
    ).toBe(false);
    const [timeline, files] = await Promise.all([
      page.getByRole('heading', { name: 'Updates' }).boundingBox(),
      page.getByRole('heading', { name: 'Available files' }).boundingBox(),
    ]);
    expect(timeline).not.toBeNull();
    expect(files).not.toBeNull();
    if (width > 760) expect(timeline!.x + timeline!.width).toBeLessThanOrEqual(files!.x + 1);
  }
  await page.getByLabel('Language').selectOption('hi');
  await expect(page.getByRole('heading', { name: 'आपका सेवा अनुरोध' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'उपलब्ध फ़ाइलें' })).toBeVisible();
  const downloadRequest = page.waitForRequest('**/api/v1/public/order-status/documents/**/url');
  await page.getByRole('button', { name: 'डाउनलोड' }).click();
  expect((await downloadRequest).postDataJSON()).toEqual({ token });
});

test('customer status page gives the same safe state for missing and unavailable links', async ({
  page,
}) => {
  await page.route('**/api/v1/public/order-status/view', (route) =>
    route.fulfill({ status: 404, json: { code: 'STATUS_NOT_AVAILABLE' } }),
  );
  await page.goto(`/status#${'R'.repeat(43)}`);
  await expect(
    page.getByRole('heading', { name: 'This status link is unavailable' }),
  ).toBeVisible();
  await expect(page).toHaveURL(/\/status$/u);
  await expect(page.getByText(/Contact the partner who shared it/u)).toBeVisible();
});

test('partner can choose shared outputs and rotate or revoke a status link', async ({ page }) => {
  const id = '507f1f77bcf86cd799439031';
  const outputId = '507f1f77bcf86cd799439032';
  await page.route('**/api/v1/auth/me', (route) =>
    route.fulfill({
      json: {
        user: {
          id: 'synthetic-user',
          email: 'partner@example.test',
          name: 'Synthetic Partner',
          kind: 'partner',
          totpEnabled: false,
        },
        csrfToken: 'synthetic-csrf',
        permissions: ['orders.view', 'orders.create', 'orders.status_link.manage'],
      },
    }),
  );
  await page.route(`**/api/v1/orders/${id}`, (route) =>
    route.fulfill({
      json: {
        order: {
          id,
          number: 'SYN-ORDER-LINK-1',
          status: 'completed',
          uploadPurpose: null,
          partnerRef: '00000001',
          customerRef: '00000002',
          serviceRef: '00000003',
          pricePaise: 0,
          gstPaise: 0,
          customerFeePaise: 0,
          submittedAt: '2026-11-28T10:00:00.000Z',
          completedAt: '2026-11-28T11:00:00.000Z',
          slaDueAt: null,
          slaPausedTotalSubmittedSec: 0,
          documents: [
            {
              id: outputId,
              purpose: 'output',
              documentType: 'Synthetic final document',
              contentType: 'application/pdf',
              size: 2048,
              status: 'uploaded',
            },
          ],
          queries: [],
        },
        timeline: [],
      },
    }),
  );
  await page.route(`**/api/v1/orders/${id}/customer-status-link`, (route) => {
    if (route.request().method() === 'GET')
      return route.fulfill({ json: { kind: 'available', link: null } });
    return route.fulfill({
      status: 201,
      json: {
        kind: 'generated',
        url: `http://localhost:8080/status#${'T'.repeat(43)}`,
        expiresAt: '2026-12-01T00:00:00.000Z',
        generation: 1,
        sharedOutputCount: 1,
      },
    });
  });
  await page.route(`**/api/v1/orders/${id}/customer-status-link/revoke`, (route) =>
    route.fulfill({ json: { kind: 'revoked' } }),
  );

  await page.goto(`/partner/orders/${id}`);
  await expect(page.getByRole('heading', { name: 'Share a status link' })).toBeVisible();
  await expect(page.getByLabel('Synthetic final document')).not.toBeChecked();
  await page.getByLabel('Synthetic final document').check();
  await page.getByRole('button', { name: 'Generate new link' }).focus();
  await expect(page.getByRole('button', { name: 'Generate new link' })).toBeFocused();
  await page.getByRole('button', { name: 'Generate new link' }).click();
  await expect(page.getByText(/Copy this link now/u)).toBeVisible();
  await expect(page.getByText(new RegExp(`${'T'.repeat(43)}$`, 'u'))).toBeVisible();
  for (const width of widths) {
    await page.setViewportSize({ width, height: 900 });
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth > innerWidth),
      `partner status link overflow at ${width}px`,
    ).toBe(false);
  }
  await page.getByRole('button', { name: 'Revoke link' }).click();
  await expect(
    page.getByText('The customer will lose access as soon as this link is revoked.'),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Confirm revoke' }).click();
  await expect(page.getByText('Customer access has been revoked.')).toBeVisible();
});

test('admin order detail separates the queue context from the safe event timeline', async ({
  page,
}) => {
  const id = '507f1f77bcf86cd799439031';
  await page.route('**/api/v1/auth/me', (route) =>
    route.fulfill({
      json: {
        user: {
          id: 'synthetic-admin',
          email: 'admin@example.test',
          name: 'Synthetic Admin',
          kind: 'admin',
          totpEnabled: true,
        },
        csrfToken: 'synthetic-csrf',
        permissions: ['orders.view'],
      },
    }),
  );
  await page.route(`**/api/v1/admin/orders/${id}`, (route) =>
    route.fulfill({
      json: {
        order: {
          id,
          number: 'SYN-ADMIN-ORDER',
          status: 'submitted',
          uploadPurpose: null,
          partnerRef: 'ABC12345',
          customerRef: 'CDE23456',
          serviceRef: 'EFG34567',
          pricePaise: 12000,
          gstPaise: 2160,
          customerFeePaise: 0,
          submittedAt: '2026-11-28T10:00:00.000Z',
          completedAt: null,
          slaDueAt: '2026-11-30T10:00:00.000Z',
          slaPausedTotalSubmittedSec: 0,
          documents: [],
          queries: [],
        },
        timeline: [
          {
            id: 'event-admin-1',
            actorKind: 'partner',
            eventType: 'submitted',
            fromStatus: null,
            toStatus: 'submitted',
            occurredAt: '2026-11-28T10:00:00.000Z',
          },
        ],
      },
    }),
  );
  await page.goto(`/admin/orders/${id}`);
  await expect(page.getByRole('heading', { name: 'SYN-ADMIN-ORDER' })).toBeVisible();
  await expect(page.getByText('ABC12345')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Back to order queue' })).toHaveAttribute(
    'href',
    '/admin/orders',
  );
  await expect(page.getByRole('heading', { name: 'Timeline' })).toBeVisible();
  await assertNoOverflow(page);
});

test('admin refund confirmation stays clear at every width and reports the completed reversal', async ({
  page,
}) => {
  const id = '507f1f77bcf86cd799439041';
  let status = 'completed';
  await page.route('**/api/v1/auth/me', (route) =>
    route.fulfill({
      json: {
        user: {
          id: 'synthetic-finance-admin',
          email: 'finance@example.test',
          name: 'Synthetic Finance Admin',
          kind: 'admin',
          totpEnabled: true,
        },
        csrfToken: 'synthetic-csrf',
        permissions: ['orders.view', 'orders.refund'],
      },
    }),
  );
  await page.route(`**/api/v1/admin/orders/${id}`, (route) =>
    route.fulfill({
      json: {
        order: {
          id,
          number: 'SYN-REFUND-ORDER',
          status,
          uploadPurpose: null,
          partnerRef: 'SYN-PARTNER',
          customerRef: 'SYN-CUSTOMER',
          serviceRef: 'SYN-SERVICE',
          pricePaise: 12000,
          gstPaise: 0,
          customerFeePaise: 0,
          submittedAt: '2026-11-29T10:00:00.000Z',
          completedAt: '2026-11-30T10:00:00.000Z',
          slaDueAt: null,
          slaPausedTotalSubmittedSec: 0,
          documents: [],
          queries: [],
        },
        timeline: [],
      },
    }),
  );
  await page.route(`**/api/v1/admin/orders/${id}/refund`, async (route) => {
    status = 'refunded';
    await route.fulfill({
      json: { kind: 'updated', order: { id, number: 'SYN-REFUND-ORDER', status } },
    });
  });
  await page.goto(`/admin/orders/${id}`);
  await expect(page.getByRole('heading', { name: 'SYN-REFUND-ORDER' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Refund completed order' })).toBeVisible();

  for (const width of widths) {
    await page.setViewportSize({ width, height: 900 });
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth > innerWidth),
      `refund detail horizontal overflow at ${width}px`,
    ).toBe(false);
    const action = page.getByRole('button', { name: 'Refund completed order' });
    const box = await action.boundingBox();
    expect(box?.width, `refund action should fit at ${width}px`).toBeGreaterThan(0);
  }

  await page.getByRole('button', { name: 'Refund completed order' }).click();
  const confirmation = page.getByRole('group', { name: 'Confirm order refund' });
  await expect(confirmation).toBeVisible();
  const keepOrder = confirmation.getByRole('button', { name: 'Keep order as completed' });
  const confirmRefund = confirmation.getByRole('button', { name: 'Confirm refund' });
  await keepOrder.focus();
  await page.keyboard.press('Tab');
  await expect(confirmRefund).toBeFocused();
  for (const width of widths) {
    await page.setViewportSize({ width, height: 900 });
    const actions = await Promise.all([keepOrder.boundingBox(), confirmRefund.boundingBox()]);
    expect(actions[0]).not.toBeNull();
    expect(actions[1]).not.toBeNull();
    const [keepBox, confirmBox] = actions;
    const overlap = Boolean(
      keepBox &&
      confirmBox &&
      keepBox.x < confirmBox.x + confirmBox.width &&
      keepBox.x + keepBox.width > confirmBox.x &&
      keepBox.y < confirmBox.y + confirmBox.height &&
      keepBox.y + keepBox.height > confirmBox.y,
    );
    expect(overlap, `refund controls should not overlap at ${width}px`).toBe(false);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth > innerWidth),
      `refund confirmation horizontal overflow at ${width}px`,
    ).toBe(false);
  }
  await confirmRefund.click();
  await expect(page.getByRole('heading', { name: 'Refund recorded' })).toBeVisible();
  await expect(page.getByText('Refund recorded with a credit note.')).toBeVisible();
  await expect(page.getByText('Refunded', { exact: true })).toBeVisible();
});
