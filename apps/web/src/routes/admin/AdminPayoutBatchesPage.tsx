import { useEffect, useState, type FormEvent } from 'react';
import { apiRequest, ApiRequestError } from '../../lib/api';
import en from '../../messages/en.json';
import hi from '../../messages/hi.json';

type Candidate = { id: string; partnerCode: string; amountPaise: number; createdAt: string };
type Batch = {
  id: string;
  status: string;
  totalPaise: number;
  itemCount: number;
  tdsPaise: number;
  netPaise: number;
};
const dictionaries = { en: en.payoutBatchesAdmin, hi: hi.payoutBatchesAdmin };

export function AdminPayoutBatchesPage() {
  const [language, setLanguage] = useState<'en' | 'hi'>('en');
  const copy = dictionaries[language];
  const [items, setItems] = useState<Candidate[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [batch, setBatch] = useState<Batch | null>(null);
  const [bankReference, setBankReference] = useState('');
  const [closed, setClosed] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  async function load() {
    setLoading(true);
    try {
      const result = await apiRequest<{ items: Candidate[] }>('/admin/payout-batches/requests');
      setItems(result.items);
      setClosed(false);
      setError('');
    } catch (caught) {
      if (caught instanceof ApiRequestError && caught.status === 423) {
        setClosed(true);
        setItems([]);
        setError('');
      } else setError(copy.loadFailed);
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => {
    void load();
  }, []);

  async function createBatch(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const result = await apiRequest<{ batch: Batch }>('/admin/payout-batches', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ requestIds: selected }),
      });
      setBatch(result.batch);
      setSelected([]);
      setNotice(copy.created);
      await load();
    } catch {
      setError(copy.actionFailed);
    } finally {
      setBusy(false);
    }
  }

  async function exportCsv() {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const csrfToken = sessionStorage.getItem('crm_csrf_token');
      const response = await fetch(`/api/v1/admin/payout-batches/${batch?.id}/export.csv`, {
        credentials: 'include',
        headers: csrfToken ? { 'x-csrf-token': csrfToken } : {},
      });
      if (!response.ok) throw new Error('closed');
      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement('a');
      link.href = url;
      link.download = `payout-${batch?.id}.csv`;
      link.click();
      URL.revokeObjectURL(url);
      setBatch((current) => (current ? { ...current, status: 'exported' } : current));
      setNotice(copy.exported);
    } catch {
      setError(copy.actionFailed);
    } finally {
      setBusy(false);
    }
  }

  async function markPaid(event: FormEvent) {
    event.preventDefault();
    if (!batch) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await apiRequest(`/admin/payout-batches/${batch.id}/paid`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ bankReference }),
      });
      setNotice(copy.paid);
      setBankReference('');
      setBatch(null);
      await load();
    } catch {
      setError(copy.actionFailed);
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="payout-batches page-shell" aria-labelledby="payout-batches-title">
      <header className="payout-batches__header">
        <div>
          <p className="eyebrow">{copy.eyebrow}</p>
          <h1 id="payout-batches-title">{copy.title}</h1>
          <p>{copy.intro}</p>
        </div>
        <button
          className="button button--quiet"
          type="button"
          onClick={() => setLanguage(language === 'en' ? 'hi' : 'en')}
          aria-label={copy.language}
        >
          {language === 'en' ? 'हिन्दी' : 'English'}
        </button>
      </header>
      <section className="payout-batches__gate" aria-live="polite">
        <strong>{closed ? copy.closedTitle : copy.gateTitle}</strong>
        <p>{closed ? copy.closedText : copy.gateText}</p>
      </section>
      {error && (
        <p role="alert" className="form-error">
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className="form-success">
          {notice}
        </p>
      )}
      {loading ? (
        <section className="panel" aria-busy="true">
          {copy.loading}
        </section>
      ) : closed ? (
        <section className="empty-state">
          <h2>{copy.closedTitle}</h2>
          <p>{copy.closedText}</p>
        </section>
      ) : (
        <div className="payout-batches__layout">
          <form className="panel payout-batches__requests" onSubmit={createBatch}>
            <h2>{copy.requestsTitle}</h2>
            {items.length ? (
              <ul>
                {items.map((item) => (
                  <li key={item.id}>
                    <label>
                      <input
                        type="checkbox"
                        checked={selected.includes(item.id)}
                        onChange={(event) =>
                          setSelected(
                            event.target.checked
                              ? [...selected, item.id]
                              : selected.filter((id) => id !== item.id),
                          )
                        }
                      />
                      <span>
                        <strong>{item.partnerCode}</strong>
                        <small>{item.createdAt.slice(0, 10)}</small>
                      </span>
                      <b>
                        {item.amountPaise.toLocaleString(language === 'hi' ? 'hi-IN' : 'en-IN')}{' '}
                        {copy.paise}
                      </b>
                    </label>
                  </li>
                ))}
              </ul>
            ) : (
              <p>{copy.noRequests}</p>
            )}
            <button className="button" type="submit" disabled={busy || !selected.length}>
              {busy ? copy.working : copy.createBatch}
            </button>
          </form>
          {batch && (
            <section className="panel payout-batches__summary">
              <h2>{copy.batchTitle}</h2>
              <dl>
                <div>
                  <dt>{copy.items}</dt>
                  <dd>{batch.itemCount}</dd>
                </div>
                <div>
                  <dt>{copy.gross}</dt>
                  <dd>
                    {batch.totalPaise} {copy.paise}
                  </dd>
                </div>
                <div>
                  <dt>{copy.withheld}</dt>
                  <dd>
                    {batch.tdsPaise} {copy.paise}
                  </dd>
                </div>
                <div>
                  <dt>{copy.net}</dt>
                  <dd>
                    {batch.netPaise} {copy.paise}
                  </dd>
                </div>
              </dl>
              <button
                className="button button--quiet"
                type="button"
                disabled={busy}
                onClick={() => void exportCsv()}
              >
                {copy.exportCsv}
              </button>
              <form onSubmit={markPaid}>
                <label>
                  {copy.bankReference}
                  <input
                    value={bankReference}
                    minLength={3}
                    maxLength={120}
                    onChange={(event) => setBankReference(event.target.value)}
                    required
                  />
                </label>
                <button className="button" disabled={busy || batch.status !== 'exported'}>
                  {copy.markPaid}
                </button>
              </form>
            </section>
          )}
        </div>
      )}
    </main>
  );
}
