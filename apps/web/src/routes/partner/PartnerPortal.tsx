import { NotificationBell } from '../notifications/NotificationBell';
import { TicketsPage } from '../support/TicketsPage';
import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import {
  Link,
  NavLink,
  Navigate,
  Route,
  Routes,
  useNavigate,
  useSearchParams,
} from 'react-router-dom';
import { AreaLayout } from '../../components/AreaLayout';
import { apiRequest } from '../../lib/api';
import messages from '../../messages/en.json';
import { PartnerCustomersPage } from './PartnerCustomersPage';
import { PartnerLeadsPage } from './PartnerLeadsPage';
import { PartnerRemindersPage } from './PartnerRemindersPage';
import { PartnerNewOrderPage } from './PartnerNewOrderPage';
import { PartnerOrdersPage } from './PartnerOrdersPage';
import { OrderDetailPage } from '../orders/OrderDetailPage';
import { NotificationInbox } from '../notifications/NotificationInbox';
import { PartnerDashboardPage } from './PartnerDashboardPage';
import { PartnerCommissionsPage } from './PartnerCommissionsPage';
import { PartnerPayoutsPage } from './PartnerPayoutsPage';

type Session = {
  user: {
    id: string;
    email: string;
    name: string;
    kind: 'partner' | 'admin';
    totpEnabled: boolean;
  };
  csrfToken: string;
  permissions: string[];
};
type Profile = {
  id: string;
  email: string;
  name: string;
  mobile: string | null;
  totpEnabled: boolean;
};
type PartnerNetworkNode = {
  id: string;
  code: string;
  tier: string;
  status: string;
  needsReview: boolean;
  directChildrenCount: number;
  descendantCount: number;
  children: PartnerNetworkNode[];
};
type KycDocument = {
  _id: string;
  documentType: string;
  status: string;
  expiresAt?: string;
  createdAt: string;
};
type PartnerInvoice = {
  id: string;
  financialYear: string;
  invoiceNumber: number;
  kind: string;
  subtotalPaise: number;
  taxPaise: number;
  totalPaise: number;
  status: 'issued' | 'paid';
  issuedAt: string;
};
type PartnerTopupRequest = {
  _id: string;
  amountPaise: number;
  paidOn: string;
  reference: string;
  status: string;
  proofStatus: string;
  createdAt: string;
};
type PartnerWalletStatement = {
  currency: 'INR';
  balancePaise: number;
  heldPaise: number;
  availablePaise: number;
  lowBalanceThresholdPaise: number | null;
  lowBalanceAlert: { thresholdPaise: number; availablePaise: number } | null;
  openingBalancePaise: number;
  closingBalancePaise: number;
  periodDeltaPaise: number;
  entries: Array<{
    sequence: number;
    createdAt: string;
    type: string;
    memo: string;
    amountPaise: number;
    balanceAfterPaise: number;
  }>;
};
const text = messages.partnerArea;

function storeCsrf(token: string) {
  sessionStorage.setItem('crm_csrf_token', token);
}

export function PartnerPortal() {
  return (
    <AreaLayout area="partner">
      <Routes>
        <Route index element={<Navigate to="login" replace />} />
        <Route path="login" element={<PartnerLogin />} />
        <Route
          path="overview"
          element={
            <RequirePartner>
              <PartnerOrderArea>
                <PartnerDashboardPage />
              </PartnerOrderArea>
            </RequirePartner>
          }
        />
        <Route path="forgot" element={<ForgotPassword />} />
        <Route path="reset" element={<ResetPassword />} />
        <Route
          path="profile"
          element={
            <RequirePartner>
              <PartnerProfile />
            </RequirePartner>
          }
        />
        <Route
          path="network"
          element={
            <RequirePartner>
              <PartnerNetworkPage />
            </RequirePartner>
          }
        />
        <Route
          path="billing"
          element={
            <RequirePartner>
              <PartnerBillingPage />
            </RequirePartner>
          }
        />
        <Route
          path="commissions"
          element={
            <RequirePartner>
              <PartnerCommissionsPage />
            </RequirePartner>
          }
        />
        <Route
          path="payouts"
          element={
            <RequirePartner>
              <PartnerPayoutsPage />
            </RequirePartner>
          }
        />
        <Route
          path="wallet"
          element={
            <RequirePartner>
              <PartnerWalletPage />
            </RequirePartner>
          }
        />
        <Route
          path="customers"
          element={
            <RequirePartner>
              <PartnerCustomersRoute />
            </RequirePartner>
          }
        />
        <Route
          path="leads"
          element={
            <RequirePartner>
              <PartnerLeadsRoute />
            </RequirePartner>
          }
        />
        <Route
          path="reminders"
          element={
            <RequirePartner>
              <PartnerRemindersPage />
            </RequirePartner>
          }
        />
        <Route
          path="tickets"
          element={
            <RequirePartner>
              <PartnerOrderArea>
                <TicketsPage area="partner" />
              </PartnerOrderArea>
            </RequirePartner>
          }
        />
        <Route
          path="orders"
          element={
            <RequirePartner>
              <PartnerOrderArea>
                <PartnerOrdersPage />
              </PartnerOrderArea>
            </RequirePartner>
          }
        />
        <Route
          path="orders/:id"
          element={
            <RequirePartner>
              <PartnerOrderArea>
                <OrderDetailPage area="partner" />
              </PartnerOrderArea>
            </RequirePartner>
          }
        />
        <Route
          path="orders/new"
          element={
            <RequirePartner>
              <PartnerNewOrderRoute />
            </RequirePartner>
          }
        />
        <Route
          path="notifications"
          element={
            <RequirePartner>
              <PartnerOrderArea>
                <NotificationInbox />
              </PartnerOrderArea>
            </RequirePartner>
          }
        />
        <Route
          path="*"
          element={
            <RequirePartner>
              <PartnerFeature />
            </RequirePartner>
          }
        />
      </Routes>
    </AreaLayout>
  );
}

