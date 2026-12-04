import { useEffect, useState } from 'react';
import { apiRequest } from '../../lib/api';
import messages from '../../messages/en.json';

type InvoiceRow = {
  id: string;
  financialYear?: string;
  invoiceNumber?: number;
  kind: string;
  partnerId?: string;
  subtotalPaise: number;
  taxPaise: number;
  totalPaise: number;
  status: string;
  issuedAt?: string;
  createdAt?: string;
};
type InvoicePage = { items: InvoiceRow[]; page: number; pageSize: number; total: number };
const copy = messages.adminArea;

export function AdminInvoicesPage() {
  const [rows, setRows] = useState<InvoiceRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [canManage, setCanManage] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busyId, setBusyId] = useState('');
  useEffect(() => {
    let active = true;
    setCanManage(
      sessionStorage.getItem('crm_admin_permissions')?.includes('invoices.manage') ?? false,
    );
    void apiRequest<InvoicePage>('/admin/invoices')
      .then((page) => {
        if (active) setRows(page.items);
      })
      .catch((caught: unknown) => {
        if (active) setError(caught instanceof Error ? caught.message : copy.invoiceLoadFailed);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  async function action(invoice: InvoiceRow, kind: 'void' | 'credit-note') {
    setBusyId(invoice.id);
    setError('');
    setNotice('');
    try {
      const result = await apiRequest<{ id: string; status: string }>(
        `/admin/invoices/${encodeURIComponent(invoice.id)}/${kind}`,
        { method: 'POST', body: JSON.stringify({}) },
      );
      if (kind === 'void') {
        setRows((items) =>
          items.map((item) => (item.id === invoice.id ? { ...item, status: 'void' } : item)),
        );
        setNotice(copy.invoiceVoided);
      } else {
        setNotice(`${copy.creditNoteIssued} · ${result.id}`);
        const refreshed = await apiRequest<InvoicePage>('/admin/invoices');
        setRows(refreshed.items);
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : copy.invoiceActionFailed);
    } finally {
      setBusyId('');
    }
  }

  return (
    <>
      <main className="admin-content">
        <div className="page-heading">
          <div>
            <p className="eyebrow">{copy.billing}</p>
            <h1>{copy.invoiceTitle}</h1>
            <p>{copy.invoiceDescription}</p>
          </div>
          <button
            className="button button--quiet"
            onClick={() => {
              setLoading(true);
              void apiRequest<InvoicePage>('/admin/invoices')
                .then((page) => setRows(page.items))
                .catch(() => setError(copy.invoiceLoadFailed))
                .finally(() => setLoading(false));
            }}
          >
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
        {loading ? (
          <section className="user-card" role="status" aria-busy="true">
            {copy.loadingInvoices}
          </section>
        ) : rows.length === 0 ? (
          <section className="user-card">
            <strong>{copy.noAdminInvoices}</strong>
            <p className="muted-copy">{copy.invoiceDescription}</p>
          </section>
        ) : (
          <section className="user-card" aria-label={copy.adminInvoiceList}>
            <div className="invoice-list">
              {rows.map((invoice) => (
                <article className="invoice-row" key={invoice.id}>
                  <div>
                    <strong>
                      {invoice.financialYear
                        ? `${invoice.financialYear}/${invoice.invoiceNumber ?? ''}`
                        : copy.draftInvoice}
                    </strong>
                    <span>
                      {invoice.kind.replaceAll('_', ' ')} ·{' '}
                      {invoice.partnerId ?? copy.noPartnerLink}
                    </span>
                  </div>
                  <div>
                    <strong>{formatPaise(invoice.totalPaise)}</strong>
                    <span>{invoice.status}</span>
                  </div>
                  {canManage && invoice.status === 'draft' ? (
                    <button
                      className="button button--quiet"
                      disabled={busyId === invoice.id}
                      onClick={() => void action(invoice, 'void')}
                    >
                      {copy.voidDraft}
                    </button>
                  ) : canManage &&
                    (invoice.status === 'issued' || invoice.status === 'paid') &&
                    invoice.kind !== 'credit_note' ? (
                    <button
                      className="button button--quiet"
                      disabled={busyId === invoice.id}
                      onClick={() => void action(invoice, 'credit-note')}
                    >
                      {copy.issueCreditNote}
                    </button>
                  ) : null}
                </article>
              ))}
            </div>
          </section>
        )}
      </main>
    </>
  );
}

function formatPaise(paise: number): string {
  const rupees = Math.floor(paise / 100);
  const remainder = String(paise % 100).padStart(2, '0');
  return `₹${new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 }).format(rupees)}.${remainder}`;
}
