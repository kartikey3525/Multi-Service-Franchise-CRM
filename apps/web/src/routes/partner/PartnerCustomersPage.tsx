import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { apiRequest, ApiRequestError } from '../../lib/api';
import messages from '../../messages/en.json';

const copy = messages.partnerArea;
type Customer = {
  id: string;
  name: string;
  mobile: string;
  email: string | null;
  businessName: string | null;
  billingAddress: string | null;
  billingState: string | null;
  gstin: string | null;
  businesses: { name: string; gstin?: string; billingState?: string; billingAddress?: string }[];
  panPresent: boolean;
  notes: string | null;
  status: 'active' | 'inactive';
};
type CustomerDetail = Customer & {
  serviceHistory: {
    orderRef: string;
    serviceName: string;
    status: string;
    createdAt: string | null;
    completedAt: string | null;
  }[];
};
type Draft = {
  name: string;
  mobile: string;
  email: string;
  businessName: string;
  billingAddress: string;
  billingState: string;
  gstin: string;
  businesses: string;
  notes: string;
};
const blank: Draft = {
  name: '',
  mobile: '',
  email: '',
  businessName: '',
  billingAddress: '',
  billingState: '',
  gstin: '',
  businesses: '',
  notes: '',
};

export function PartnerCustomersPage() {
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [permissions, setPermissions] = useState<string[]>([]);
  const [draft, setDraft] = useState<Draft>(blank);
  const [editing, setEditing] = useState<Customer | null>(null);
  const [search, setSearch] = useState('');
  const [duplicateFields, setDuplicateFields] = useState<string[]>([]);
  const [duplicateAcknowledged, setDuplicateAcknowledged] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [deactivateTarget, setDeactivateTarget] = useState<Customer | null>(null);
  const [detail, setDetail] = useState<CustomerDetail | null>(null);
  const [csvSource, setCsvSource] = useState('');
  const [csvPreview, setCsvPreview] = useState<{
    accepted: { row: number }[];
    issues: { row: number; field: string; code: string }[];
  } | null>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  async function load() {
    const [result, session] = await Promise.all([
      apiRequest<{ items: Customer[] }>('/customers'),
      apiRequest<{ permissions: string[] }>('/auth/me'),
    ]);
    setCustomers(result.items);
    setPermissions(session.permissions);
  }
  useEffect(() => {
    void load().catch(() => setError(copy.customersLoadFailed));
  }, []);

  const visible = useMemo(() => {
    const term = search.trim().toLowerCase();
    return customers.filter(
      (item) =>
        !term ||
        [item.name, item.mobile, item.businessName ?? '', item.gstin ?? ''].some((value) =>
          value.toLowerCase().includes(term),
        ),
    );
  }, [customers, search]);

  function reset() {
    setDraft(blank);
    setEditing(null);
    setDuplicateFields([]);
    setDuplicateAcknowledged(false);
    setDeactivateTarget(null);
  }
  function edit(customer: Customer) {
    setEditing(customer);
    setDraft({
      name: customer.name,
      mobile: customer.mobile,
      email: customer.email ?? '',
      businessName: customer.businessName ?? '',
      billingAddress: customer.billingAddress ?? '',
      billingState: customer.billingState ?? '',
      gstin: customer.gstin ?? '',
      businesses: customer.businesses
        .map((item) =>
          [item.name, item.gstin ?? '', item.billingState ?? '', item.billingAddress ?? ''].join(
            '|',
          ),
        )
        .join('\n'),
      notes: customer.notes ?? '',
    });
    setDuplicateFields([]);
    setDuplicateAcknowledged(false);
  }
  async function save(event?: FormEvent): Promise<void> {
    event?.preventDefault();
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const businesses = draft.businesses
        .split('\n')
        .map((line) => line.split('|').map((value) => value.trim()))
        .filter((parts) => parts.some(Boolean))
        .map(([name, gstin, billingState, billingAddress]) => ({
          name,
          gstin,
          billingState,
          billingAddress,
        }));
      const body = { ...draft, businesses, duplicateAcknowledged };
      await apiRequest<Customer>(editing ? `/customers/${editing.id}` : '/customers', {
        method: editing ? 'PATCH' : 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });
      setNotice(editing ? copy.customerUpdated : copy.customerCreated);
      reset();
      await load();
    } catch (cause) {
      if (cause instanceof ApiRequestError && cause.code === 'POSSIBLE_DUPLICATE') {
        const fields = (cause.details as { matchedFields?: string[] } | undefined)?.matchedFields;
        setDuplicateFields(fields ?? [copy.possibleDuplicate]);
        setDuplicateAcknowledged(false);
      } else setError(cause instanceof Error ? cause.message : copy.customerSaveFailed);
    } finally {
      setBusy(false);
    }
  }
  async function showDetail(customer: Customer) {
    try {
      const result = await apiRequest<CustomerDetail>(`/customers/${customer.id}`);
      setDetail(result);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : copy.customersLoadFailed);
    }
  }
  async function previewCsv(file: File | undefined) {
    if (!file) return;
    const text = await file.text();
    setCsvSource(text);
    try {
      const result = await apiRequest<NonNullable<typeof csvPreview>>('/customers/import/preview', {
        method: 'POST',
        headers: { 'content-type': 'text/csv' },
        body: text,
      });
      setCsvPreview(result);
    } catch (cause) {
      setCsvPreview(null);
      setError(cause instanceof Error ? cause.message : copy.customerSaveFailed);
    }
  }
  async function applyCsv() {
    setBusy(true);
    try {
      const result = await apiRequest<{ importedCount: number }>('/customers/import', {
        method: 'POST',
        headers: { 'content-type': 'text/csv' },
        body: csvSource,
      });
      setNotice(`${result.importedCount} ${copy.csvImported}`);
      setCsvSource('');
      setCsvPreview(null);
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : copy.customerSaveFailed);
    } finally {
      setBusy(false);
    }
  }
  async function deactivate(customer: Customer) {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await apiRequest(`/customers/${customer.id}/deactivate`, { method: 'POST' });
      setNotice(copy.customerDeactivated);
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : copy.customerSaveFailed);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <PartnerNavigation permissions={permissions} />
      <main className="admin-content customer-page">
        <header className="page-heading">
          <div>
            <p className="eyebrow">{copy.customersEyebrow}</p>
            <h1>{copy.customersTitle}</h1>
            <p>{copy.customersDescription}</p>
          </div>
          <Link className="button button--quiet" to="/partner/profile">
            {copy.backToProfile}
          </Link>
        </header>
        {error && (
          <p role="alert" className="form-error">
            {error}
          </p>
        )}
        {notice && (
          <p role="status" className="form-notice">
            {notice}
          </p>
        )}
        <div className="customer-workspace">
          <section className="user-card customer-editor">
            <p className="eyebrow">{editing ? copy.editCustomer : copy.newCustomer}</p>
            <h2>{editing ? copy.updateCustomer : copy.addCustomer}</h2>
            <form onSubmit={(event) => void save(event)} className="customer-form">
              <label>
                {copy.customerName}
                <input
                  required
                  maxLength={160}
                  value={draft.name}
                  onChange={(event) => setDraft({ ...draft, name: event.target.value })}
                />
              </label>
              <label>
                {copy.customerMobile}
                <input
                  required
                  maxLength={32}
                  inputMode="tel"
                  value={draft.mobile}
                  onChange={(event) => setDraft({ ...draft, mobile: event.target.value })}
                />
              </label>
              <label>
                {copy.customerEmail}
                <input
                  type="email"
                  maxLength={320}
                  value={draft.email}
                  onChange={(event) => setDraft({ ...draft, email: event.target.value })}
                />
              </label>
              <label>
                {copy.businessName}
                <input
                  maxLength={200}
                  value={draft.businessName}
                  onChange={(event) => setDraft({ ...draft, businessName: event.target.value })}
                />
              </label>
              <label>
                {copy.customerGstin}
                <input
                  maxLength={32}
                  value={draft.gstin}
                  onChange={(event) => setDraft({ ...draft, gstin: event.target.value })}
                />
              </label>
              <label className="customer-form-wide">
                {copy.customerBusinesses}
                <textarea
                  maxLength={20_000}
                  value={draft.businesses}
                  onChange={(event) => setDraft({ ...draft, businesses: event.target.value })}
                  aria-describedby="customer-business-help"
                />
                <small id="customer-business-help">{copy.customerBusinessesHelp}</small>
              </label>
              <label className="customer-form-wide">
                {copy.billingAddress}
                <textarea
                  maxLength={1000}
                  value={draft.billingAddress}
                  onChange={(event) => setDraft({ ...draft, billingAddress: event.target.value })}
                />
              </label>
              <label>
                {copy.billingState}
                <input
                  maxLength={80}
                  value={draft.billingState}
                  onChange={(event) => setDraft({ ...draft, billingState: event.target.value })}
                />
              </label>
              <label className="customer-form-wide">
                {copy.customerNotes}
                <textarea
                  maxLength={4000}
                  value={draft.notes}
                  onChange={(event) => setDraft({ ...draft, notes: event.target.value })}
                />
              </label>
              {duplicateFields.length > 0 && (
                <aside className="customer-duplicate-warning" role="alert">
                  <strong>{copy.possibleDuplicate}</strong>
                  <span>
                    {copy.duplicateFields}: {duplicateFields.join(', ')}
                  </span>
                  <p>{copy.duplicateHelp}</p>
                  <button
                    type="button"
                    className="button button--quiet"
                    onClick={() => setDuplicateAcknowledged(true)}
                  >
                    {copy.confirmDuplicate}
                  </button>
                  {duplicateAcknowledged && <span>{copy.duplicateConfirmed}</span>}
                </aside>
              )}
              <div className="customer-form-actions">
                <button
                  className="button button--primary"
                  disabled={busy || (duplicateFields.length > 0 && !duplicateAcknowledged)}
                >
                  {editing ? copy.saveCustomer : copy.createCustomer}
                </button>
                {editing && (
                  <button className="button button--quiet" type="button" onClick={reset}>
                    {copy.cancelEdit}
                  </button>
                )}
              </div>
            </form>
          </section>
          <section className="customer-list-panel" aria-labelledby="customer-list-heading">
            <header>
              <div>
                <p className="eyebrow">{copy.customerRecords}</p>
                <h2 id="customer-list-heading">{copy.customersTitle}</h2>
              </div>
              <span>{customers.length}</span>
            </header>
            <div className="customer-data-actions">
              <label className="button button--quiet">
                {copy.csvChoose}
                <input
                  type="file"
                  accept=".csv,text/csv"
                  onChange={(event) => void previewCsv(event.currentTarget.files?.[0])}
                />
              </label>
              <a className="button button--quiet" href="/api/v1/customers/export">
                {copy.csvExport}
              </a>
            </div>
            {csvPreview && (
              <section className="customer-csv-preview" aria-label={copy.csvPreviewTitle}>
                <h3>{copy.csvPreviewTitle}</h3>
                <p>
                  {csvPreview.accepted.length} {copy.csvReadyRows}
                </p>
                {csvPreview.issues.map((issue, index) => (
                  <p key={`${issue.row}-${issue.field}-${index}`} role="status">
                    {copy.csvRow} {issue.row}: {issue.field} — {issue.code}
                  </p>
                ))}
                <button
                  type="button"
                  className="button button--primary"
                  disabled={busy || !csvPreview.accepted.length}
                  onClick={() => void applyCsv()}
                >
                  {copy.csvImport}
                </button>
              </section>
            )}
            <label className="customer-search">
              {copy.searchCustomers}
              <span className="customer-search__control">
                <input
                  ref={searchInputRef}
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder={copy.searchPlaceholder}
                  type="search"
                  autoComplete="off"
                />
                {search ? (
                  <button
                    type="button"
                    aria-label={copy.clearSearch}
                    onClick={() => {
                      setSearch('');
                      searchInputRef.current?.focus();
                    }}
                  >
                    ×
                  </button>
                ) : null}
              </span>
            </label>
            {visible.length ? (
              <div className="customer-grid">
                {visible.map((customer) => (
                  <article
                    className={`customer-card ${customer.status === 'inactive' ? 'customer-card--inactive' : ''}`}
                    key={customer.id}
                  >
                    <header>
                      <div>
                        <h3>{customer.name}</h3>
                        <span>
                          {customer.status === 'active'
                            ? copy.activeCustomer
                            : copy.inactiveCustomer}
                        </span>
                      </div>
                      <span className="customer-avatar" aria-hidden="true">
                        {customer.name.slice(0, 1).toUpperCase()}
                      </span>
                    </header>
                    <dl>
                      <div>
                        <dt>{copy.customerMobile}</dt>
                        <dd>{customer.mobile}</dd>
                      </div>
                      {customer.businessName && (
                        <div>
                          <dt>{copy.businessName}</dt>
                          <dd>{customer.businessName}</dd>
                        </div>
                      )}
                      {customer.gstin && (
                        <div>
                          <dt>{copy.customerGstin}</dt>
                          <dd>{customer.gstin}</dd>
                        </div>
                      )}
                    </dl>
                    <footer>
                      <button
                        type="button"
                        className="button button--quiet"
                        onClick={() => void showDetail(customer)}
                      >
                        {copy.customerDetails}
                      </button>
                      <button
                        type="button"
                        className="button button--quiet"
                        onClick={() => edit(customer)}
                      >
                        {copy.editCustomer}
                      </button>
                      {customer.status === 'active' && (
                        <button
                          type="button"
                          className="catalogue-link-button"
                          disabled={busy}
                          onClick={() => setDeactivateTarget(customer)}
                        >
                          {copy.deactivateCustomer}
                        </button>
                      )}
                    </footer>
                    {deactivateTarget?.id === customer.id ? (
                      <aside
                        className="customer-deactivate-confirm"
                        role="group"
                        aria-label={copy.confirmDeactivation}
                      >
                        <p>{copy.confirmDeactivationText}</p>
                        <button
                          type="button"
                          className="button button--quiet"
                          disabled={busy}
                          onClick={() => setDeactivateTarget(null)}
                        >
                          {copy.cancelEdit}
                        </button>
                        <button
                          type="button"
                          className="button button--danger"
                          disabled={busy}
                          onClick={() => {
                            void deactivate(customer);
                            setDeactivateTarget(null);
                          }}
                        >
                          {copy.confirmDeactivation}
                        </button>
                      </aside>
                    ) : null}
                  </article>
                ))}
              </div>
            ) : (
              <div className="customer-empty">
                <span aria-hidden="true">＋</span>
                <strong>{copy.noCustomers}</strong>
                <p>{copy.noCustomersDescription}</p>
              </div>
            )}
            {detail && (
              <section className="customer-detail-panel" aria-labelledby="customer-detail-title">
                <header>
                  <div>
                    <p className="eyebrow">{copy.customerDetails}</p>
                    <h2 id="customer-detail-title">{detail.name}</h2>
                  </div>
                  <button
                    className="button button--quiet"
                    type="button"
                    onClick={() => setDetail(null)}
                  >
                    {copy.cancelEdit}
                  </button>
                </header>
                <h3>{copy.customerBusinesses}</h3>
                {detail.businesses.length ? (
                  <ul>
                    {detail.businesses.map((business, index) => (
                      <li key={`${business.name}-${index}`}>
                        <strong>{business.name}</strong>
                        {business.gstin ? ` · ${business.gstin}` : ''}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p>{copy.noBusinesses}</p>
                )}
                <h3>{copy.customerNotes}</h3>
                <p>{detail.notes || copy.noCustomerNotes}</p>
                <h3>{copy.serviceHistory}</h3>
                {detail.serviceHistory.length ? (
                  <ul>
                    {detail.serviceHistory.map((item) => (
                      <li key={item.orderRef}>
                        <strong>{item.serviceName}</strong> · {item.orderRef} · {item.status}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p>{copy.noServiceHistory}</p>
                )}
              </section>
            )}
          </section>
        </div>
      </main>
    </>
  );
}

function PartnerNavigation({ permissions }: { permissions: string[] }) {
  return (
    <nav className="customer-local-nav" aria-label={copy.navigation}>
      <Link to="/partner/customers">{copy.customersTitle}</Link>
      {permissions.includes('orders.view') && <Link to="/partner/orders">{copy.orders}</Link>}
      {permissions.includes('wallet.view') && <Link to="/partner/wallet">{copy.wallet}</Link>}
      {permissions.includes('partners.view') && <Link to="/partner/network">{copy.network}</Link>}
    </nav>
  );
}
