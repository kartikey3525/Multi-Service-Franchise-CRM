import { useEffect, useState, type FormEvent } from 'react';
import { apiRequest } from '../../lib/api';
import messages from '../../messages/en.json';

type LedgerExplorer = {
  items: Array<{
    _id: string;
    partnerId: string;
    sequence: number;
    type: string;
    amountPaise: number;
    balanceAfterPaise: number;
    referenceType: string;
    referenceId: string;
    memo: string;
    createdAt: string;
  }>;
  page: number;
  pageSize: number;
  total: number;
  walletFloat: { currency: 'INR'; balancePaise: number; heldPaise: number; availablePaise: number };
  alerts: Array<{
    walletId: string;
    cachedBalancePaise: number;
    ledgerBalancePaise: number;
    cachedHeldPaise: number;
    ledgerHeldPaise: number;
    detectedAt: string;
  }>;
};
const copy = messages.adminArea;

export function AdminWalletLedgerPage() {
  const [data, setData] = useState<LedgerExplorer | null>(null);
  const [partnerId, setPartnerId] = useState('');
  const [type, setType] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [error, setError] = useState('');
  async function load(event?: FormEvent) {
    event?.preventDefault();
    const query = new URLSearchParams();
    if (partnerId) query.set('partnerId', partnerId);
    if (type) query.set('type', type);
    if (from) query.set('from', new Date(`${from}T00:00:00.000Z`).toISOString());
    if (to) query.set('to', new Date(`${to}T23:59:59.999Z`).toISOString());
    try {
      setData(await apiRequest<LedgerExplorer>(`/admin/wallet/ledger?${query.toString()}`));
      setError('');
    } catch {
      setError(copy.ledgerLoadFailed);
    }
  }
  useEffect(() => {
    void load();
  }, []);
  return (
    <main className="admin-content">
      <h1>{copy.ledgerExplorer}</h1>
      {data ? (
        <p>
          {copy.walletFloat}: {format(data.walletFloat.balancePaise)} · {copy.walletHeld}:{' '}
          {format(data.walletFloat.heldPaise)} · {copy.walletAvailable}:{' '}
          {format(data.walletFloat.availablePaise)}
        </p>
      ) : null}
      {data?.alerts.map((alert) => (
        <article className="admin-card" role="status" key={alert.walletId}>
          <strong>{copy.reconciliationMismatch}</strong>
          <p>
            {copy.walletId}: {alert.walletId} · {new Date(alert.detectedAt).toLocaleString('en-IN')}
          </p>
          <p>
            {copy.reconciliationBalances}: {alert.cachedBalancePaise} / {alert.ledgerBalancePaise}{' '}
            {copy.paise}
          </p>
          <p>
            {copy.reconciliationHeld}: {alert.cachedHeldPaise} / {alert.ledgerHeldPaise}{' '}
            {copy.paise}
          </p>
        </article>
      ))}
      <form onSubmit={(event) => void load(event)}>
        <label>
          {copy.partnerId}
          <input value={partnerId} onChange={(event) => setPartnerId(event.target.value)} />
        </label>
        <label>
          {copy.entryType}
          <select value={type} onChange={(event) => setType(event.target.value)}>
            <option value="">{copy.allTypes}</option>
            {[
              'topup',
              'hold',
              'hold_release',
              'order_debit',
              'commission',
              'commission_reversal',
              'refund',
              'adjustment',
              'payout',
            ].map((value) => (
              <option key={value}>{value}</option>
            ))}
          </select>
        </label>
        <label>
          {copy.dateFrom}
          <input type="date" value={from} onChange={(event) => setFrom(event.target.value)} />
        </label>
        <label>
          {copy.dateTo}
          <input type="date" value={to} onChange={(event) => setTo(event.target.value)} />
        </label>
        <button className="button">{copy.applyFilters}</button>
      </form>
      {error ? (
        <p role="alert" className="form-error">
          {error}
        </p>
      ) : null}
      {data ? (
        <>
          <p>
            {copy.entries}: {data.total}
          </p>
          <div className="admin-list">
            {data.items.map((entry) => (
              <article className="admin-card" key={entry._id}>
                <strong>
                  {entry.type} · {entry.amountPaise} {copy.paise}
                </strong>
                <p>
                  {new Date(entry.createdAt).toLocaleString('en-IN')} · {copy.partnerId}:{' '}
                  {entry.partnerId} · #{entry.sequence}
                </p>
                <p>
                  {entry.referenceType}:{entry.referenceId} · {entry.memo}
                </p>
              </article>
            ))}
          </div>
        </>
      ) : null}
    </main>
  );
}

function format(paise: number): string {
  const rupees = Math.floor(paise / 100);
  return `₹${new Intl.NumberFormat('en-IN').format(rupees)}.${String(paise % 100).padStart(2, '0')}`;
}
