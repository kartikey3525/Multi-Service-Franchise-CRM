import { NotificationBell } from '../notifications/NotificationBell';
import { TicketsPage } from '../support/TicketsPage';
import { useEffect, useState, type FormEvent } from 'react';
import { Link, Navigate, Route, Routes, useNavigate } from 'react-router-dom';
import { AreaLayout } from '../../components/AreaLayout';
import { apiRequest } from '../../lib/api';
import messages from '../../messages/en.json';
import { AdminApplicationDetailPage, AdminApplicationsPage } from './AdminApplicationsPages';
import { AdminPlansPage } from './AdminPlansPage';
import { AdminInvoicesPage } from './AdminInvoicesPage';
import { AdminTopupsPage } from './AdminTopupsPage';
import { AdminWalletLedgerPage } from './AdminWalletLedgerPage';
import { AdminCataloguePage } from './AdminCataloguePage';
import { AdminFormBuilderPage } from './AdminFormBuilderPage';
import { AdminOrdersPage } from './AdminOrdersPage';
import { OrderDetailPage } from '../orders/OrderDetailPage';
import { NotificationInbox } from '../notifications/NotificationInbox';
import { AdminOrderNotificationTemplatesPage } from './AdminOrderNotificationTemplatesPage';
import { AdminRecurrencePage } from './AdminRecurrencePage';
import { AdminCommissionRulesPage } from './AdminCommissionRulesPage';
import { AdminPayoutBatchesPage } from './AdminPayoutBatchesPage';

const copy = messages.adminArea;

type AdminSession = {
  user: { id: string; email: string; name: string; kind: string; totpEnabled: boolean };
  csrfToken: string;
  setupRequired?: boolean;
  permissions?: string[];
};
type LoginResponse = AdminSession;
type Role = {
  id: string;
  name: string;
  key: string;
  kind: 'admin' | 'partner';
  permissions: string[];
};
type User = {
  id: string;
  email: string;
  name: string;
  mobile: string | null;
  kind: 'admin' | 'partner';
  status: 'active' | 'suspended' | 'disabled';
  totpEnabled: boolean;
  lastLoginAt: string | null;
  roleIds: string[];
};
type Page<T> = { items: T[]; page: number; pageSize: number; total: number };
type AuditEntry = {
  _id: string;
  actorUserId?: string;
  action: string;
  entity: string;
  entityId: string;
  before?: Record<string, unknown>;
  after?: Record<string, unknown>;
  createdAt: string;
};
type AdminPartner = {
  id: string;
  code: string;
  parentId: string | null;
  tier: string;
  status: 'pending_payment' | 'active' | 'suspended';
  needsReview: boolean;
  businessName: string;
};
type PartnerTreeNode = Omit<AdminPartner, 'parentId' | 'businessName'> & {
  children: PartnerTreeNode[];
};

function saveSession(session: AdminSession) {
  sessionStorage.setItem('crm_csrf_token', session.csrfToken);
  if (session.permissions)
    sessionStorage.setItem('crm_admin_permissions', JSON.stringify(session.permissions));
}