function PartnerOrderArea({ children }: { children: ReactNode }) {
  const [permissions, setPermissions] = useState<string[]>([]);
  useEffect(() => {
    let active = true;
    void apiRequest<Session>('/auth/me')
      .then((session) => {
        if (active) setPermissions(session.permissions);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);
  return (
    <>
      <PartnerNavigation permissions={permissions} />
      {children}
    </>
  );
}

function PartnerNetworkPage() {
  const [root, setRoot] = useState<PartnerNetworkNode | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    void apiRequest<PartnerNetworkNode>('/partners/tree')
      .then((tree) => {
        if (active) setRoot(tree);
      })
      .catch((caught: unknown) => {
        if (active) setError(caught instanceof Error ? caught.message : text.networkLoadFailed);
      });
    return () => {
      active = false;
    };
  }, []);
  return (
    <>
      <PartnerNavigation permissions={['partners.view', 'invoices.view']} />
      <main className="admin-content">
        <div className="page-heading">
          <div>
            <p className="eyebrow">{text.network}</p>
            <h1>{text.networkTitle}</h1>
            <p>{text.networkDescription}</p>
          </div>
          <Link className="button button--quiet" to="/partner/profile">
            {text.backToProfile}
          </Link>
        </div>
        {error ? (
          <p role="alert" className="form-error">
            {error}
          </p>
        ) : null}
        {root ? (
          <section className="user-card">
            <div className="partner-network-summary">
              <div>
                <span>{text.directPartners}</span>
                <strong>{root.directChildrenCount}</strong>
              </div>
              <div>
                <span>{text.downlinePartners}</span>
                <strong>{root.descendantCount}</strong>
              </div>
            </div>
            <h2>
              {root.code} · {root.tier}
            </h2>
            <ul className="partner-tree">
              <PartnerNetworkItem node={root} />
            </ul>
          </section>
        ) : error ? null : (
          <p aria-live="polite">{text.loadingNetwork}</p>
        )}
      </main>
    </>
  );
}

function PartnerNetworkItem({ node }: { node: PartnerNetworkNode }) {
  return (
    <li className="partner-network-node">
      <div>
        <strong>{node.code}</strong>
        <span>
          {node.tier} · {node.status} · {node.directChildrenCount}{' '}
          {text.directPartners.toLowerCase()} · {node.descendantCount}{' '}
          {text.downlinePartners.toLowerCase()}
        </span>
      </div>
      {node.children.length ? (
        <ul>
          {node.children.map((child) => (
            <PartnerNetworkItem key={child.id} node={child} />
          ))}
        </ul>
      ) : null}
    </li>
  );
}

function PartnerLogin() {
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [totpCode, setTotpCode] = useState('');
  const [secondFactor, setSecondFactor] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit(event: FormEvent) {
    event.preventDefault();
    setError('');
    setBusy(true);
    try {
      const session = await apiRequest<Session>('/auth/partner/login', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ email, password, ...(totpCode ? { totpCode } : {}) }),
      });
      storeCsrf(session.csrfToken);
      navigate('/partner/overview');
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : text.loginFailed;
      if (/second factor|authenticator|TOTP/iu.test(message)) setSecondFactor(true);
      setError(message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="admin-card partner-card">
      <p className="eyebrow">{text.portal}</p>
      <h1>{text.loginTitle}</h1>
      <form onSubmit={submit}>
        <label>
          {text.email}
          <input
            type="email"
            autoComplete="username"
            required
            value={email}
            onChange={(event) => setEmail(event.target.value)}
          />
        </label>
        <label>
          {text.password}
          <input
            type="password"
            autoComplete="current-password"
            required
            value={password}
            onChange={(event) => setPassword(event.target.value)}
          />
        </label>
        {secondFactor ? (
          <label>
            {text.authenticatorCode}
            <input
              inputMode="numeric"
              autoComplete="one-time-code"
              required
              value={totpCode}
              onChange={(event) => setTotpCode(event.target.value)}
            />
          </label>
        ) : null}
        {error ? (
          <p className="form-error" role="alert">
            {error}
          </p>
        ) : null}
        <button className="button" disabled={busy}>
          {busy ? text.working : text.signIn}
        </button>
      </form>
      <Link className="form-link" to="/partner/forgot">
        {text.forgotPassword}
      </Link>
    </section>
  );
}

function ForgotPassword() {
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit(event: FormEvent) {
    event.preventDefault();
    setError('');
    setBusy(true);
    try {
      await apiRequest('/auth/password/forgot', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ email, kind: 'partner' }),
      });
      setSent(true);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : text.requestFailed);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="admin-card partner-card">
      <p className="eyebrow">{text.accountHelp}</p>
      <h1>{text.forgotPassword}</h1>
      {sent ? (
        <p role="status">{text.resetEmailNotice}</p>
      ) : (
        <form onSubmit={submit}>
          <label>
            {text.email}
            <input
              type="email"
              required
              value={email}
              onChange={(event) => setEmail(event.target.value)}
            />
          </label>
          {error ? (
            <p className="form-error" role="alert">
              {error}
            </p>
          ) : null}
          <button className="button" disabled={busy}>
            {busy ? text.working : text.sendResetLink}
          </button>
        </form>
      )}
      <Link className="form-link" to="/partner/login">
        {text.backToSignIn}
      </Link>
    </section>
  );
}

