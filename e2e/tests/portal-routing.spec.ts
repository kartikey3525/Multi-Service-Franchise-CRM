import { expect, test } from '@playwright/test';

test('partner self-service routes and admin portal expose their sign-in forms', async ({
  page,
}) => {
  await page.goto('/partner');
  await expect(page).toHaveURL(/\/partner\/login$/);
  await expect(page.getByRole('heading', { name: /partner sign in/i })).toBeVisible();
  await expect(page.getByLabel('Email')).toBeVisible();
  await expect(page.getByLabel('Password')).toBeVisible();
  await page.getByRole('link', { name: /forgot password/i }).click();
  await expect(page).toHaveURL(/\/partner\/forgot$/);
  await expect(page.getByRole('heading', { name: /forgot password/i })).toBeVisible();
  await expect(page.getByRole('button', { name: /send reset link/i })).toBeVisible();
  await page.goto('/partner/reset?token=synthetic-test-token-for-ui-only-0000000000000000');
  await expect(page.getByRole('heading', { name: /reset password/i })).toBeVisible();
  await expect(page.getByLabel('New password')).toBeVisible();
  await page.goto('/partner/profile');
  await expect(page).toHaveURL(/\/partner\/login$/);

  await page.goto('/admin');
  await expect(page).toHaveURL(/\/admin\/login$/);
  await expect(page.getByRole('heading', { name: /^sign in$/i })).toBeVisible();
  await expect(page.getByLabel('Email')).toBeVisible();
  await expect(page.getByLabel('Password')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Sign in' })).toBeVisible();
  await page.goto('/admin/applications');
  await expect(page).toHaveURL(/\/admin\/login$/);
});

test('public application page exposes validated fields and private document upload selection', async ({
  page,
}) => {
  await page.goto('/apply');
  await expect(page.getByRole('heading', { name: 'Partner application' })).toBeVisible();
  await expect(page.getByLabel('Your name')).toBeVisible();
  await expect(page.getByLabel('Email')).toBeVisible();
  await expect(page.getByLabel('Postal PIN code')).toHaveAttribute('pattern', '\\d{6}');
  await expect(page.getByLabel('Supporting documents (optional)')).toHaveAttribute(
    'accept',
    'application/pdf,image/jpeg,image/png',
  );
  await page.goto('/apply/verify-email?token=synthetic-test-token-for-ui-only-0000000000000000');
  await expect(page.getByRole('heading', { name: 'Verify your email' })).toBeVisible();
});

test('partner billing page shows the empty invoice state for an authenticated partner', async ({
  page,
}) => {
  await page.route('**/api/v1/auth/me', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        user: {
          id: 'synthetic-partner-user',
          email: 'partner@example.test',
          name: 'Synthetic Partner',
          kind: 'partner',
          totpEnabled: false,
        },
        csrfToken: 'synthetic-csrf-token',
        permissions: ['invoices.view'],
      }),
    }),
  );
  await page.route('**/api/v1/invoices', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: '[]' }),
  );
  await page.goto('/partner/billing');
  await expect(page.getByRole('heading', { name: 'Invoices' })).toBeVisible();
  await expect(page.getByText('There are no issued invoices yet.')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Billing' })).toBeVisible();
});

test('admin invoice page shows the invoice list and draft action affordance', async ({ page }) => {
  await page.route('**/api/v1/auth/me', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        user: {
          id: 'synthetic-admin-user',
          email: 'admin@example.test',
          name: 'Synthetic Admin',
          kind: 'admin',
          totpEnabled: true,
        },
        csrfToken: 'synthetic-csrf-token',
        permissions: ['invoices.view', 'invoices.manage'],
      }),
    }),
  );
  await page.route('**/api/v1/admin/invoices', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ items: [], page: 1, pageSize: 20, total: 0 }),
    }),
  );
  await page.goto('/admin/invoices');
  await expect(page.getByRole('heading', { name: 'Invoices' })).toBeVisible();
  await expect(page.getByText('No invoices are available.')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Invoices' })).toBeVisible();
});

test('partner wallet page shows top-up request form and safe empty state', async ({ page }) => {
  await page.route('**/api/v1/auth/me', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        user: {
          id: 'synthetic-partner-user',
          email: 'partner@example.test',
          name: 'Synthetic Partner',
          kind: 'partner',
          totpEnabled: false,
        },
        csrfToken: 'synthetic-csrf-token',
        permissions: ['wallet.view', 'wallet.topup'],
      }),
    }),
  );
  await page.route('**/api/v1/wallet/topup-requests', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ items: [] }),
    }),
  );
  await page.goto('/partner/wallet');
  await expect(page.getByRole('heading', { name: 'Request a wallet top-up' })).toBeVisible();
  await expect(page.getByLabel('Payment date')).toBeVisible();
  await expect(page.getByLabel('Payment proof (PDF, JPEG, or PNG; up to 10 MiB)')).toHaveAttribute(
    'accept',
    'application/pdf,image/jpeg,image/png',
  );
  await expect(page.getByText('No top-up requests yet.')).toBeVisible();
});

test('finance wallet review shows private proof beside approve and reject controls', async ({
  page,
}) => {
  await page.route('**/api/v1/auth/me', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        user: {
          id: 'synthetic-finance-user',
          email: 'finance@example.test',
          name: 'Synthetic Finance',
          kind: 'admin',
          totpEnabled: true,
        },
        csrfToken: 'synthetic-csrf-token',
        permissions: ['wallet.approve'],
      }),
    }),
  );
  let listed = true;
  await page.route('**/api/v1/admin/topup-requests', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        items: listed
          ? [
              {
                _id: 'synthetic-request',
                partnerId: 'synthetic-partner',
                amountPaise: 5200,
                paidOn: '2026-11-27T00:00:00.000Z',
                reference: 'synthetic-proof-ref',
                proofUrl: 'http://storage.test/signed-proof',
                createdAt: '2026-11-27T00:00:00.000Z',
              },
            ]
          : [],
      }),
    }),
  );
  await page.route('**/api/v1/admin/topup-requests/synthetic-request/approve', async (route) => {
    listed = false;
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ status: 'approved', replayed: false }),
    });
  });
  await page.goto('/admin/topups');
  await expect(page.getByRole('heading', { name: 'Top-up requests' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'View private proof' })).toHaveAttribute(
    'href',
    'http://storage.test/signed-proof',
  );
  await expect(page.getByLabel('Reason for rejection')).toBeVisible();
  await page.getByRole('button', { name: 'Approve and credit' }).click();
  await expect(page.getByText('Top-up request approved')).toBeVisible();
  await expect(page.getByText('No top-up requests are awaiting review.')).toBeVisible();
});