export function AdminPortal() {
  return (
    <AreaLayout area="admin">
      <Routes>
        <Route path="login" element={<AdminLoginPage />} />
        <Route
          path="applications"
          element={
            <RequireAdmin>
              <AdminApplicationsPage />
            </RequireAdmin>
          }
        />
        <Route
          path="applications/:id"
          element={
            <RequireAdmin>
              <AdminApplicationDetailPage />
            </RequireAdmin>
          }
        />
        <Route
          path="users"
          element={
            <RequireAdmin>
              <AdminUsersPage />
            </RequireAdmin>
          }
        />
        <Route
          path="partners"
          element={
            <RequireAdmin>
              <AdminPartnersPage />
            </RequireAdmin>
          }
        />
        <Route
          path="plans"
          element={
            <RequireAdmin>
              <AdminPlansPage />
            </RequireAdmin>
          }
        />
        <Route
          path="commissions/rules"
          element={
            <RequireAdmin>
              <AdminFrame>
                <AdminCommissionRulesPage />
              </AdminFrame>
            </RequireAdmin>
          }
        />
        <Route
          path="payouts"
          element={
            <RequireAdmin>
              <AdminFrame>
                <AdminPayoutBatchesPage />
              </AdminFrame>
            </RequireAdmin>
          }
        />
        <Route
          path="catalogue"
          element={
            <RequireAdmin>
              <AdminFrame>
                <AdminCataloguePage />
              </AdminFrame>
            </RequireAdmin>
          }
        />
        <Route
          path="forms"
          element={
            <RequireAdmin>
              <AdminFrame>
                <AdminFormBuilderPage />
              </AdminFrame>
            </RequireAdmin>
          }
        />
        <Route
          path="tickets"
          element={
            <RequireAdmin>
              <AdminFrame>
                <TicketsPage area="admin" />
              </AdminFrame>
            </RequireAdmin>
          }
        />
        <Route
          path="orders"
          element={
            <RequireAdmin>
              <AdminFrame>
                <AdminOrdersPage />
              </AdminFrame>
            </RequireAdmin>
          }
        />
        <Route
          path="orders/:id"
          element={
            <RequireAdmin>
              <AdminFrame>
                <OrderDetailPage area="admin" />
              </AdminFrame>
            </RequireAdmin>
          }
        />
        <Route
          path="notifications"
          element={
            <RequireAdmin>
              <AdminFrame>
                <NotificationInbox />
              </AdminFrame>
            </RequireAdmin>
          }
        />
        <Route
          path="notification-templates"
          element={
            <RequireAdmin>
              <AdminFrame>
                <AdminOrderNotificationTemplatesPage />
              </AdminFrame>
            </RequireAdmin>
          }
        />
        <Route
          path="crm/recurrence"
          element={
            <RequireAdmin>
              <AdminFrame>
                <AdminRecurrencePage />
              </AdminFrame>
            </RequireAdmin>
          }
        />
        <Route
          path="invoices"
          element={
            <RequireAdmin>
              <AdminFrame>
                <AdminInvoicesPage />
              </AdminFrame>
            </RequireAdmin>
          }
        />
        <Route
          path="topups"
          element={
            <RequireAdmin>
              <AdminFrame>
                <AdminTopupsPage />
              </AdminFrame>
            </RequireAdmin>
          }
        />
        <Route
          path="wallet-ledger"
          element={
            <RequireAdmin>
              <AdminFrame>
                <AdminWalletLedgerPage />
              </AdminFrame>
            </RequireAdmin>
          }
        />
        <Route
          path="audit"
          element={
            <RequireAdmin>
              <AdminAuditPage />
            </RequireAdmin>
          }
        />
        <Route path="*" element={<Navigate to="/admin/login" replace />} />
      </Routes>
    </AreaLayout>
  );
}

function RequireAdmin({ children }: { children: React.ReactNode }) {
  const navigate = useNavigate();
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let active = true;
    void apiRequest<AdminSession>('/auth/me')
      .then((session) => {
        if (!active) return;
        saveSession(session);
        if (session.user.kind !== 'admin' || session.setupRequired)
          navigate('/admin/login', { replace: true });
        else setReady(true);
      })
      .catch(() => {
        if (active) navigate('/admin/login', { replace: true });
      });
    return () => {
      active = false;
    };
  }, [navigate]);
  return ready ? (
    children
  ) : (
    <main className="admin-content" aria-live="polite">
      {copy.checkingSession}
    </main>
  );
}