function ResetPassword() {
  const [search] = useSearchParams();
  const token = search.get('token') ?? '';
  const [password, setPassword] = useState('');
  const [done, setDone] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit(event: FormEvent) {
    event.preventDefault();
    setError('');
    setBusy(true);
    try {
      await apiRequest<void>('/auth/password/reset', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ token, password }),
      });
      setDone(true);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : text.resetFailed);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="admin-card partner-card">
      <p className="eyebrow">{text.accountHelp}</p>
      <h1>{text.resetPassword}</h1>
      {done ? (
        <>
          <p role="status">{text.passwordResetDone}</p>
          <Link className="button" to="/partner/login">
            {text.backToSignIn}
          </Link>
        </>
      ) : (
        <form onSubmit={submit}>
          <label>
            {text.newPassword}
            <input
              type="password"
              autoComplete="new-password"
              minLength={12}
              required
              value={password}
              onChange={(event) => setPassword(event.target.value)}
            />
          </label>
          {error ? (
            <p className="form-error" role="alert">
              {error}
            </p>
          ) : null}
          <button className="button" disabled={busy || !token}>
            {busy ? text.working : text.resetPassword}
          </button>
        </form>
      )}
    </section>
  );
}

function RequirePartner({ children }: { children: ReactNode }) {
  const navigate = useNavigate();
  const [session, setSession] = useState<Session | null>(null);
  useEffect(() => {
    let active = true;
    void apiRequest<Session>('/auth/me')
      .then((current) => {
        if (!active) return;
        if (current.user.kind !== 'partner') {
          navigate('/partner/login', { replace: true });
          return;
        }
        storeCsrf(current.csrfToken);
        setSession(current);
      })
      .catch(() => {
        if (active) navigate('/partner/login', { replace: true });
      });
    return () => {
      active = false;
    };
  }, [navigate]);
  return session ? (
    children
  ) : (
    <main className="admin-content" aria-live="polite">
      {text.checkingSession}
    </main>
  );
}

function PartnerNavigation({ permissions }: { permissions: string[] }) {
  const links = [
    { key: 'orders.create', to: '/partner/orders/new', label: text.newOrder },
    { key: 'customers.view', to: '/partner/customers', label: text.customersTitle },
    { key: 'leads.view', to: '/partner/leads', label: text.leadsTitle },
    { key: 'customers.view', to: '/partner/reminders', label: text.remindersTitle },
    { key: 'support.view', to: '/partner/tickets', label: messages.supportTickets.title },
    { key: 'orders.view', to: '/partner/orders', label: text.orders },
    { key: 'wallet.view', to: '/partner/wallet', label: text.wallet },
    { key: 'partners.view', to: '/partner/network', label: text.network },
    { key: 'invoices.view', to: '/partner/billing', label: text.billing },
    { key: 'commissions.view', to: '/partner/commissions', label: text.commissions },
    { key: 'payouts.view', to: '/partner/payouts', label: text.payouts },
  ];
  return (
    <div className="admin-bar partner-bar">
      <div>
        <strong>{text.portal}</strong>
        <span>{text.workspace}</span>
      </div>
      <nav aria-label={text.navigation}>
        <NotificationBell area="partner" />
        {permissions.includes('customers.view') ? (
          <NavLink className="partner-nav-link" to="/partner/overview">
            {text.dashboardNav}
          </NavLink>
        ) : null}
        <NavLink className="partner-nav-link" to="/partner/profile">
          {text.profile}
        </NavLink>
        {links
          .filter((link) => permissions.includes(link.key))
          .map((link) => (
            <NavLink className="partner-nav-link" key={link.to} to={link.to}>
              {link.label}
            </NavLink>
          ))}
      </nav>
    </div>
  );
}

function PartnerCustomersRoute() {
  return <PartnerCustomersPage />;
}

function PartnerLeadsRoute() {
  const [permissions, setPermissions] = useState<string[]>([]);
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    let mounted = true;
    void apiRequest<Session>('/auth/me')
      .then((session) => {
        if (mounted) {
          setPermissions(session.permissions);
          setLoaded(true);
        }
      })
      .catch(() => {
        if (mounted) setLoaded(true);
      });
    return () => {
      mounted = false;
    };
  }, []);
  if (!loaded)
    return (
      <main className="admin-content" aria-busy="true">
        {text.checkingSession}
      </main>
    );
  if (!permissions.includes('leads.view'))
    return (
      <main className="admin-content">
        <p role="alert" className="form-error">
          {text.featureComingSoon}
        </p>
      </main>
    );
  return (
    <>
      <PartnerNavigation permissions={permissions} />
      <PartnerLeadsPage permissions={permissions} />
    </>
  );
}

