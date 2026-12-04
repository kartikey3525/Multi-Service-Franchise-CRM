import { useEffect, useState, type FormEvent } from 'react';
import { apiRequest } from '../../lib/api';
import messages from '../../messages/en.json';

type Topup = {
  _id: string;
  partnerId: string;
  amountPaise: number;
  paidOn: string;
  reference: string;
  proofUrl: string;
  createdAt: string;
};
const copy = messages.adminArea;

export function AdminTopupsPage() {
  const [items, setItems] = useState<Topup[] | null>(null);
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState('');
  async function refresh() {
    const page = await apiRequest<{ items: Topup[] }>('/admin/topup-requests');
    setItems(page.items);
  }
  useEffect(() => {
    void refresh().catch(() => setError(copy.topupLoadFailed));
  }, []);
  async function decide(id: string, decision: 'approve' | 'reject', event?: FormEvent) {
    event?.preventDefault();
    setError('');
    setNotice('');
    setBusy(id);
    try {
      await apiRequest(`/admin/topup-requests/${id}/${decision}`, {
        method: 'POST',
        ...(decision === 'reject'
          ? {
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify({ reason: reasons[id] ?? '' }),
            }
          : {}),
      });
      setNotice(decision === 'approve' ? copy.topupApproved : copy.topupRejected);
      await refresh();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : copy.topupActionFailed);
    } finally {
      setBusy('');
    }
  }
  return (
    <section className="admin-content">
      <header className="page-heading">
        <p className="eyebrow">{copy.walletReview}</p>
        <h1>{copy.topupTitle}</h1>
        <p>{copy.topupReviewDescription}</p>
      </header>
      {error ? (
        <p className="form-error" role="alert">
          {error}
        </p>
      ) : null}
      {notice ? <p role="status">{notice}</p> : null}
      {items === null ? (
        <p>{copy.working}</p>
      ) : items.length === 0 ? (
        <p>{copy.noTopups}</p>
      ) : (
        <div className="admin-list">
          {items.map((item) => (
            <article className="admin-card" key={item._id}>
              <div className="admin-card-heading">
                <div>
                  <h2>{copy.topupRequest}</h2>
                  <p>
                    {copy.reference}: {item.reference}
                  </p>
                </div>
                <strong>
                  {item.amountPaise} {copy.paise}
                </strong>
              </div>
              <p>
                {copy.paidOn}: {new Date(item.paidOn).toLocaleDateString()}
              </p>
              <a
                className="button button-secondary"
                href={item.proofUrl}
                target="_blank"
                rel="noreferrer"
              >
                {copy.viewProof}
              </a>
              <div className="admin-actions">
                <button
                  className="button"
                  disabled={busy === item._id}
                  onClick={() => void decide(item._id, 'approve')}
                >
                  {copy.approveTopup}
                </button>
                <form onSubmit={(event) => void decide(item._id, 'reject', event)}>
                  <label>
                    {copy.rejectionReason}
                    <input
                      required
                      maxLength={500}
                      value={reasons[item._id] ?? ''}
                      onChange={(event) =>
                        setReasons({ ...reasons, [item._id]: event.target.value })
                      }
                    />
                  </label>
                  <button className="button button-secondary" disabled={busy === item._id}>
                    {copy.rejectTopup}
                  </button>
                </form>
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