function AdminLoginPage() {
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [totpCode, setTotpCode] = useState('');
  const [secondFactorNeeded, setSecondFactorNeeded] = useState(false);
  const [setup, setSetup] = useState<{ secret: string; otpauthUrl: string } | null>(null);
  const [recoveryCodes, setRecoveryCodes] = useState<string[] | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void apiRequest<AdminSession>('/auth/me')
      .then((active) => {
        saveSession(active);
        if (!active.setupRequired) navigate('/admin/users', { replace: true });
      })
      .catch(() => undefined);
  }, [navigate]);

  async function signIn(event: FormEvent) {
    event.preventDefault();
    setError('');
    setBusy(true);
    try {
      const result = await apiRequest<LoginResponse>('/auth/admin/login', {
        method: 'POST',
        body: JSON.stringify({ email, password, ...(totpCode ? { totpCode } : {}) }),
        headers: { 'content-type': 'application/json' },
      });
      saveSession(result);
      if (!result.setupRequired) navigate('/admin/users');
      else setSetup(await apiRequest('/auth/admin/2fa/setup', { method: 'POST' }));
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : copy.signInFailed;
      if (/second factor|authenticator|TOTP/iu.test(message)) setSecondFactorNeeded(true);
      setError(message);
    } finally {
      setBusy(false);
    }
  }

  async function verify(event: FormEvent) {
    event.preventDefault();
    setError('');
    setBusy(true);
    try {
      const result = await apiRequest<{ recoveryCodes: string[] }>('/auth/admin/2fa/verify', {
        method: 'POST',
        body: JSON.stringify({ code: totpCode }),
        headers: { 'content-type': 'application/json' },
      });
      setRecoveryCodes(result.recoveryCodes);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : copy.verifyFailed);
    } finally {
      setBusy(false);
    }
  }

  if (recoveryCodes)
    return (
      <section className="admin-card">
        <p className="eyebrow">{copy.authenticatorEnabled}</p>
        <h1>{copy.saveRecoveryCodes}</h1>
        <p>{copy.recoveryCodesOnce}</p>
        <pre className="recovery-codes">{recoveryCodes.join('\n')}</pre>
        <button className="button" onClick={() => navigate('/admin/users')}>
          {copy.savedCodes}
        </button>
      </section>
    );
  return (
    <section className="admin-card admin-login">
      <p className="eyebrow">{copy.portal}</p>
      <h1>{setup ? copy.setupTotp : copy.signIn}</h1>
      {setup ? (
        <>
          <p>{copy.secretHint}</p>
          <code className="totp-secret">{setup.secret}</code>
          <p>
            <a href={setup.otpauthUrl}>{copy.openAuthenticator}</a>
          </p>
        </>
      ) : null}
      <form onSubmit={setup ? verify : signIn}>
        {!setup ? (
          <>
            <label>
              {copy.email}
              <input
                type="email"
                autoComplete="username"
                required
                value={email}
                onChange={(event) => setEmail(event.target.value)}
              />
            </label>
            <label>
              {copy.password}
              <input
                type="password"
                autoComplete="current-password"
                required
                value={password}
                onChange={(event) => setPassword(event.target.value)}
              />
            </label>
            {secondFactorNeeded ? (
              <label>
                {copy.authenticatorCode}
                <input
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  required
                  value={totpCode}
                  onChange={(event) => setTotpCode(event.target.value)}
                />
              </label>
            ) : null}
          </>
        ) : (
          <label>
            {copy.sixDigitCode}
            <input
              inputMode="numeric"
              autoComplete="one-time-code"
              required
              pattern="[0-9]{6}"
              value={totpCode}
              onChange={(event) => setTotpCode(event.target.value)}
            />
          </label>
        )}
        {error ? (
          <p className="form-error" role="alert">
            {error}
          </p>
        ) : null}
        <button className="button" disabled={busy}>
          {busy ? copy.working : setup ? copy.verifyEnable : copy.signIn}
        </button>
      </form>
    </section>
  );
}

function AdminFrame({ children }: { children: React.ReactNode }) {
  return (
    <>
      <div className="admin-bar">
        <div>
          <strong>{copy.adminIdentity}</strong>
          <span>{copy.identityAccess}</span>
        </div>
        <nav aria-label={copy.navigation}>
          {sessionStorage.getItem('crm_admin_permissions')?.includes('applications.view') ? (
            <Link to="/admin/applications">{copy.applications}</Link>
          ) : null}
          {sessionStorage.getItem('crm_admin_permissions')?.includes('users.view') ? (
            <Link to="/admin/users">{copy.users}</Link>
          ) : null}
          {sessionStorage.getItem('crm_admin_permissions')?.includes('partners.view') ? (
            <Link to="/admin/partners">{copy.partners}</Link>
          ) : null}
          {sessionStorage.getItem('crm_admin_permissions')?.includes('plans.view') ? (
            <Link to="/admin/plans">{copy.plans}</Link>
          ) : null}
          {sessionStorage.getItem('crm_admin_permissions')?.includes('services.view') ? (
            <Link to="/admin/catalogue">{copy.services}</Link>
          ) : null}
          {sessionStorage.getItem('crm_admin_permissions')?.includes('services.manage') ? (
            <Link to="/admin/forms">{copy.formBuilderNav}</Link>
          ) : null}
          {sessionStorage.getItem('crm_admin_permissions')?.includes('support.view') && (
            <Link to="/admin/tickets">{messages.supportTickets.queue}</Link>
          )}
          {sessionStorage.getItem('crm_admin_permissions')?.includes('orders.view') ? (
            <Link to="/admin/orders">{copy.orderQueueNav}</Link>
          ) : null}
          <NotificationBell area="admin" />
          {sessionStorage.getItem('crm_admin_permissions')?.includes('settings.manage') ? (
            <Link to="/admin/notification-templates">{copy.notificationTemplatesNav}</Link>
          ) : null}
          {sessionStorage.getItem('crm_admin_permissions')?.includes('settings.manage') ? (
            <Link to="/admin/crm/recurrence">{copy.recurrenceNav}</Link>
          ) : null}
          {sessionStorage.getItem('crm_admin_permissions')?.includes('invoices.view') ? (
            <Link to="/admin/invoices">{copy.invoiceTitle}</Link>
          ) : null}
          {sessionStorage.getItem('crm_admin_permissions')?.includes('commissions.view') ? (
            <Link to="/admin/commissions/rules">{copy.commissionRules.title}</Link>
          ) : null}
          {sessionStorage.getItem('crm_admin_permissions')?.includes('payouts.view') ? (
            <Link to="/admin/payouts">{copy.payoutBatchesTitle}</Link>
          ) : null}
          {sessionStorage.getItem('crm_admin_permissions')?.includes('wallet.approve') ? (
            <Link to="/admin/topups">{copy.walletReview}</Link>
          ) : null}
          {sessionStorage.getItem('crm_admin_permissions')?.includes('wallet.view') ? (
            <Link to="/admin/wallet-ledger">{copy.ledgerExplorer}</Link>
          ) : null}
          {sessionStorage.getItem('crm_admin_permissions')?.includes('audit.view') ? (
            <Link to="/admin/audit">{copy.auditLog}</Link>
          ) : null}
        </nav>
      </div>
      {children}
    </>
  );
}