function PartnerNewOrderRoute() {
  const [permissions, setPermissions] = useState<string[]>([]);
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    let mounted = true;
    void apiRequest<Session>('/auth/me')
      .then((session) => {
        if (mounted) {
          setPermissions(session.permissions);
          setLoaded(true);
        }
      })
      .catch(() => {
        if (mounted) setLoaded(true);
      });
    return () => {
      mounted = false;
    };
  }, []);
  if (!loaded)
    return (
      <main className="admin-content" aria-busy="true">
        {text.checkingSession}
      </main>
    );
  if (!permissions.includes('orders.create'))
    return (
      <main className="admin-content">
        <p className="form-error" role="alert">
          {text.featureComingSoon}
        </p>
      </main>
    );
  return (
    <>
      <PartnerNavigation permissions={permissions} />
      <PartnerNewOrderPage />
    </>
  );
}

function PartnerBillingPage() {
  const [invoices, setInvoices] = useState<PartnerInvoice[] | null>(null);
  const [permissions, setPermissions] = useState<string[]>([]);
  const [error, setError] = useState('');
  const [downloadError, setDownloadError] = useState('');
  const [busyId, setBusyId] = useState('');
  useEffect(() => {
    let active = true;
    void Promise.all([apiRequest<PartnerInvoice[]>('/invoices'), apiRequest<Session>('/auth/me')])
      .then(([rows, session]) => {
        if (active) {
          setInvoices(rows);
          setPermissions(session.permissions);
        }
      })
      .catch((caught: unknown) => {
        if (active) setError(caught instanceof Error ? caught.message : text.billingLoadFailed);
      });
    return () => {
      active = false;
    };
  }, []);
  async function download(invoice: PartnerInvoice) {
    setDownloadError('');
    setBusyId(invoice.id);
    try {
      const response = await fetch(`/api/v1/invoices/${encodeURIComponent(invoice.id)}/pdf`, {
        credentials: 'include',
        headers: { accept: 'application/pdf' },
      });
      if (!response.ok) throw new Error(text.invoiceDownloadFailed);
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `invoice-${invoice.financialYear}-${invoice.invoiceNumber}.pdf`;
      link.click();
      URL.revokeObjectURL(url);
    } catch (caught) {
      setDownloadError(caught instanceof Error ? caught.message : text.invoiceDownloadFailed);
    } finally {
      setBusyId('');
    }
  }
  return (
    <>
      <PartnerNavigation permissions={permissions} />
      <main className="admin-content">
        <div className="page-heading">
          <div>
            <p className="eyebrow">{text.billing}</p>
            <h1>{text.billingTitle}</h1>
            <p>{text.billingDescription}</p>
          </div>
          <Link className="button button--quiet" to="/partner/profile">
            {text.backToProfile}
          </Link>
        </div>
        {error ? (
          <p role="alert" className="form-error">
            {error}
          </p>
        ) : null}
        {downloadError ? (
          <p role="alert" className="form-error">
            {downloadError}
          </p>
        ) : null}
        {invoices === null ? (
          <p aria-live="polite">{text.loadingInvoices}</p>
        ) : invoices.length === 0 ? (
          <section className="user-card">
            <p>{text.noInvoices}</p>
          </section>
        ) : (
          <section className="user-card" aria-label={text.invoiceList}>
            <div className="invoice-list">
              {invoices.map((invoice) => (
                <article className="invoice-row" key={invoice.id}>
                  <div>
                    <strong>
                      {invoice.financialYear}/{invoice.invoiceNumber}
                    </strong>
                    <span>
                      {invoice.kind.replaceAll('_', ' ')} ·{' '}
                      {new Date(invoice.issuedAt).toLocaleDateString()}
                    </span>
                  </div>
                  <div>
                    <strong>{formatInvoicePaise(invoice.totalPaise)}</strong>
                    <span>
                      {invoice.status === 'paid'
                        ? text.invoiceStatusPaid
                        : text.invoiceStatusIssued}
                    </span>
                  </div>
                  <button
                    className="button button--quiet"
                    disabled={busyId === invoice.id}
                    onClick={() => void download(invoice)}
                  >
                    {busyId === invoice.id ? text.downloadingInvoice : text.downloadInvoice}
                  </button>
                </article>
              ))}
            </div>
          </section>
        )}
      </main>
    </>
  );
}

