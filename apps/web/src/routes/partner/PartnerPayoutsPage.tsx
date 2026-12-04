import { useEffect, useState, type FormEvent } from 'react';
import { ApiRequestError, apiRequest } from '../../lib/api';
import { Button, Card, EmptyState, FormField, Input, Skeleton, Toast } from '../../components/ui';
import en from '../../messages/en.json';
import hi from '../../messages/hi.json';

type PayoutItem = { id: string; amountPaise: number; status: string; createdAt: string };
type PayoutResponse = { availablePaise: number; items: PayoutItem[] };
const copy = { en: en.partnerPayouts, hi: hi.partnerPayouts };

export function PartnerPayoutsPage() {
  const [hindi, setHindi] = useState(false);
  const text = copy[hindi ? 'hi' : 'en'];
  const [data, setData] = useState<PayoutResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [closed, setClosed] = useState(false);
  const [error, setError] = useState('');
  const [amount, setAmount] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');

  async function load() {
    setLoading(true);
    setError('');
    try {
      setData(await apiRequest<PayoutResponse>('/payout-requests'));
      setClosed(false);
    } catch (caught) {
      setData(null);
      setClosed(caught instanceof ApiRequestError && caught.status === 423);
      if (!(caught instanceof ApiRequestError && caught.status === 423)) setError(text.loadFailed);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    document.title = text.title;
    void load();
  }, [text.title]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const paise = Math.round(Number(amount) * 100);
    if (!Number.isSafeInteger(paise) || paise <= 0) {
      setError(text.invalidAmount);
      return;
    }
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await apiRequest('/payout-requests', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'idempotency-key': crypto.randomUUID() },
        body: JSON.stringify({ amountPaise: paise }),
      });
      setAmount('');
      setNotice(text.requestSaved);
      await load();
    } catch (caught) {
      setError(
        caught instanceof ApiRequestError && caught.status === 423
          ? text.closed
          : text.submitFailed,
      );
    } finally {
      setBusy(false);
    }
  }

  const money = (paise: number) =>
    new Intl.NumberFormat(hindi ? 'hi-IN' : 'en-IN', {
      style: 'currency',
      currency: 'INR',
      maximumFractionDigits: 2,
    }).format(paise / 100);

  return (
    <main className="admin-content partner-payouts">
      <header className="page-heading">
        <div>
          <p className="eyebrow">{text.eyebrow}</p>
          <h1>{text.title}</h1>
          <p>{text.description}</p>
        </div>
        <Button tone="quiet" onClick={() => setHindi(!hindi)}>
          {text.language}
        </Button>
      </header>
      {closed ? (
        <section className="commission-gate" role="status">
          <strong>{text.closedTitle}</strong>
          <p>{text.closed}</p>
        </section>
      ) : null}
      {error ? <Toast tone="error">{error}</Toast> : null}
      {notice ? <Toast tone="success">{notice}</Toast> : null}
      {loading ? (
        <Skeleton lines={4} label={text.loading} />
      ) : data ? (
        <>
          <section className="payout-summary" aria-label={text.available}>
            <span>{text.available}</span>
            <strong>{money(data.availablePaise)}</strong>
            <small>{text.availableHelp}</small>
          </section>
          <Card>
            <h2>{text.requestTitle}</h2>
            <p>{text.requestHelp}</p>
            <form className="payout-request-form" onSubmit={(event) => void submit(event)}>
              <FormField id="payout-amount" label={text.amount} hint={text.amountHelp}>
                <Input
                  inputMode="decimal"
                  type="number"
                  min="0.01"
                  step="0.01"
                  value={amount}
                  onChange={(event) => setAmount(event.target.value)}
                  required
                />
              </FormField>
              <Button type="submit" disabled={busy}>
                {busy ? text.sending : text.submit}
              </Button>
            </form>
          </Card>
          <section className="user-card payout-history">
            <h2>{text.historyTitle}</h2>
            {data.items.length ? (
              <ul>
                {data.items.map((item) => (
                  <li key={item.id}>
                    <span>{money(item.amountPaise)}</span>
                    <span>
                      {text.status[item.status as keyof typeof text.status] ?? text.pending}
                    </span>
                    <time dateTime={item.createdAt}>
                      {new Intl.DateTimeFormat(hindi ? 'hi-IN' : 'en-IN', {
                        dateStyle: 'medium',
                        timeZone: 'Asia/Kolkata',
                      }).format(new Date(item.createdAt))}
                    </time>
                  </li>
                ))}
              </ul>
            ) : (
              <EmptyState title={text.emptyTitle} description={text.empty} />
            )}
          </section>
        </>
      ) : closed ? null : (
        <EmptyState title={text.unavailableTitle} description={text.loadFailed} />
      )}
    </main>
  );
}