function AdminPartnersPage() {
  const [partners, setPartners] = useState<AdminPartner[]>([]);
  const [tree, setTree] = useState<PartnerTreeNode[]>([]);
  const [selected, setSelected] = useState<Record<string, unknown> | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const canSuspend = sessionStorage.getItem('crm_admin_permissions')?.includes('partners.suspend');
  const canResetTwoFactor = sessionStorage
    .getItem('crm_admin_permissions')
    ?.includes('users.manage');
  async function load() {
    const [page, treeResponse] = await Promise.all([
      apiRequest<Page<AdminPartner>>('/admin/partners'),
      apiRequest<{ items: PartnerTreeNode[] }>('/admin/partners/tree'),
    ]);
    setPartners(page.items);
    setTree(treeResponse.items);
  }
  useEffect(() => {
    void load().catch((caught: unknown) =>
      setError(caught instanceof Error ? caught.message : copy.loadPartnersFailed),
    );
  }, []);
  async function perform(path: string, success: string) {
    setError('');
    setNotice('');
    try {
      await apiRequest(path, { method: 'POST' });
      setNotice(success);
      await load();
      if (selected && typeof selected.id === 'string')
        setSelected(await apiRequest<Record<string, unknown>>(`/admin/partners/${selected.id}`));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : copy.partnerActionFailed);
    }
  }
  return (
    <AdminFrame>
      <main className="admin-content">
        <div className="page-heading">
          <div>
            <p className="eyebrow">{copy.partnerManagement}</p>
            <h1>{copy.partners}</h1>
            <p>{copy.partnersDescription}</p>
          </div>
          <button className="button button--quiet" onClick={() => void load()}>
            {copy.refresh}
          </button>
        </div>
        {error ? (
          <p role="alert" className="form-error">
            {error}
          </p>
        ) : null}
        {notice ? (
          <p role="status" className="form-notice">
            {notice}
          </p>
        ) : null}
        <div className="user-list">
          {partners.map((partner) => (
            <section className="user-card" key={partner.id}>
              <div className="user-card-heading">
                <div>
                  <strong>{partner.businessName}</strong>
                  <span>
                    {partner.code} · {partner.tier}
                  </span>
                </div>
                <span className={`status status--${partner.status}`}>{copy[partner.status]}</span>
              </div>
              <p>{partner.needsReview ? copy.needsReview : copy.reviewed}</p>
              <div className="user-card-footer">
                <button
                  className="button button--quiet"
                  onClick={() =>
                    void apiRequest<Record<string, unknown>>(`/admin/partners/${partner.id}`)
                      .then(setSelected)
                      .catch((caught) =>
                        setError(
                          caught instanceof Error ? caught.message : copy.loadPartnersFailed,
                        ),
                      )
                  }
                >
                  {copy.viewDetails}
                </button>
                {canSuspend && partner.status === 'active' ? (
                  <button
                    className="button button--quiet"
                    onClick={() =>
                      void perform(`/admin/partners/${partner.id}/suspend`, copy.partnerSuspended)
                    }
                  >
                    {copy.suspendPartner}
                  </button>
                ) : null}
                {canSuspend && partner.status === 'suspended' ? (
                  <button
                    className="button button--quiet"
                    onClick={() =>
                      void perform(
                        `/admin/partners/${partner.id}/reactivate`,
                        copy.partnerReactivated,
                      )
                    }
                  >
                    {copy.reactivatePartner}
                  </button>
                ) : null}
                {canResetTwoFactor ? (
                  <button
                    className="button button--quiet"
                    onClick={() => {
                      if (window.confirm(copy.resetTwoFactorConfirm))
                        void perform(
                          `/admin/partners/${partner.id}/reset-2fa`,
                          copy.twoFactorReset,
                        );
                    }}
                  >
                    {copy.resetTwoFactor}
                  </button>
                ) : null}
              </div>
            </section>
          ))}
        </div>
        {selected ? (
          <section className="user-card">
            <h2>{copy.partnerDetails}</h2>
            <pre className="recovery-codes">{JSON.stringify(selected, null, 2)}</pre>
          </section>
        ) : null}
        <section className="user-card">
          <h2>{copy.partnerTree}</h2>
          <ul className="partner-tree">
            {tree.map((node) => (
              <PartnerTreeItem key={node.id} node={node} />
            ))}
          </ul>
        </section>
      </main>
    </AdminFrame>
  );
}