function PartnerWalletPage() {
  const [items, setItems] = useState<PartnerTopupRequest[] | null>(null);
  const [statement, setStatement] = useState<PartnerWalletStatement | null>(null);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [amount, setAmount] = useState('');
  const [thresholdAmount, setThresholdAmount] = useState('');
  const [paidOn, setPaidOn] = useState('');
  const [reference, setReference] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function refresh() {
    const result = await apiRequest<{ items: PartnerTopupRequest[] }>('/wallet/topup-requests');
    setItems(result.items);
    const walletStatement = await apiRequest<PartnerWalletStatement>('/wallet/statement');
    setStatement(walletStatement);
    setThresholdAmount(
      walletStatement.lowBalanceThresholdPaise === null
        ? ''
        : paiseToInput(walletStatement.lowBalanceThresholdPaise),
    );
  }
  useEffect(() => {
    void refresh().catch(() => setError(text.topupLoadFailed));
  }, []);
  async function submit(event: FormEvent) {
    event.preventDefault();
    setError('');
    if (!file || !/^\d+(?:\.\d{1,2})?$/u.test(amount)) {
      setError(text.topupInvalid);
      return;
    }
    const amountPaise = amountToPaise(amount);
    if (amountPaise === undefined || amountPaise < 1) {
      setError(text.topupInvalid);
      return;
    }
    setBusy(true);
    try {
      const started = await apiRequest<{
        request: { id: string };
        uploadUrl: string;
        headers: Record<string, string>;
      }>('/wallet/topup-requests', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          amountPaise,
          paidOn: new Date(`${paidOn}T00:00:00.000Z`).toISOString(),
          reference,
          contentType: file.type,
          size: file.size,
        }),
      });
      const upload = await fetch(started.uploadUrl, {
        method: 'PUT',
        headers: started.headers,
        body: file,
      });
      if (!upload.ok) throw new Error(text.topupUploadFailed);
      await apiRequest<void>(`/wallet/topup-requests/${started.request.id}/complete`, {
        method: 'POST',
      });
      setAmount('');
      setPaidOn('');
      setReference('');
      setFile(null);
      await refresh();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : text.topupSubmitFailed);
    } finally {
      setBusy(false);
    }
  }
  function statementQuery(format: 'json' | 'csv' | 'pdf') {
    const query = new URLSearchParams({ format });
    if (from) query.set('from', new Date(`${from}T00:00:00.000Z`).toISOString());
    if (to) query.set('to', new Date(`${to}T23:59:59.999Z`).toISOString());
    return query.toString();
  }
  async function applyStatementFilter(event: FormEvent) {
    event.preventDefault();
    try {
      setStatement(
        await apiRequest<PartnerWalletStatement>(`/wallet/statement?${statementQuery('json')}`),
      );
      setError('');
    } catch {
      setError(text.walletStatementLoadFailed);
    }
  }
  async function saveThreshold(event: FormEvent) {
    event.preventDefault();
    const thresholdPaise = thresholdAmount === '' ? null : amountToPaise(thresholdAmount);
    if (thresholdPaise === undefined) {
      setError(text.walletThresholdInvalid);
      return;
    }
    setBusy(true);
    try {
      await apiRequest('/wallet/low-balance-threshold', {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ thresholdPaise }),
      });
      setStatement(await apiRequest<PartnerWalletStatement>('/wallet/statement'));
      setError('');
    } catch {
      setError(text.walletThresholdSaveFailed);
    } finally {
      setBusy(false);
    }
  }
  async function serviceClearThreshold() {
    setBusy(true);
    try {
      await apiRequest('/wallet/low-balance-threshold', {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ thresholdPaise: null }),
      });
      setStatement(await apiRequest<PartnerWalletStatement>('/wallet/statement'));
      setError('');
    } catch {
      setError(text.walletThresholdSaveFailed);
    } finally {
      setBusy(false);
    }
  }
  async function exportStatement(format: 'csv' | 'pdf') {
    try {
      const response = await fetch(`/api/v1/wallet/statement?${statementQuery(format)}`, {
        credentials: 'include',
      });
      if (!response.ok) throw new Error(text.walletStatementLoadFailed);
      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement('a');
      link.href = url;
      link.download = `wallet-statement.${format}`;
      link.click();
      URL.revokeObjectURL(url);
    } catch {
      setError(text.walletStatementLoadFailed);
    }
  }
  return (
    <section className="wallet-page">
      <header className="wallet-heading">
        <div>
          <p className="eyebrow">{text.wallet}</p>
          <h1>{text.walletSummary}</h1>
          <p>{text.walletPageDescription}</p>
        </div>
        <span className="wallet-currency">
          INR <span>₹</span>
        </span>
      </header>
      {statement?.lowBalanceAlert ? (
        <aside className="wallet-alert" role="status">
          <span className="wallet-alert-icon" aria-hidden="true">
            !
          </span>
          <div>
            <strong>{text.walletLowBalanceTitle}</strong>
            <p>
              {text.walletLowBalanceMessage} {formatInvoicePaise(statement.availablePaise)}.
            </p>
          </div>
        </aside>
      ) : null}
      <div className="wallet-overview">
        {statement ? (
          (
            [
              { label: text.walletAvailable, value: statement.availablePaise, tone: 'available' },
              { label: text.walletBalance, value: statement.balancePaise, tone: 'balance' },
              { label: text.walletHeld, value: statement.heldPaise, tone: 'held' },
            ] as const
          ).map(({ label, value, tone }) => (
            <article className={`wallet-metric wallet-metric--${tone}`} key={tone}>
              <span>{label}</span>
              <strong>{formatInvoicePaise(value)}</strong>
            </article>
          ))
        ) : (
          <p>{text.checkingSession}</p>
        )}
      </div>
      <div className="wallet-layout">
        <section className="wallet-panel wallet-statement">
          <div className="wallet-panel-heading">
            <div>
              <h2>{text.walletActivity}</h2>
              <p>{text.walletActivityDescription}</p>
            </div>
            <div className="wallet-export-actions">
              <button
                className="button button--quiet"
                type="button"
                onClick={() => void exportStatement('csv')}
              >
                {text.walletExportCsv}
              </button>
              <button
                className="button button--quiet"
                type="button"
                onClick={() => void exportStatement('pdf')}
              >
                {text.walletExportPdf}
              </button>
            </div>
          </div>
          <form className="wallet-filters" onSubmit={applyStatementFilter}>
            <label>
              {text.walletFrom}
              <input type="date" value={from} onChange={(event) => setFrom(event.target.value)} />
            </label>
            <label>
              {text.walletTo}
              <input type="date" value={to} onChange={(event) => setTo(event.target.value)} />
            </label>
            <button className="button button--quiet">{text.walletFilter}</button>
          </form>
          {statement ? (
            <p className="wallet-period">
              {text.walletOpening}:{' '}
              <strong>{formatInvoicePaise(statement.openingBalancePaise)}</strong>
              <span>→</span>
              {text.walletClosing}:{' '}
              <strong>{formatInvoicePaise(statement.closingBalancePaise)}</strong>
            </p>
          ) : null}
          {statement?.entries.length ? (
            <div className="wallet-table-wrap">
              <table className="wallet-table">
                <thead>
                  <tr>
                    <th>{text.walletDate}</th>
                    <th>{text.walletTransaction}</th>
                    <th>{text.walletDescription}</th>
                    <th className="wallet-amount">{text.walletAmount}</th>
                  </tr>
                </thead>
                <tbody>
                  {statement.entries.map((entry) => (
                    <tr key={entry.sequence}>
                      <td>{new Date(entry.createdAt).toLocaleDateString('en-IN')}</td>
                      <td>
                        <span className="wallet-type">{entry.type.replaceAll('_', ' ')}</span>
                      </td>
                      <td>{entry.memo}</td>
                      <td
                        className={`wallet-amount ${entry.amountPaise < 0 ? 'is-debit' : 'is-credit'}`}
                      >
                        {entry.amountPaise > 0 ? '+' : ''}
                        {formatInvoicePaise(entry.amountPaise)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="wallet-empty">
              {statement ? text.walletNoActivity : text.checkingSession}
            </p>
          )}
        </section>
        <aside className="wallet-side-column">
          <section className="wallet-panel wallet-threshold">
            <p className="eyebrow">{text.walletAlertEyebrow}</p>
            <h2>{text.walletAlertSettings}</h2>
            <p>{text.walletAlertDescription}</p>
            <form onSubmit={saveThreshold}>
              <label>
                {text.walletThresholdLabel}
                <span className="wallet-input-prefix">
                  <span>₹</span>
                  <input
                    inputMode="decimal"
                    placeholder="0.00"
                    value={thresholdAmount}
                    onChange={(event) => setThresholdAmount(event.target.value)}
                  />
                </span>
              </label>
              <p className="wallet-helper">
                {statement?.lowBalanceThresholdPaise == null
                  ? text.walletAlertOff
                  : text.walletAlertOn}
              </p>
              <div className="wallet-form-actions">
                <button className="button" disabled={busy}>
                  {busy ? text.working : text.walletSaveThreshold}
                </button>
                <button
                  className="button button--quiet"
                  type="button"
                  disabled={busy || statement?.lowBalanceThresholdPaise == null}
                  onClick={() => {
                    setThresholdAmount('');
                    void serviceClearThreshold();
                  }}
                >
                  {text.walletDisableAlert}
                </button>
              </div>
            </form>
          </section>
          <section className="wallet-panel wallet-topup">
            <p className="eyebrow">{text.walletFunding}</p>
            <h2>{text.topupTitle}</h2>
            <p>{text.topupDescription}</p>
            <form onSubmit={submit}>
              <label>
                {text.topupAmount}
                <input
                  required
                  inputMode="decimal"
                  value={amount}
                  onChange={(event) => setAmount(event.target.value)}
                />
              </label>
              <label>
                {text.topupPaidOn}
                <input
                  required
                  type="date"
                  value={paidOn}
                  onChange={(event) => setPaidOn(event.target.value)}
                />
              </label>
              <label>
                {text.topupReference}
                <input
                  required
                  maxLength={160}
                  value={reference}
                  onChange={(event) => setReference(event.target.value)}
                />
              </label>
              <label>
                {text.topupProof}
                <input
                  required
                  type="file"
                  accept="application/pdf,image/jpeg,image/png"
                  onChange={(event) => setFile(event.target.files?.[0] ?? null)}
                />
              </label>
              {error ? (
                <p className="form-error" role="alert">
                  {error}
                </p>
              ) : null}
              <button className="button" disabled={busy}>
                {busy ? text.working : text.topupSubmit}
              </button>
            </form>
          </section>
          <section className="wallet-panel wallet-history">
            <h2>{text.topupHistory}</h2>
            {items === null ? (
              <p>{text.checkingSession}</p>
            ) : items.length === 0 ? (
              <p>{text.topupEmpty}</p>
            ) : (
              <ul>
                {items.map((item) => (
                  <li key={item._id}>
                    <div>
                      <strong>{formatInvoicePaise(item.amountPaise)}</strong>
                      <span>{new Date(item.createdAt).toLocaleDateString('en-IN')}</span>
                    </div>
                    <span className={`wallet-status wallet-status--${item.status}`}>
                      {item.status}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </aside>
      </div>
    </section>
  );
}

function formatInvoicePaise(paise: number): string {
  const rupees = Math.floor(paise / 100);
  const remainder = String(paise % 100).padStart(2, '0');
  return `₹${new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 }).format(rupees)}.${remainder}`;
}

function amountToPaise(value: string): number | undefined {
  if (!/^\d+(?:\.\d{1,2})?$/u.test(value)) return undefined;
  const [rupees, paise = ''] = value.split('.');
  const amount = Number(rupees) * 100 + Number(paise.padEnd(2, '0'));
  return Number.isSafeInteger(amount) ? amount : undefined;
}

function paiseToInput(paise: number): string {
  return `${Math.floor(paise / 100)}.${String(paise % 100).padStart(2, '0')}`;
}

function PartnerProfile() {
  const navigate = useNavigate();
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [totp, setTotp] = useState<{ secret: string; otpauthUrl: string } | null>(null);
  const [code, setCode] = useState('');
  const [recovery, setRecovery] = useState<string[] | null>(null);
  const [documents, setDocuments] = useState<KycDocument[]>([]);
  const [documentBusy, setDocumentBusy] = useState(false);
  useEffect(() => {
    let active = true;
    void Promise.all([
      apiRequest<Session>('/auth/me'),
      apiRequest<Profile>('/partners/me/profile'),
      apiRequest<KycDocument[]>('/partners/me/kyc-documents'),
    ])
      .then(([current, details, kycDocuments]) => {
        if (active) {
          setSession(current);
          setProfile(details);
          setDocuments(kycDocuments);
        }
      })
      .catch((caught: unknown) => {
        if (active) setError(caught instanceof Error ? caught.message : text.profileLoadFailed);
      });
    return () => {
      active = false;
    };
  }, []);
  async function updateProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!profile) return;
    const data = new FormData(event.currentTarget);
    setError('');
    setNotice('');
    try {
      const updated = await apiRequest<Profile>('/partners/me/profile', {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name: data.get('name'), mobile: data.get('mobile') || null }),
      });
      setProfile(updated);
      setNotice(text.profileSaved);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : text.saveFailed);
    }
  }
  async function uploadKycDocument(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const file = data.get('document');
    if (!(file instanceof File) || !file.size) {
      setError(text.chooseDocument);
      return;
    }
    setError('');
    setNotice('');
    setDocumentBusy(true);
    try {
      const prepared = await apiRequest<{
        id: string;
        uploadUrl: string;
        headers: Record<string, string>;
      }>('/partners/me/kyc-documents', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          documentType: data.get('documentType'),
          contentType: file.type,
          size: file.size,
          ...(data.get('expiresAt')
            ? { expiresAt: new Date(`${data.get('expiresAt')}T00:00:00.000Z`).toISOString() }
            : {}),
        }),
      });
      const uploaded = await fetch(prepared.uploadUrl, {
        method: 'PUT',
        headers: prepared.headers,
        body: file,
      });
      if (!uploaded.ok) throw new Error(text.documentUploadFailed);
      await apiRequest<void>(`/partners/me/kyc-documents/${prepared.id}/complete`, {
        method: 'POST',
      });
      setDocuments(await apiRequest<KycDocument[]>('/partners/me/kyc-documents'));
      setNotice(text.documentUploaded);
      form.reset();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : text.documentUploadFailed);
    } finally {
      setDocumentBusy(false);
    }
  }
  async function openKycDocument(id: string) {
    try {
      const link = await apiRequest<{ url: string }>(`/partners/me/kyc-documents/${id}/url`);
      window.open(link.url, '_blank', 'noopener,noreferrer');
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : text.documentOpenFailed);
    }
  }
  async function changePassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setError('');
    setNotice('');
    try {
      await apiRequest<void>('/partners/me/password', {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          currentPassword: data.get('currentPassword'),
          newPassword: data.get('newPassword'),
        }),
      });
      setNotice(text.passwordChanged);
      event.currentTarget.reset();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : text.saveFailed);
    }
  }
  async function beginTotp() {
    setError('');
    try {
      setTotp(await apiRequest('/auth/partner/2fa/setup', { method: 'POST' }));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : text.totpSetupFailed);
    }
  }
  async function verifyTotp(event: FormEvent) {
    event.preventDefault();
    setError('');
    try {
      const result = await apiRequest<{ recoveryCodes: string[] }>('/auth/partner/2fa/verify', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ code }),
      });
      setRecovery(result.recoveryCodes);
      setTotp(null);
      if (profile) setProfile({ ...profile, totpEnabled: true });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : text.totpVerifyFailed);
    }
  }
  async function logout() {
    try {
      await apiRequest<void>('/auth/logout', { method: 'POST' });
    } finally {
      sessionStorage.removeItem('crm_csrf_token');
      navigate('/partner/login');
    }
  }
  if (!session || !profile)
    return (
      <main className="admin-content" aria-live="polite">
        {text.loadingProfile}
      </main>
    );
  return (
    <>
      <PartnerNavigation permissions={session.permissions} />
      <main className="admin-content">
        <div className="page-heading">
          <div>
            <p className="eyebrow">{text.account}</p>
            <h1>{text.profile}</h1>
            <p>{text.profileDescription}</p>
          </div>
          <button className="button button--quiet" onClick={() => void logout()}>
            {text.signOut}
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
        {recovery ? (
          <section className="user-card">
            <h2>{text.saveRecoveryCodes}</h2>
            <p>{text.recoveryCodesOnce}</p>
            <pre className="recovery-codes">{recovery.join('\n')}</pre>
            <button className="button" onClick={() => setRecovery(null)}>
              {text.savedCodes}
            </button>
          </section>
        ) : null}
        <div className="partner-profile-grid">
          <section className="user-card">
            <h2>{text.profileDetails}</h2>
            <p className="muted">{profile.email}</p>
            <form onSubmit={(event) => void updateProfile(event)} className="profile-form">
              <label>
                {text.name}
                <input name="name" required maxLength={160} defaultValue={profile.name} />
              </label>
              <label>
                {text.mobile}
                <input name="mobile" maxLength={32} defaultValue={profile.mobile ?? ''} />
              </label>
              <button className="button">{text.saveProfile}</button>
            </form>
          </section>
          <section className="user-card">
            <h2>{text.changePassword}</h2>
            <form onSubmit={(event) => void changePassword(event)} className="profile-form">
              <label>
                {text.currentPassword}
                <input
                  name="currentPassword"
                  type="password"
                  autoComplete="current-password"
                  required
                />
              </label>
              <label>
                {text.newPassword}
                <input
                  name="newPassword"
                  type="password"
                  autoComplete="new-password"
                  minLength={12}
                  required
                />
              </label>
              <button className="button">{text.updatePassword}</button>
            </form>
          </section>
          <section className="user-card">
            <h2>{text.twoFactor}</h2>
            {profile.totpEnabled ? (
              <p className="form-notice">{text.totpEnabled}</p>
            ) : totp ? (
              <>
                <p>{text.authenticatorSetupHint}</p>
                <code className="totp-secret">{totp.secret}</code>
                <p>
                  <a href={totp.otpauthUrl}>{text.openAuthenticator}</a>
                </p>
                <form onSubmit={(event) => void verifyTotp(event)} className="profile-form">
                  <label>
                    {text.authenticatorCode}
                    <input
                      inputMode="numeric"
                      pattern="[0-9]{6}"
                      required
                      value={code}
                      onChange={(event) => setCode(event.target.value)}
                    />
                  </label>
                  <button className="button">{text.enableTwoFactor}</button>
                </form>
              </>
            ) : (
              <>
                <p>{text.totpOptional}</p>
                <button className="button" onClick={() => void beginTotp()}>
                  {text.setupTwoFactor}
                </button>
              </>
            )}
          </section>
          <section className="user-card">
            <h2>{text.kycDocuments}</h2>
            <p>{text.kycDescription}</p>
            <form onSubmit={(event) => void uploadKycDocument(event)} className="profile-form">
              <label>
                {text.documentType}
                <input name="documentType" pattern="[a-z][a-z0-9_-]{1,79}" required />
              </label>
              <label>
                {text.documentFile}
                <input
                  name="document"
                  type="file"
                  accept="application/pdf,image/jpeg,image/png"
                  required
                />
              </label>
              <label>
                {text.documentExpiry}
                <input name="expiresAt" type="date" min={new Date().toISOString().slice(0, 10)} />
              </label>
              <button className="button" disabled={documentBusy}>
                {documentBusy ? text.uploadingDocument : text.uploadDocument}
              </button>
            </form>
            <ul className="kyc-document-list">
              {documents.map((document) => (
                <li key={document._id}>
                  <span>
                    <strong>{document.documentType}</strong> · {document.status}
                    {document.expiresAt
                      ? ` · ${new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeZone: 'Asia/Kolkata' }).format(new Date(document.expiresAt))}`
                      : ''}
                  </span>
                  {document.status === 'uploaded' ? (
                    <button
                      className="button button--quiet"
                      onClick={() => void openKycDocument(document._id)}
                    >
                      {text.viewDocument}
                    </button>
                  ) : null}
                </li>
              ))}
            </ul>
          </section>
          <PartnerSecureDetails />
        </div>
      </main>
    </>
  );
}