function PartnerTreeItem({ node }: { node: PartnerTreeNode }) {
  return (
    <li>
      <span>
        {node.code} · {node.tier} · {node.status}
      </span>
      {node.children.length ? (
        <ul>
          {node.children.map((child) => (
            <PartnerTreeItem key={child.id} node={child} />
          ))}
        </ul>
      ) : null}
    </li>
  );
}

function AdminUsersPage() {
  const [users, setUsers] = useState<User[]>([]);
  const [roles, setRoles] = useState<Role[]>([]);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  async function load() {
    const [userPage, rolePage] = await Promise.all([
      apiRequest<Page<User>>('/admin/users'),
      apiRequest<{ items: Role[] }>('/admin/roles'),
    ]);
    setUsers(userPage.items);
    setRoles(rolePage.items);
  }
  useEffect(() => {
    void load().catch((caught: unknown) =>
      setError(caught instanceof Error ? caught.message : copy.loadUsersFailed),
    );
  }, []);
  async function saveUser(user: User, form: HTMLFormElement) {
    setError('');
    setNotice('');
    const data = new FormData(form);
    try {
      await apiRequest(`/admin/users/${user.id}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name: data.get('name'), status: data.get('status') }),
      });
      const roleIds = data.getAll('roleIds').map(String);
      await apiRequest(`/admin/users/${user.id}/roles`, {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ roleIds }),
      });
      setNotice(copy.savedUser.replace('{{email}}', user.email));
      await load();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : copy.saveUserFailed);
    }
  }
  return (
    <AdminFrame>
      <main className="admin-content">
        <div className="page-heading">
          <div>
            <p className="eyebrow">{copy.accessControl}</p>
            <h1>{copy.users}</h1>
            <p>{copy.usersDescription}</p>
          </div>
          <button className="button button--quiet" onClick={() => void load()}>
            {copy.refresh}
          </button>
        </div>
        {error ? (
          <p role="alert" className="form-error">
            {error}
          </p>
        ) : null}
        {notice ? (
          <p role="status" className="form-notice">
            {notice}
          </p>
        ) : null}
        <div className="user-list">
          {users.map((user) => (
            <form
              className="user-card"
              key={user.id}
              onSubmit={(event) => {
                event.preventDefault();
                void saveUser(user, event.currentTarget);
              }}
            >
              <div className="user-card-heading">
                <div>
                  <strong>{user.email}</strong>
                  <span>
                    {user.kind === 'admin' ? copy.adminKind : copy.partnerKind} ·{' '}
                    {user.totpEnabled ? copy.twoFactorEnabled : copy.twoFactorMissing}
                  </span>
                </div>
                <span className={`status status--${user.status}`}>{copy[user.status]}</span>
              </div>
              <div className="form-grid">
                <label>
                  {copy.name}
                  <input name="name" defaultValue={user.name} required maxLength={160} />
                </label>
                <label>
                  {copy.status}
                  <select name="status" defaultValue={user.status}>
                    {[
                      { value: 'active', label: copy.active },
                      { value: 'suspended', label: copy.suspended },
                      { value: 'disabled', label: copy.disabled },
                    ].map((status) => (
                      <option key={status.value} value={status.value}>
                        {status.label}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <fieldset>
                <legend>{copy.roles}</legend>
                <div className="role-options">
                  {roles
                    .filter((role) => role.kind === user.kind)
                    .map((role) => (
                      <label key={role.id} className="check-option">
                        <input
                          type="checkbox"
                          name="roleIds"
                          value={role.id}
                          defaultChecked={user.roleIds.includes(role.id)}
                        />
                        {role.name}
                      </label>
                    ))}
                </div>
              </fieldset>
              <div className="user-card-footer">
                <span>
                  {copy.lastSignIn}{' '}
                  {user.lastLoginAt ? new Date(user.lastLoginAt).toLocaleString() : copy.never}
                </span>
                <button className="button" type="submit">
                  {copy.saveChanges}
                </button>
              </div>
            </form>
          ))}
        </div>
      </main>
    </AdminFrame>
  );
}

function AdminAuditPage() {
  const [action, setAction] = useState('');
  const [entity, setEntity] = useState('');
  const [page, setPage] = useState<Page<AuditEntry>>({
    items: [],
    page: 1,
    pageSize: 20,
    total: 0,
  });
  const [error, setError] = useState('');
  async function load(nextPage = 1) {
    const query = new URLSearchParams({
      page: String(nextPage),
      pageSize: '20',
      ...(action ? { action } : {}),
      ...(entity ? { entity } : {}),
    });
    const result = await apiRequest<Page<AuditEntry>>(`/admin/audit?${query}`);
    setPage(result);
  }
  useEffect(() => {
    void load().catch((caught: unknown) =>
      setError(caught instanceof Error ? caught.message : copy.loadAuditFailed),
    );
  }, []);
  return (
    <AdminFrame>
      <main className="admin-content">
        <div className="page-heading">
          <div>
            <p className="eyebrow">{copy.accountability}</p>
            <h1>{copy.auditLog}</h1>
            <p>{copy.auditDescription}</p>
          </div>
        </div>
        <form
          className="filters"
          onSubmit={(event) => {
            event.preventDefault();
            void load(1).catch((caught: unknown) =>
              setError(caught instanceof Error ? caught.message : copy.loadAuditFailed),
            );
          }}
        >
          <label>
            {copy.action}
            <input
              value={action}
              onChange={(event) => setAction(event.target.value)}
              placeholder={copy.actionPlaceholder}
            />
          </label>
          <label>
            {copy.entity}
            <input
              value={entity}
              onChange={(event) => setEntity(event.target.value)}
              placeholder={copy.entityPlaceholder}
            />
          </label>
          <button className="button">{copy.filter}</button>
        </form>
        {error ? (
          <p role="alert" className="form-error">
            {error}
          </p>
        ) : null}
        <div className="audit-list">
          {page.items.map((entry) => (
            <article className="audit-card" key={entry._id}>
              <div>
                <strong>{entry.action}</strong>
                <span>
                  {entry.entity} · {entry.entityId}
                </span>
              </div>
              <time>{new Date(entry.createdAt).toLocaleString()}</time>
              <details>
                <summary>{copy.changeDetails}</summary>
                <pre>
                  {JSON.stringify(
                    { before: entry.before ?? null, after: entry.after ?? null },
                    null,
                    2,
                  )}
                </pre>
              </details>
            </article>
          ))}
          {page.items.length === 0 && !error ? (
            <p className="empty-state">{copy.emptyAudit}</p>
          ) : null}
        </div>
        <div className="pager">
          <span>
            {page.total} {copy.entries}
          </span>
          <button
            className="button button--quiet"
            disabled={page.page <= 1}
            onClick={() => void load(page.page - 1)}
          >
            {copy.previous}
          </button>
          <span>
            {copy.page} {page.page}
          </span>
          <button
            className="button button--quiet"
            disabled={page.page * page.pageSize >= page.total}
            onClick={() => void load(page.page + 1)}
          >
            {copy.next}
          </button>
        </div>
      </main>
    </AdminFrame>
  );
}