function PartnerSecureDetails() {
  const [masked, setMasked] = useState<{
    pan: string;
    bankAccount: string;
    bankIfsc: string;
  } | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  useEffect(() => {
    void apiRequest<{ pan: string; bankAccount: string; bankIfsc: string }>(
      '/partners/me/secure-details',
    )
      .then(setMasked)
      .catch(() => undefined);
  }, []);
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    setError('');
    setNotice('');
    try {
      const details = await apiRequest<{ pan: string; bankAccount: string; bankIfsc: string }>(
        '/partners/me/secure-details',
        {
          method: 'PUT',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            pan: data.get('pan'),
            bankAccount: data.get('bankAccount'),
            bankIfsc: data.get('bankIfsc'),
          }),
        },
      );
      setMasked(details);
      form.reset();
      setNotice(text.secureDetailsSaved);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : text.secureDetailsFailed);
    }
  }
  return (
    <section className="user-card">
      <h2>{text.secureDetails}</h2>
      <p>
        {masked
          ? `${text.savedSecureDetails}: ${masked.pan} · ${masked.bankAccount} · ${masked.bankIfsc}`
          : text.secureDetailsHint}
      </p>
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
      <form onSubmit={(event) => void save(event)} className="profile-form">
        <label>
          {text.pan}
          <input
            name="pan"
            autoComplete="off"
            maxLength={10}
            pattern="[A-Za-z]{5}[0-9]{4}[A-Za-z]"
            required
          />
        </label>
        <label>
          {text.bankAccount}
          <input
            name="bankAccount"
            type="password"
            inputMode="numeric"
            autoComplete="off"
            minLength={6}
            maxLength={18}
            pattern="[0-9]{6,18}"
            required
          />
        </label>
        <label>
          {text.bankIfsc}
          <input
            name="bankIfsc"
            autoComplete="off"
            maxLength={11}
            pattern="[A-Za-z]{4}0[A-Za-z0-9]{6}"
            required
          />
        </label>
        <button className="button">{text.saveSecureDetails}</button>
      </form>
    </section>
  );
}

function PartnerFeature() {
  return (
    <main className="admin-content">
      <h1>{text.featureTitle}</h1>
      <p>{text.featureComingSoon}</p>
      <Link to="/partner/profile">{text.backToProfile}</Link>
    </main>
  );
}
